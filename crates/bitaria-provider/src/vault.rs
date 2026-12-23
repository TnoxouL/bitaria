use std::collections::HashMap;
use std::ffi::OsString;
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
#[cfg(windows)]
use windows::Win32::Foundation::{HLOCAL, LocalFree};
#[cfg(windows)]
use windows::Win32::Security::Cryptography::{
    CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
};
#[cfg(windows)]
use windows::core::PCWSTR;

use crate::error::ProviderHostError;

pub const CREDENTIALS_FILE_NAME: &str = "credentials.dpapi";
pub const DEFAULT_KEYRING_SERVICE_NAME: &str = "bitaria.provider";

const OBF_WIRE_PREFIX: &str = "BAV1:";
const OBF_FRAME_MAGIC: &[u8; 4] = b"BAV1";
const APP_ENTROPY_SEED: &[u8] = b"BitAria.ProviderCredentialVault.Entropy.v1";
#[cfg(windows)]
const DPAPI_PAYLOAD_MAGIC: &[u8; 4] = b"BDP1";

static TEMP_WRITE_SEQ: AtomicU64 = AtomicU64::new(1);

pub trait CredentialVault: Send + Sync {
    fn save_secret(&self, provider_id: &str, plaintext: &str) -> Result<(), ProviderHostError>;
    fn load_secret(&self, provider_id: &str) -> Result<Option<String>, ProviderHostError>;
    fn purge_secret(&self, provider_id: &str) -> Result<(), ProviderHostError>;
}

pub fn default_providers_root_dir() -> PathBuf {
    resolve_default_providers_root_dir(
        cfg!(windows),
        cfg!(target_os = "macos"),
        std::env::var_os("APPDATA"),
        std::env::var_os("USERPROFILE"),
        std::env::var_os("XDG_CONFIG_HOME"),
        std::env::var_os("HOME"),
    )
}

pub fn default_provider_data_dir(provider_id: &str) -> PathBuf {
    let clean_id = sanitize_dir_segment(provider_id);
    resolve_default_provider_data_dir(
        cfg!(windows),
        cfg!(target_os = "macos"),
        std::env::var_os("APPDATA"),
        std::env::var_os("USERPROFILE"),
        std::env::var_os("XDG_CONFIG_HOME"),
        std::env::var_os("HOME"),
        &clean_id,
    )
}

fn sanitize_dir_segment(provider_id: &str) -> String {
    let trimmed = provider_id.trim();
    if validate_provider_id(trimmed).is_ok() {
        trimmed.to_string()
    } else {
        "unknown".to_string()
    }
}

fn resolve_default_providers_root_dir(
    is_windows: bool,
    is_macos: bool,
    appdata: Option<OsString>,
    userprofile: Option<OsString>,
    xdg_config_home: Option<OsString>,
    home: Option<OsString>,
) -> PathBuf {
    if is_windows {
        if let Some(dir) = non_empty_os_path(appdata) {
            return dir.join("BitAria").join("providers");
        }
        if let Some(profile) = non_empty_os_path(userprofile) {
            return profile
                .join("AppData")
                .join("Roaming")
                .join("BitAria")
                .join("providers");
        }
        return PathBuf::from(".bitaria").join("providers");
    }

    if is_macos {
        if let Some(home_dir) = non_empty_os_path(home) {
            return home_dir
                .join("Library")
                .join("Application Support")
                .join("BitAria")
                .join("providers");
        }
        return PathBuf::from(".bitaria").join("providers");
    }

    if let Some(xdg) = non_empty_os_path(xdg_config_home) {
        return xdg.join("bitaria").join("providers");
    }
    if let Some(home_dir) = non_empty_os_path(home) {
        return home_dir.join(".config").join("bitaria").join("providers");
    }
    PathBuf::from(".config").join("bitaria").join("providers")
}

fn resolve_default_provider_data_dir(
    is_windows: bool,
    is_macos: bool,
    appdata: Option<OsString>,
    userprofile: Option<OsString>,
    xdg_config_home: Option<OsString>,
    home: Option<OsString>,
    provider_id: &str,
) -> PathBuf {
    resolve_default_providers_root_dir(
        is_windows,
        is_macos,
        appdata,
        userprofile,
        xdg_config_home,
        home,
    )
    .join(provider_id)
}

fn non_empty_os_path(val: Option<OsString>) -> Option<PathBuf> {
    let raw = val?;
    if raw.is_empty() {
        None
    } else {
        Some(PathBuf::from(raw))
    }
}

fn validate_provider_id(provider_id: &str) -> Result<&str, ProviderHostError> {
    let trimmed = provider_id.trim();
    let valid = !trimmed.is_empty()
        && trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if valid {
        Ok(trimmed)
    } else {
        Err(ProviderHostError::InvalidProviderId(
            provider_id.to_string(),
        ))
    }
}

fn resolve_credential_path(
    base_dir: &Path,
    provider_id: &str,
) -> Result<PathBuf, ProviderHostError> {
    let clean = validate_provider_id(provider_id)?;
    Ok(base_dir.join(clean).join(CREDENTIALS_FILE_NAME))
}

fn atomic_write_bytes(target: &Path, content: &[u8]) -> Result<(), ProviderHostError> {
    let parent = target.parent().ok_or_else(|| ProviderHostError::VaultIo {
        path: target.to_path_buf(),
        source: std::io::Error::new(ErrorKind::InvalidInput, "missing parent directory"),
    })?;
    fs::create_dir_all(parent).map_err(|source| ProviderHostError::VaultIo {
        path: parent.to_path_buf(),
        source,
    })?;

    let seq = TEMP_WRITE_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let tmp_name = format!(".{CREDENTIALS_FILE_NAME}.tmp.{pid}.{seq}");
    let tmp_path = parent.join(tmp_name);

    let write_res = (|| -> std::io::Result<()> {
        let mut options = OpenOptions::new();
        options.create(true).truncate(true).write(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&tmp_path)?;
        file.write_all(content)?;
        file.flush()?;
        file.sync_all()?;
        Ok(())
    })();

    if let Err(source) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(ProviderHostError::VaultIo {
            path: tmp_path,
            source,
        });
    }

    if let Err(source) = fs::rename(&tmp_path, target) {
        let _ = fs::remove_file(&tmp_path);
        return Err(ProviderHostError::VaultIo {
            path: target.to_path_buf(),
            source,
        });
    }

    Ok(())
}

fn secure_purge_file(target: &Path) -> Result<(), ProviderHostError> {
    let file_res = OpenOptions::new().write(true).open(target);
    match file_res {
        Ok(mut file) => {
            let len = file
                .metadata()
                .map_err(|source| ProviderHostError::VaultIo {
                    path: target.to_path_buf(),
                    source,
                })?
                .len();
            if len > 0 {
                file.seek(SeekFrom::Start(0))
                    .map_err(|source| ProviderHostError::VaultIo {
                        path: target.to_path_buf(),
                        source,
                    })?;
                let zeros = [0_u8; 4096];
                let mut remaining = len;
                while remaining > 0 {
                    let chunk = usize::try_from(remaining.min(zeros.len() as u64)).unwrap_or(4096);
                    file.write_all(&zeros[..chunk]).map_err(|source| {
                        ProviderHostError::VaultIo {
                            path: target.to_path_buf(),
                            source,
                        }
                    })?;
                    remaining -= chunk as u64;
                }
                file.flush().map_err(|source| ProviderHostError::VaultIo {
                    path: target.to_path_buf(),
                    source,
                })?;
                file.sync_all()
                    .map_err(|source| ProviderHostError::VaultIo {
                        path: target.to_path_buf(),
                        source,
                    })?;
            }
            drop(file);
            match fs::remove_file(target) {
                Ok(()) => Ok(()),
                Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
                Err(source) => Err(ProviderHostError::VaultIo {
                    path: target.to_path_buf(),
                    source,
                }),
            }
        }
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
        Err(source) => Err(ProviderHostError::VaultIo {
            path: target.to_path_buf(),
            source,
        }),
    }
}

fn fnv1a_64(parts: &[&[u8]]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for part in parts {
        for &byte in *part {
            hash ^= u64::from(byte);
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
    }
    hash
}

fn splitmix64_next(state: &mut u64) -> u64 {
    *state = state.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let mut z = *state;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

fn xor_keystream(provider_id: &str, data: &[u8]) -> Vec<u8> {
    let mut state = fnv1a_64(&[APP_ENTROPY_SEED, b":stream:", provider_id.as_bytes()]);
    let mut out = Vec::with_capacity(data.len());
    let mut block = [0_u8; 8];
    for (idx, &byte) in data.iter().enumerate() {
        if idx % 8 == 0 {
            block = splitmix64_next(&mut state).to_le_bytes();
        }
        out.push(byte ^ block[idx % 8]);
    }
    out
}

fn compute_auth_tag(provider_id: &str, plaintext: &[u8]) -> u64 {
    let len_le = (plaintext.len() as u64).to_le_bytes();
    let raw = fnv1a_64(&[
        APP_ENTROPY_SEED,
        b":auth:",
        provider_id.as_bytes(),
        b":",
        &len_le,
        plaintext,
    ]);
    let mut mixer = raw;
    splitmix64_next(&mut mixer)
}

#[derive(Debug, Default)]
pub struct MemoryCredentialVault {
    entries: Mutex<HashMap<String, String>>,
}

impl MemoryCredentialVault {
    pub fn new() -> Self {
        Self::default()
    }
}

impl CredentialVault for MemoryCredentialVault {
    fn save_secret(&self, provider_id: &str, plaintext: &str) -> Result<(), ProviderHostError> {
        let clean = validate_provider_id(provider_id)?;
        let mut guard = self
            .entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.insert(clean.to_string(), plaintext.to_string());
        Ok(())
    }

    fn load_secret(&self, provider_id: &str) -> Result<Option<String>, ProviderHostError> {
        let clean = validate_provider_id(provider_id)?;
        let guard = self
            .entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        Ok(guard.get(clean).cloned())
    }

    fn purge_secret(&self, provider_id: &str) -> Result<(), ProviderHostError> {
        let clean = validate_provider_id(provider_id)?;
        let mut guard = self
            .entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.remove(clean);
        Ok(())
    }
}

#[derive(Debug, Clone)]
pub struct ObfuscatedFileVault {
    base_dir: PathBuf,
}

impl ObfuscatedFileVault {
    pub fn new(base_dir: impl Into<PathBuf>) -> Self {
        Self {
            base_dir: base_dir.into(),
        }
    }

    pub fn credential_file_path(&self, provider_id: &str) -> Result<PathBuf, ProviderHostError> {
        resolve_credential_path(&self.base_dir, provider_id)
    }
}

impl CredentialVault for ObfuscatedFileVault {
    fn save_secret(&self, provider_id: &str, plaintext: &str) -> Result<(), ProviderHostError> {
        let clean = validate_provider_id(provider_id)?;
        let target = self.credential_file_path(clean)?;
        let plain_bytes = plaintext.as_bytes();
        let len_u32 = u32::try_from(plain_bytes.len()).map_err(|_| {
            ProviderHostError::CorruptedCredential {
                path: target.clone(),
                reason: "credential payload exceeds u32 capacity".to_string(),
            }
        })?;
        let tag = compute_auth_tag(clean, plain_bytes);
        let masked = xor_keystream(clean, plain_bytes);

        let mut frame = Vec::with_capacity(16 + masked.len());
        frame.extend_from_slice(OBF_FRAME_MAGIC);
        frame.extend_from_slice(&tag.to_le_bytes());
        frame.extend_from_slice(&len_u32.to_le_bytes());
        frame.extend_from_slice(&masked);

        let mut encoded = String::with_capacity(OBF_WIRE_PREFIX.len() + (frame.len() * 4 / 3) + 4);
        encoded.push_str(OBF_WIRE_PREFIX);
        encoded.push_str(&BASE64_STANDARD.encode(&frame));
        atomic_write_bytes(&target, encoded.as_bytes())
    }

    fn load_secret(&self, provider_id: &str) -> Result<Option<String>, ProviderHostError> {
        let clean = validate_provider_id(provider_id)?;
        let target = self.credential_file_path(clean)?;
        let raw_bytes = match fs::read(&target) {
            Ok(bytes) => bytes,
            Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
            Err(source) => {
                return Err(ProviderHostError::VaultIo {
                    path: target,
                    source,
                });
            }
        };

        let raw_str = std::str::from_utf8(&raw_bytes).map_err(|_| {
            ProviderHostError::CorruptedCredential {
                path: target.clone(),
                reason: "vault file is not valid UTF-8 envelope".to_string(),
            }
        })?;
        let b64_body = raw_str
            .trim()
            .strip_prefix(OBF_WIRE_PREFIX)
            .ok_or_else(|| ProviderHostError::CorruptedCredential {
                path: target.clone(),
                reason: "missing BAV1 envelope header".to_string(),
            })?;
        let frame = BASE64_STANDARD.decode(b64_body).map_err(|_| {
            ProviderHostError::CorruptedCredential {
                path: target.clone(),
                reason: "invalid base64 payload".to_string(),
            }
        })?;
        if frame.len() < 16 || &frame[..4] != OBF_FRAME_MAGIC {
            return Err(ProviderHostError::CorruptedCredential {
                path: target,
                reason: "truncated or malformed frame header".to_string(),
            });
        }

        let mut tag_bytes = [0_u8; 8];
        tag_bytes.copy_from_slice(&frame[4..12]);
        let expected_tag = u64::from_le_bytes(tag_bytes);

        let mut len_bytes = [0_u8; 4];
        len_bytes.copy_from_slice(&frame[12..16]);
        let declared_len = u32::from_le_bytes(len_bytes) as usize;

        if frame.len() != 16 + declared_len {
            return Err(ProviderHostError::CorruptedCredential {
                path: target,
                reason: "frame length mismatch".to_string(),
            });
        }

        let unmasked = xor_keystream(clean, &frame[16..]);
        let actual_tag = compute_auth_tag(clean, &unmasked);
        if actual_tag != expected_tag {
            return Err(ProviderHostError::CorruptedCredential {
                path: target,
                reason: "integrity tag verification failed".to_string(),
            });
        }

        let secret =
            String::from_utf8(unmasked).map_err(|_| ProviderHostError::CorruptedCredential {
                path: target,
                reason: "decrypted payload is not valid UTF-8".to_string(),
            })?;
        Ok(Some(secret))
    }

    fn purge_secret(&self, provider_id: &str) -> Result<(), ProviderHostError> {
        let target = self.credential_file_path(provider_id)?;
        secure_purge_file(&target)
    }
}

#[cfg(windows)]
struct LocalBlobGuard(*mut u8, usize);

#[cfg(windows)]
impl Drop for LocalBlobGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                if self.1 > 0 {
                    std::ptr::write_bytes(self.0, 0, self.1);
                }
                let _ = LocalFree(Some(HLOCAL(self.0.cast())));
            }
        }
    }
}

#[cfg(windows)]
fn build_dpapi_entropy(provider_id: &str) -> Vec<u8> {
    let mut entropy = Vec::with_capacity(APP_ENTROPY_SEED.len() + 1 + provider_id.len());
    entropy.extend_from_slice(APP_ENTROPY_SEED);
    entropy.push(b':');
    entropy.extend_from_slice(provider_id.as_bytes());
    entropy
}

#[cfg(windows)]
#[derive(Debug, Clone)]
pub struct DpapiCredentialVault {
    base_dir: PathBuf,
}

#[cfg(windows)]
impl DpapiCredentialVault {
    pub fn new(base_dir: impl Into<PathBuf>) -> Self {
        Self {
            base_dir: base_dir.into(),
        }
    }

    pub fn credential_file_path(&self, provider_id: &str) -> Result<PathBuf, ProviderHostError> {
        resolve_credential_path(&self.base_dir, provider_id)
    }
}

#[cfg(windows)]
impl CredentialVault for DpapiCredentialVault {
    fn save_secret(&self, provider_id: &str, plaintext: &str) -> Result<(), ProviderHostError> {
        let clean = validate_provider_id(provider_id)?;
        let target = self.credential_file_path(clean)?;

        let mut framed = Vec::with_capacity(DPAPI_PAYLOAD_MAGIC.len() + plaintext.len());
        framed.extend_from_slice(DPAPI_PAYLOAD_MAGIC);
        framed.extend_from_slice(plaintext.as_bytes());

        let mut entropy = build_dpapi_entropy(clean);
        let in_blob = CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(framed.len()).map_err(|_| ProviderHostError::DpapiFailure {
                operation: "CryptProtectData",
                detail: "plaintext payload exceeds u32 capacity".to_string(),
            })?,
            pbData: framed.as_mut_ptr(),
        };
        let entropy_blob = CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(entropy.len()).unwrap_or(0),
            pbData: entropy.as_mut_ptr(),
        };
        let mut out_blob = CRYPT_INTEGER_BLOB::default();

        let protect_res = unsafe {
            CryptProtectData(
                &in_blob,
                PCWSTR::null(),
                Some(&entropy_blob),
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        framed.fill(0);
        protect_res.map_err(|err| ProviderHostError::DpapiFailure {
            operation: "CryptProtectData",
            detail: err.to_string(),
        })?;

        let _guard = LocalBlobGuard(out_blob.pbData, out_blob.cbData as usize);
        if out_blob.pbData.is_null() || out_blob.cbData == 0 {
            return Err(ProviderHostError::DpapiFailure {
                operation: "CryptProtectData",
                detail: "returned empty ciphertext blob".to_string(),
            });
        }

        let encrypted =
            unsafe { std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize) };
        atomic_write_bytes(&target, encrypted)
    }

    fn load_secret(&self, provider_id: &str) -> Result<Option<String>, ProviderHostError> {
        let clean = validate_provider_id(provider_id)?;
        let target = self.credential_file_path(clean)?;
        let mut cipher_bytes = match fs::read(&target) {
            Ok(bytes) => bytes,
            Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
            Err(source) => {
                return Err(ProviderHostError::VaultIo {
                    path: target,
                    source,
                });
            }
        };

        if cipher_bytes.is_empty() {
            return Err(ProviderHostError::CorruptedCredential {
                path: target,
                reason: "empty DPAPI credential file".to_string(),
            });
        }

        let mut entropy = build_dpapi_entropy(clean);
        let in_blob = CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(cipher_bytes.len()).map_err(|_| {
                ProviderHostError::CorruptedCredential {
                    path: target.clone(),
                    reason: "ciphertext exceeds u32 capacity".to_string(),
                }
            })?,
            pbData: cipher_bytes.as_mut_ptr(),
        };
        let entropy_blob = CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(entropy.len()).unwrap_or(0),
            pbData: entropy.as_mut_ptr(),
        };
        let mut out_blob = CRYPT_INTEGER_BLOB::default();

        unsafe {
            CryptUnprotectData(
                &in_blob,
                None,
                Some(&entropy_blob),
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        }
        .map_err(|err| ProviderHostError::CorruptedCredential {
            path: target.clone(),
            reason: format!("DPAPI decryption failed: {err}"),
        })?;

        let _guard = LocalBlobGuard(out_blob.pbData, out_blob.cbData as usize);
        if out_blob.pbData.is_null() || (out_blob.cbData as usize) < DPAPI_PAYLOAD_MAGIC.len() {
            return Err(ProviderHostError::CorruptedCredential {
                path: target,
                reason: "decrypted DPAPI payload truncated".to_string(),
            });
        }

        let plain =
            unsafe { std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize) };
        if &plain[..DPAPI_PAYLOAD_MAGIC.len()] != DPAPI_PAYLOAD_MAGIC {
            return Err(ProviderHostError::CorruptedCredential {
                path: target,
                reason: "DPAPI payload magic mismatch".to_string(),
            });
        }

        let secret = std::str::from_utf8(&plain[DPAPI_PAYLOAD_MAGIC.len()..])
            .map_err(|_| ProviderHostError::CorruptedCredential {
                path: target,
                reason: "decrypted DPAPI payload is not valid UTF-8".to_string(),
            })?
            .to_string();
        Ok(Some(secret))
    }

    fn purge_secret(&self, provider_id: &str) -> Result<(), ProviderHostError> {
        let target = self.credential_file_path(provider_id)?;
        secure_purge_file(&target)
    }
}

#[derive(Debug, Clone)]
pub struct FallbackCredentialVault<P, F> {
    primary: P,
    fallback: F,
}

impl<P, F> FallbackCredentialVault<P, F> {
    pub fn new(primary: P, fallback: F) -> Self {
        Self { primary, fallback }
    }

    pub fn primary(&self) -> &P {
        &self.primary
    }

    pub fn fallback(&self) -> &F {
        &self.fallback
    }
}

impl<P, F> CredentialVault for FallbackCredentialVault<P, F>
where
    P: CredentialVault,
    F: CredentialVault,
{
    fn save_secret(&self, provider_id: &str, plaintext: &str) -> Result<(), ProviderHostError> {
        let clean = validate_provider_id(provider_id)?;
        match self.primary.save_secret(clean, plaintext) {
            Ok(()) => {
                let _ = self.fallback.purge_secret(clean);
                Ok(())
            }
            Err(ProviderHostError::KeyringUnavailable { .. }) => {
                self.fallback.save_secret(clean, plaintext)
            }
            Err(err) => Err(err),
        }
    }

    fn load_secret(&self, provider_id: &str) -> Result<Option<String>, ProviderHostError> {
        let clean = validate_provider_id(provider_id)?;
        match self.primary.load_secret(clean) {
            Ok(Some(secret)) => Ok(Some(secret)),
            Ok(None) | Err(ProviderHostError::KeyringUnavailable { .. }) => {
                self.fallback.load_secret(clean)
            }
            Err(err) => Err(err),
        }
    }

    fn purge_secret(&self, provider_id: &str) -> Result<(), ProviderHostError> {
        let clean = validate_provider_id(provider_id)?;
        let primary_res = match self.primary.purge_secret(clean) {
            Ok(()) | Err(ProviderHostError::KeyringUnavailable { .. }) => Ok(()),
            Err(err) => Err(err),
        };
        let fallback_res = self.fallback.purge_secret(clean);
        primary_res.and(fallback_res)
    }
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
#[derive(Debug, Clone)]
pub struct SystemKeyringVault {
    service_name: String,
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
impl Default for SystemKeyringVault {
    fn default() -> Self {
        Self::new(DEFAULT_KEYRING_SERVICE_NAME)
    }
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
impl SystemKeyringVault {
    pub fn new(service_name: impl Into<String>) -> Self {
        Self {
            service_name: service_name.into(),
        }
    }

    pub fn service_name(&self) -> &str {
        &self.service_name
    }

    fn entry(&self, provider_id: &str) -> Result<keyring::Entry, ProviderHostError> {
        let clean = validate_provider_id(provider_id)?;
        keyring::Entry::new(&self.service_name, clean).map_err(|err| {
            ProviderHostError::KeyringUnavailable {
                operation: "Entry::new",
                detail: err.to_string(),
            }
        })
    }
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
impl CredentialVault for SystemKeyringVault {
    fn save_secret(&self, provider_id: &str, plaintext: &str) -> Result<(), ProviderHostError> {
        let entry = self.entry(provider_id)?;
        entry
            .set_password(plaintext)
            .map_err(|err| ProviderHostError::KeyringUnavailable {
                operation: "set_password",
                detail: err.to_string(),
            })
    }

    fn load_secret(&self, provider_id: &str) -> Result<Option<String>, ProviderHostError> {
        let entry = self.entry(provider_id)?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(ProviderHostError::KeyringUnavailable {
                operation: "get_password",
                detail: err.to_string(),
            }),
        }
    }

    fn purge_secret(&self, provider_id: &str) -> Result<(), ProviderHostError> {
        let entry = self.entry(provider_id)?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(ProviderHostError::KeyringUnavailable {
                operation: "delete_credential",
                detail: err.to_string(),
            }),
        }
    }
}

#[derive(Debug, Clone)]
pub struct PlatformCredentialVault {
    #[cfg(windows)]
    inner: DpapiCredentialVault,
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    inner: FallbackCredentialVault<SystemKeyringVault, ObfuscatedFileVault>,
    #[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
    inner: ObfuscatedFileVault,
}

impl PlatformCredentialVault {
    pub fn new(base_dir: impl Into<PathBuf>) -> Self {
        Self {
            #[cfg(windows)]
            inner: DpapiCredentialVault::new(base_dir),
            #[cfg(any(target_os = "linux", target_os = "macos"))]
            inner: FallbackCredentialVault::new(
                SystemKeyringVault::default(),
                ObfuscatedFileVault::new(base_dir),
            ),
            #[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
            inner: ObfuscatedFileVault::new(base_dir),
        }
    }

    pub fn with_default_dir() -> Self {
        Self::new(default_providers_root_dir())
    }

    pub fn credential_file_path(&self, provider_id: &str) -> Result<PathBuf, ProviderHostError> {
        #[cfg(any(target_os = "linux", target_os = "macos"))]
        {
            self.inner.fallback().credential_file_path(provider_id)
        }
        #[cfg(not(any(target_os = "linux", target_os = "macos")))]
        {
            self.inner.credential_file_path(provider_id)
        }
    }
}

impl CredentialVault for PlatformCredentialVault {
    fn save_secret(&self, provider_id: &str, plaintext: &str) -> Result<(), ProviderHostError> {
        self.inner.save_secret(provider_id, plaintext)
    }

    fn load_secret(&self, provider_id: &str) -> Result<Option<String>, ProviderHostError> {
        self.inner.load_secret(provider_id)
    }

    fn purge_secret(&self, provider_id: &str) -> Result<(), ProviderHostError> {
        self.inner.purge_secret(provider_id)
    }
}

#[cfg(test)]
mod tests {
    use std::ffi::OsString;
    use std::path::PathBuf;

    use super::{CredentialVault, MemoryCredentialVault, resolve_default_provider_data_dir};
    use crate::error::ProviderHostError;

    #[test]
    fn default_data_dir_resolves_windows_macos_and_xdg_fallbacks() {
        let win_dir = resolve_default_provider_data_dir(
            true,
            false,
            Some(OsString::from(r"C:\Users\Audio\AppData\Roaming")),
            None,
            None,
            None,
            "netease",
        );
        assert_eq!(
            win_dir,
            PathBuf::from(r"C:\Users\Audio\AppData\Roaming")
                .join("BitAria")
                .join("providers")
                .join("netease")
        );

        let mac_dir = resolve_default_provider_data_dir(
            false,
            true,
            None,
            None,
            None,
            Some(OsString::from("/Users/audio")),
            "netease",
        );
        assert_eq!(
            mac_dir,
            PathBuf::from("/Users/audio/Library/Application Support/BitAria/providers/netease")
        );

        let xdg_dir = resolve_default_provider_data_dir(
            false,
            false,
            None,
            None,
            Some(OsString::from("/tmp/xdg_cfg")),
            Some(OsString::from("/home/audio")),
            "netease",
        );
        assert_eq!(
            xdg_dir,
            PathBuf::from("/tmp/xdg_cfg/bitaria/providers/netease")
        );

        let home_dir = resolve_default_provider_data_dir(
            false,
            false,
            None,
            None,
            None,
            Some(OsString::from("/home/audio")),
            "netease",
        );
        assert_eq!(
            home_dir,
            PathBuf::from("/home/audio/.config/bitaria/providers/netease")
        );
    }

    #[test]
    fn invalid_provider_id_is_rejected() {
        let vault = MemoryCredentialVault::new();
        let err = vault
            .save_secret("../escape", "cookie")
            .expect_err("path traversal provider id must fail");
        assert!(matches!(err, ProviderHostError::InvalidProviderId(_)));
    }
}
