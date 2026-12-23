use std::sync::atomic::{AtomicBool, Ordering};

use bitaria_provider::{
    CredentialVault, FallbackCredentialVault, MemoryCredentialVault, ObfuscatedFileVault,
    ProviderHostError,
};

struct FlakyKeyringVault {
    available: AtomicBool,
    inner: MemoryCredentialVault,
}

impl FlakyKeyringVault {
    fn new(available: bool) -> Self {
        Self {
            available: AtomicBool::new(available),
            inner: MemoryCredentialVault::new(),
        }
    }

    fn set_available(&self, available: bool) {
        self.available.store(available, Ordering::Release);
    }
}

impl CredentialVault for FlakyKeyringVault {
    fn save_secret(&self, provider_id: &str, plaintext: &str) -> Result<(), ProviderHostError> {
        if !self.available.load(Ordering::Acquire) {
            return Err(ProviderHostError::KeyringUnavailable {
                operation: "save",
                detail: "secret service daemon unavailable".into(),
            });
        }
        self.inner.save_secret(provider_id, plaintext)
    }

    fn load_secret(&self, provider_id: &str) -> Result<Option<String>, ProviderHostError> {
        if !self.available.load(Ordering::Acquire) {
            return Err(ProviderHostError::KeyringUnavailable {
                operation: "load",
                detail: "secret service daemon unavailable".into(),
            });
        }
        self.inner.load_secret(provider_id)
    }

    fn purge_secret(&self, provider_id: &str) -> Result<(), ProviderHostError> {
        if !self.available.load(Ordering::Acquire) {
            return Err(ProviderHostError::KeyringUnavailable {
                operation: "purge",
                detail: "secret service daemon unavailable".into(),
            });
        }
        self.inner.purge_secret(provider_id)
    }
}

#[test]
fn fallback_vault_uses_primary_when_available_and_degrades_when_unavailable() {
    let temp_dir = std::env::temp_dir().join(format!(
        "bitaria-vault-fallback-test-{}",
        std::process::id()
    ));
    let _ = std::fs::remove_dir_all(&temp_dir);

    let vault = FallbackCredentialVault::new(
        FlakyKeyringVault::new(false),
        ObfuscatedFileVault::new(&temp_dir),
    );

    vault
        .save_secret("netease", "cookie_degraded_v1")
        .expect("save should fall back to local obfuscated file");
    let file_path = vault
        .fallback()
        .credential_file_path("netease")
        .expect("credential file path");
    assert!(file_path.exists());

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&file_path)
            .expect("metadata")
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(mode, 0o600);
    }

    assert_eq!(
        vault.load_secret("netease").expect("load degraded"),
        Some("cookie_degraded_v1".to_string())
    );

    vault.primary().set_available(true);
    assert_eq!(
        vault
            .load_secret("netease")
            .expect("load falls back to legacy local file when primary empty"),
        Some("cookie_degraded_v1".to_string())
    );

    vault
        .save_secret("netease", "cookie_primary_v2")
        .expect("save should write to primary and purge fallback");
    assert!(!file_path.exists());
    assert_eq!(
        vault.load_secret("netease").expect("load primary"),
        Some("cookie_primary_v2".to_string())
    );

    vault
        .purge_secret("netease")
        .expect("purge should clear both primary and fallback");
    assert_eq!(
        vault.load_secret("netease").expect("load after purge"),
        None
    );

    let _ = std::fs::remove_dir_all(&temp_dir);
}
