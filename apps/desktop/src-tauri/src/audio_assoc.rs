use serde::Serialize;

pub const SUPPORTED_AUDIO_EXTENSIONS: &[&str] = &[
    "flac", "ncm", "wav", "alac", "m4a", "mp3", "ogg", "ape", "dsf",
];

#[derive(Debug, Clone, Serialize)]
pub struct AudioAssociationStatus {
    pub supported: bool,
    pub available_extensions: Vec<String>,
    pub registered_extensions: Vec<String>,
}

fn normalize_extensions(exts: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for raw in exts {
        let clean = raw.trim().trim_start_matches('.').to_lowercase();
        if SUPPORTED_AUDIO_EXTENSIONS.contains(&clean.as_str()) && !out.contains(&clean) {
            out.push(clean);
        }
    }
    out
}

#[cfg(windows)]
mod platform {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_OPTION_NON_VOLATILE, REG_SZ,
        RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW,
        RegSetValueExW,
    };
    use windows::Win32::UI::Shell::{SHCNE_ASSOCCHANGED, SHCNF_IDLIST, SHChangeNotify};
    use windows::core::PCWSTR;

    use super::{AudioAssociationStatus, SUPPORTED_AUDIO_EXTENSIONS, normalize_extensions};

    const PROG_ID: &str = "BitAria.AudioFile";

    fn wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    fn set_default_reg_str(subkey: &str, value: &str) -> Result<(), String> {
        let w_key = wide(subkey);
        let w_val = wide(value);
        let mut hkey = HKEY::default();
        unsafe {
            let err = RegCreateKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(w_key.as_ptr()),
                Some(0),
                PCWSTR::null(),
                REG_OPTION_NON_VOLATILE,
                KEY_WRITE,
                None,
                &mut hkey,
                None,
            );
            if err.is_err() {
                return Err(format!("RegCreateKeyExW({subkey}) failed: {err:?}"));
            }
            let bytes = std::slice::from_raw_parts(w_val.as_ptr() as *const u8, w_val.len() * 2);
            let set_res = RegSetValueExW(hkey, PCWSTR::null(), Some(0), REG_SZ, Some(bytes));
            let _ = RegCloseKey(hkey);
            if set_res.is_err() {
                return Err(format!("RegSetValueExW({subkey}) failed: {set_res:?}"));
            }
        }
        Ok(())
    }

    fn read_default_reg_str(subkey: &str) -> Option<String> {
        let w_key = wide(subkey);
        let mut hkey = HKEY::default();
        unsafe {
            if RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(w_key.as_ptr()),
                Some(0),
                KEY_READ,
                &mut hkey,
            )
            .is_err()
            {
                return None;
            }
            let mut buf = vec![0u16; 256];
            let mut byte_len = (buf.len() * 2) as u32;
            let res = RegQueryValueExW(
                hkey,
                PCWSTR::null(),
                None,
                None,
                Some(buf.as_mut_ptr() as *mut u8),
                Some(&mut byte_len),
            );
            let _ = RegCloseKey(hkey);
            if res.is_err() || byte_len < 2 {
                return None;
            }
            let u16_len = (byte_len as usize / 2).min(buf.len());
            let end = buf[..u16_len]
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(u16_len);
            Some(String::from_utf16_lossy(&buf[..end]))
        }
    }

    fn clear_default_reg_if_owned(subkey: &str) {
        if read_default_reg_str(subkey).as_deref() != Some(PROG_ID) {
            return;
        }
        let w_key = wide(subkey);
        let mut hkey = HKEY::default();
        unsafe {
            if RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(w_key.as_ptr()),
                Some(0),
                KEY_WRITE,
                &mut hkey,
            )
            .is_ok()
            {
                let _ = RegDeleteValueW(hkey, PCWSTR::null());
                let _ = RegCloseKey(hkey);
            }
        }
    }

    pub fn get_status() -> AudioAssociationStatus {
        let mut registered = Vec::new();
        for &ext in SUPPORTED_AUDIO_EXTENSIONS {
            let subkey = format!("Software\\Classes\\.{ext}");
            if read_default_reg_str(&subkey).as_deref() == Some(PROG_ID) {
                registered.push(ext.to_string());
            }
        }
        AudioAssociationStatus {
            supported: true,
            available_extensions: SUPPORTED_AUDIO_EXTENSIONS
                .iter()
                .map(|s| (*s).to_string())
                .collect(),
            registered_extensions: registered,
        }
    }

    pub fn apply(extensions: &[String]) -> Result<AudioAssociationStatus, String> {
        let chosen = normalize_extensions(extensions);
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let exe_str = exe.to_string_lossy();

        if !chosen.is_empty() {
            set_default_reg_str(&format!("Software\\Classes\\{PROG_ID}"), "BitAria Audio File")?;
            set_default_reg_str(
                &format!("Software\\Classes\\{PROG_ID}\\DefaultIcon"),
                &format!("\"{exe_str}\",0"),
            )?;
            set_default_reg_str(
                &format!("Software\\Classes\\{PROG_ID}\\shell\\open\\command"),
                &format!("\"{exe_str}\" \"%1\""),
            )?;
        }

        for &ext in SUPPORTED_AUDIO_EXTENSIONS {
            let subkey = format!("Software\\Classes\\.{ext}");
            if chosen.iter().any(|c| c == ext) {
                set_default_reg_str(&subkey, PROG_ID)?;
            } else {
                clear_default_reg_if_owned(&subkey);
            }
        }

        unsafe {
            SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);
        }
        Ok(get_status())
    }
}

#[cfg(not(windows))]
mod platform {
    use super::{AudioAssociationStatus, SUPPORTED_AUDIO_EXTENSIONS, normalize_extensions};

    pub fn get_status() -> AudioAssociationStatus {
        AudioAssociationStatus {
            supported: false,
            available_extensions: SUPPORTED_AUDIO_EXTENSIONS
                .iter()
                .map(|s| (*s).to_string())
                .collect(),
            registered_extensions: Vec::new(),
        }
    }

    pub fn apply(extensions: &[String]) -> Result<AudioAssociationStatus, String> {
        let _ = normalize_extensions(extensions);
        Ok(get_status())
    }
}

#[tauri::command]
pub fn get_audio_associations() -> AudioAssociationStatus {
    platform::get_status()
}

#[tauri::command]
pub fn set_audio_associations(extensions: Vec<String>) -> Result<AudioAssociationStatus, String> {
    platform::apply(&extensions)
}
