use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use bitaria_protocol::AudioQualityTier;
use bitaria_provider::{CredentialVault, PlatformCredentialVault, ProviderLaunchConfig};
use serde::{Deserialize, Serialize};

pub const DEFAULT_URL_EXPIRY_MARGIN_MS: u64 = 15_000;
pub const DEFAULT_PROVIDER_TIMEOUT_SECS: u64 = 15;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlaybackSettings {
    pub quality_tier: AudioQualityTier,
    pub allow_unblock: bool,
    pub scrobble_enabled: bool,
}

impl Default for PlaybackSettings {
    fn default() -> Self {
        Self {
            quality_tier: AudioQualityTier::Hires,
            allow_unblock: false,
            scrobble_enabled: false,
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
        }
    }
}

impl CoreConfig {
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
}

pub fn resolve_default_sidecar_launch() -> ProviderLaunchConfig {
    if let Ok(explicit) = std::env::var("BITARIA_SIDECAR_BIN")
        && !explicit.trim().is_empty()
    {
        return ProviderLaunchConfig::new(explicit.trim());
    }
    if let Ok(exe_path) = std::env::current_exe()
        && let Some(exe_dir) = exe_path.parent()
    {
        let candidates = if cfg!(windows) {
            ["bitaria-ncm-bridge.exe", "bitaria-ncm-bridge"]
        } else {
            ["bitaria-ncm-bridge", "bitaria-ncm-bridge.exe"]
        };
        for name in candidates {
            let candidate = exe_dir.join(name);
            if candidate.is_file() {
                return ProviderLaunchConfig::new(candidate);
            }
        }
    }
    let fallback = if cfg!(windows) {
        "bitaria-ncm-bridge.exe"
    } else {
        "bitaria-ncm-bridge"
    };
    ProviderLaunchConfig::new(fallback)
}
