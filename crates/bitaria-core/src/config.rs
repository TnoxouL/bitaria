use std::ffi::OsString;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use bitaria_protocol::{AudioQualityTier, DspConfig, DspPreset, PlayMode};
use bitaria_provider::{CredentialVault, PlatformCredentialVault, ProviderLaunchConfig};
use serde::{Deserialize, Serialize};

pub const DEFAULT_URL_EXPIRY_MARGIN_MS: u64 = 15_000;
pub const DEFAULT_PROVIDER_TIMEOUT_SECS: u64 = 15;

fn default_true() -> bool {
    true
}

fn default_quality_tier() -> AudioQualityTier {
    AudioQualityTier::Hires
}

fn default_audio_cache_max_mb() -> u32 {
    2048
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlaybackSettings {
    #[serde(default = "default_quality_tier")]
    pub quality_tier: AudioQualityTier,
    #[serde(default)]
    pub allow_unblock: bool,
    #[serde(default)]
    pub scrobble_enabled: bool,
    #[serde(default)]
    pub play_mode: PlayMode,
    #[serde(default)]
    pub show_ai_qualities: bool,
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    #[serde(default = "default_true")]
    pub global_media_keys_enabled: bool,
    #[serde(default = "default_true")]
    pub remember_last_session: bool,
    #[serde(default)]
    pub auto_play_on_startup: bool,
    #[serde(default = "default_true")]
    pub double_click_replaces_queue: bool,
    #[serde(default = "default_audio_cache_max_mb")]
    pub audio_cache_max_mb: u32,
    #[serde(default)]
    pub reduce_motion: bool,
    #[serde(default)]
    pub ui_font_family: String,
    #[serde(default)]
    pub download_dir: String,
    #[serde(default)]
    pub download_naming_format: String,
    #[serde(default)]
    pub local_folders: Vec<String>,
    #[serde(default)]
    pub dsp_config: DspConfig,
    #[serde(default)]
    pub dsp_presets: Vec<DspPreset>,
}

impl Default for PlaybackSettings {
    fn default() -> Self {
        Self {
            quality_tier: AudioQualityTier::Hires,
            allow_unblock: false,
            scrobble_enabled: false,
            play_mode: PlayMode::Sequential,
            show_ai_qualities: false,
            close_to_tray: true,
            global_media_keys_enabled: true,
            remember_last_session: true,
            auto_play_on_startup: false,
            double_click_replaces_queue: true,
            audio_cache_max_mb: default_audio_cache_max_mb(),
            reduce_motion: false,
            ui_font_family: String::new(),
            download_dir: String::new(),
            download_naming_format: "artist_title".to_string(),
            local_folders: Vec::new(),
            dsp_config: DspConfig::default(),
            dsp_presets: Vec::new(),
        }
    }
}

pub struct CoreConfig {
    pub provider_launch: ProviderLaunchConfig,
    pub vault: Arc<dyn CredentialVault>,
    pub provider_timeout: Duration,
    pub ffmpeg_bin: Option<PathBuf>,
    pub settings: PlaybackSettings,
    pub url_expiry_margin_ms: u64,
    pub preferences_path: Option<PathBuf>,
    pub local_library_cache_path: Option<PathBuf>,
    pub playback_session_path: Option<PathBuf>,
    pub audio_cache_dir: Option<PathBuf>,
}

impl Default for CoreConfig {
    fn default() -> Self {
        Self {
            provider_launch: resolve_default_sidecar_launch(),
            vault: Arc::new(PlatformCredentialVault::with_default_dir()),
            provider_timeout: Duration::from_secs(DEFAULT_PROVIDER_TIMEOUT_SECS),
            ffmpeg_bin: None,
            settings: PlaybackSettings::default(),
            url_expiry_margin_ms: DEFAULT_URL_EXPIRY_MARGIN_MS,
            preferences_path: None,
            local_library_cache_path: None,
            playback_session_path: None,
            audio_cache_dir: None,
        }
    }
}

impl CoreConfig {
    pub fn desktop_default() -> Self {
        let dir = default_desktop_config_dir();
        Self {
            preferences_path: Some(dir.join("preferences.json")),
            local_library_cache_path: Some(dir.join("local_library.json")),
            playback_session_path: Some(dir.join("playback_session.json")),
            audio_cache_dir: Some(dir.join("cache").join("audio")),
            ..Self::default()
        }
    }

    pub fn with_provider_launch(mut self, launch: ProviderLaunchConfig) -> Self {
        self.provider_launch = launch;
        self
    }

    pub fn with_vault(mut self, vault: Arc<dyn CredentialVault>) -> Self {
        self.vault = vault;
        self
    }

    pub fn with_provider_timeout(mut self, timeout: Duration) -> Self {
        self.provider_timeout = timeout;
        self
    }

    pub fn with_ffmpeg_bin(mut self, ffmpeg_bin: impl Into<PathBuf>) -> Self {
        self.ffmpeg_bin = Some(ffmpeg_bin.into());
        self
    }

    pub fn with_quality_tier(mut self, tier: AudioQualityTier) -> Self {
        self.settings.quality_tier = tier;
        self
    }

    pub fn with_allow_unblock(mut self, allow_unblock: bool) -> Self {
        self.settings.allow_unblock = allow_unblock;
        self
    }

    pub fn with_url_expiry_margin_ms(mut self, margin_ms: u64) -> Self {
        self.url_expiry_margin_ms = margin_ms;
        self
    }

    pub fn with_preferences_path(mut self, path: impl Into<PathBuf>) -> Self {
        self.preferences_path = Some(path.into());
        self
    }

    pub fn with_local_library_cache_path(mut self, path: impl Into<PathBuf>) -> Self {
        self.local_library_cache_path = Some(path.into());
        self
    }

    pub fn with_playback_session_path(mut self, path: impl Into<PathBuf>) -> Self {
        self.playback_session_path = Some(path.into());
        self
    }

    pub fn with_audio_cache_dir(mut self, path: impl Into<PathBuf>) -> Self {
        self.audio_cache_dir = Some(path.into());
        self
    }
}

pub fn default_desktop_config_dir() -> PathBuf {
    resolve_desktop_config_dir_from_env(
        cfg!(windows),
        std::env::var_os("APPDATA"),
        std::env::var_os("USERPROFILE"),
        std::env::var_os("XDG_CONFIG_HOME"),
        std::env::var_os("HOME"),
    )
}

pub fn resolve_desktop_config_dir_from_env(
    is_windows: bool,
    appdata: Option<OsString>,
    userprofile: Option<OsString>,
    xdg_config_home: Option<OsString>,
    home: Option<OsString>,
) -> PathBuf {
    if is_windows {
        if let Some(dir) = non_empty_os_path(appdata) {
            return dir.join("BitAria");
        }
        if let Some(profile) = non_empty_os_path(userprofile) {
            return profile.join("AppData").join("Roaming").join("BitAria");
        }
        return PathBuf::from(".bitaria");
    }

    if let Some(xdg) = non_empty_os_path(xdg_config_home) {
        return xdg.join("bitaria");
    }
    if let Some(home_dir) = non_empty_os_path(home) {
        return home_dir.join(".config").join("bitaria");
    }
    PathBuf::from(".config").join("bitaria")
}

pub fn default_downloads_dir() -> PathBuf {
    if let Some(profile) = non_empty_os_path(std::env::var_os("USERPROFILE")) {
        return profile.join("Downloads").join("BitAria-Music");
    }
    if let Some(home) = non_empty_os_path(std::env::var_os("HOME")) {
        return home.join("Downloads").join("BitAria-Music");
    }
    default_desktop_config_dir().join("downloads")
}

pub fn resolve_effective_download_dir(configured: &str) -> PathBuf {
    let trimmed = configured.trim();
    if trimmed.is_empty() {
        default_downloads_dir()
    } else {
        PathBuf::from(trimmed)
    }
}

pub fn migrate_directory_files(old_dir: &std::path::Path, new_dir: &std::path::Path) -> usize {
    if old_dir == new_dir || !old_dir.exists() {
        return 0;
    }
    let Ok(entries) = std::fs::read_dir(old_dir) else {
        return 0;
    };
    let mut moved = 0usize;
    for entry in entries.flatten() {
        let src = entry.path();
        if !src.is_file() {
            continue;
        }
        let Some(name) = src.file_name() else {
            continue;
        };
        let dst = new_dir.join(name);
        if dst.exists() {
            continue;
        }
        if std::fs::rename(&src, &dst).is_ok() {
            moved += 1;
        } else if std::fs::copy(&src, &dst).is_ok() {
            let _ = std::fs::remove_file(&src);
            moved += 1;
        }
    }
    moved
}

fn non_empty_os_path(val: Option<OsString>) -> Option<PathBuf> {
    let raw = val?;
    if raw.is_empty() {
        None
    } else {
        Some(PathBuf::from(raw))
    }
}

pub fn provider_plugins_dir() -> PathBuf {
    default_desktop_config_dir()
        .join("plugins")
        .join("providers")
}

pub fn provider_package_dir(provider_id: &str) -> PathBuf {
    provider_plugins_dir().join(provider_id.trim())
}

fn provider_uninstalled_marker(provider_id: &str) -> PathBuf {
    provider_plugins_dir().join(format!(".uninstalled-{}", provider_id.trim()))
}

pub fn mark_provider_uninstalled(provider_id: &str) {
    let dir = provider_plugins_dir();
    if std::fs::create_dir_all(&dir).is_ok() {
        let _ = std::fs::write(provider_uninstalled_marker(provider_id), b"1");
    }
}

pub fn clear_provider_uninstalled(provider_id: &str) {
    let marker = provider_uninstalled_marker(provider_id);
    if marker.exists() {
        let _ = std::fs::remove_file(marker);
    }
}

fn bundled_providers_search_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(explicit) = std::env::var("BITARIA_BUNDLED_PROVIDERS_DIR") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            roots.push(PathBuf::from(trimmed));
        }
    }
    if let Ok(exe_path) = std::env::current_exe()
        && let Some(exe_dir) = exe_path.parent()
    {
        roots.push(exe_dir.join("bundled-providers"));
        if let Some(parent) = exe_dir.parent() {
            roots.push(parent.join("Resources").join("bundled-providers"));
            roots.push(parent.join("share").join("bitaria").join("bundled-providers"));
        }
    }
    roots
}

fn copy_dir_entries(src: &std::path::Path, dst: &std::path::Path) -> usize {
    let Ok(entries) = std::fs::read_dir(src) else {
        return 0;
    };
    if std::fs::create_dir_all(dst).is_err() {
        return 0;
    }
    let mut copied = 0usize;
    for entry in entries.flatten() {
        let from = entry.path();
        if !from.is_file() {
            continue;
        }
        let Some(name) = from.file_name() else {
            continue;
        };
        let to = dst.join(name);
        if std::fs::copy(&from, &to).is_ok() {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                if let Ok(meta) = std::fs::metadata(&from) {
                    let mode = meta.permissions().mode();
                    let _ = std::fs::set_permissions(&to, std::fs::Permissions::from_mode(mode));
                }
            }
            copied += 1;
        }
    }
    copied
}

pub fn seed_bundled_providers_if_needed() -> usize {
    let mut seeded = 0usize;
    for root in bundled_providers_search_roots() {
        let Ok(entries) = std::fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let src_dir = entry.path();
            if !src_dir.is_dir() {
                continue;
            }
            let Some(pid_os) = src_dir.file_name() else {
                continue;
            };
            let pid = pid_os.to_string_lossy();
            if provider_uninstalled_marker(&pid).exists() {
                continue;
            }
            let dst_dir = provider_package_dir(&pid);
            let version_file = dst_dir.join(".bundled-app-version");
            let current_ver = env!("CARGO_PKG_VERSION");
            let already_present = std::fs::read_dir(&dst_dir)
                .ok()
                .and_then(|mut it| it.next())
                .is_some();
            let synced_ver = std::fs::read_to_string(&version_file)
                .ok()
                .map(|s| s.trim().to_string());
            if already_present && synced_ver.as_deref() == Some(current_ver) {
                continue;
            }
            if copy_dir_entries(&src_dir, &dst_dir) > 0 {
                let _ = std::fs::write(&version_file, current_ver);
                seeded += 1;
            }
        }
    }
    seeded
}

pub fn resolve_installed_qq_provider_script() -> Option<PathBuf> {
    let candidates = ["qqmusic-provider.js", "index.js", "provider.js"];
    let pkg_dir = provider_package_dir("qqmusic");
    for name in candidates {
        let candidate = pkg_dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    for root in bundled_providers_search_roots() {
        let bundled = root.join("qqmusic");
        for name in candidates {
            let candidate = bundled.join(name);
            if candidate.is_file() && !provider_uninstalled_marker("qqmusic").exists() {
                return Some(candidate);
            }
        }
    }
    None
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoveredProviderPackage {
    pub provider_id: String,
    pub display_name: String,
    pub version: String,
    pub entry_path: PathBuf,
    pub is_js: bool,
    pub accent_color: String,
    pub scan_hint: String,
    pub allowed_hosts: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct ProviderManifestDisk {
    #[serde(default)]
    provider_id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    display_name: String,
    #[serde(default)]
    version: String,
    #[serde(default)]
    entry: String,
    #[serde(default)]
    accent_color: String,
    #[serde(default)]
    scan_hint: String,
    #[serde(default)]
    allowed_hosts: Vec<String>,
}

pub fn discover_provider_packages() -> Vec<DiscoveredProviderPackage> {
    let root = provider_plugins_dir();
    let Ok(entries) = std::fs::read_dir(&root) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for entry in entries.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let Some(dir_name) = dir.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if dir_name.starts_with('.') {
            continue;
        }
        let manifest_path = dir.join("manifest.json");
        let parsed: Option<ProviderManifestDisk> = std::fs::read_to_string(&manifest_path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok());
        let provider_id = parsed
            .as_ref()
            .map(|m| m.provider_id.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or(dir_name)
            .to_string();
        let entry_name = parsed
            .as_ref()
            .map(|m| m.entry.trim())
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                for cand in [
                    "bitaria-ncm-bridge.exe",
                    "bitaria-ncm-bridge",
                    "qqmusic-provider.js",
                    "provider.js",
                    "index.js",
                ] {
                    if dir.join(cand).is_file() {
                        return Some(cand.to_string());
                    }
                }
                None
            });
        let Some(entry_file) = entry_name else {
            continue;
        };
        let entry_path = dir.join(&entry_file);
        if !entry_path.is_file() {
            continue;
        }
        let is_js = entry_file.to_ascii_lowercase().ends_with(".js");
        let display_name = parsed
            .as_ref()
            .map(|m| {
                if !m.display_name.trim().is_empty() {
                    m.display_name.trim()
                } else {
                    m.name.trim()
                }
            })
            .filter(|s| !s.is_empty())
            .unwrap_or(&provider_id)
            .to_string();
        let version = parsed
            .as_ref()
            .map(|m| m.version.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("1.0.0")
            .to_string();
        let accent_color = parsed
            .as_ref()
            .map(|m| m.accent_color.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or(if provider_id == "netease" {
                "#e11d48"
            } else if provider_id == "qqmusic" {
                "#16a34a"
            } else {
                "#38bdf8"
            })
            .to_string();
        let scan_hint = parsed
            .as_ref()
            .map(|m| m.scan_hint.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("请使用对应手机 App 扫描二维码授权登录")
            .to_string();
        let allowed_hosts = parsed
            .as_ref()
            .map(|m| m.allowed_hosts.clone())
            .filter(|h| !h.is_empty())
            .unwrap_or_else(|| {
                if provider_id == "qqmusic" {
                    vec![
                        "*.qq.com".to_string(),
                        "qq.com".to_string(),
                        "*.gtimg.cn".to_string(),
                    ]
                } else {
                    vec!["*".to_string()]
                }
            });
        found.push(DiscoveredProviderPackage {
            provider_id,
            display_name,
            version,
            entry_path,
            is_js,
            accent_color,
            scan_hint,
            allowed_hosts,
        });
    }
    found.sort_by(|a, b| a.provider_id.cmp(&b.provider_id));
    found
}

pub fn resolve_installed_netease_bridge_bin() -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("BITARIA_SIDECAR_BIN") {
        let p = PathBuf::from(explicit.trim());
        if !explicit.trim().is_empty() && p.is_file() {
            return Some(p);
        }
    }
    let candidates = if cfg!(windows) {
        ["bitaria-ncm-bridge.exe", "bitaria-ncm-bridge"]
    } else {
        ["bitaria-ncm-bridge", "bitaria-ncm-bridge.exe"]
    };
    let pkg_dir = provider_package_dir("netease");
    for name in candidates {
        let candidate = pkg_dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    if let Ok(exe_path) = std::env::current_exe()
        && let Some(exe_dir) = exe_path.parent()
    {
        for name in candidates {
            let candidate = exe_dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

pub fn resolve_default_sidecar_launch() -> ProviderLaunchConfig {
    if let Some(found) = resolve_installed_netease_bridge_bin() {
        return ProviderLaunchConfig::new(found);
    }
    let fallback = if cfg!(windows) {
        "bitaria-ncm-bridge.exe"
    } else {
        "bitaria-ncm-bridge"
    };
    ProviderLaunchConfig::new(fallback)
}
