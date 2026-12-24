pub mod builtin_qq;
pub mod client;
pub mod error;
pub mod host;
pub mod js_sandbox;
pub mod process;
pub mod registry;
pub mod vault;

pub use bitaria_protocol::ProviderHandshake;
pub use builtin_qq::{
    QQ_MUSIC_PROVIDER_ID, create_builtin_qq_provider, create_js_provider_from_manifest,
    create_qq_provider_from_script, qq_music_manifest,
};
pub use client::{NETEASE_PROVIDER_ID, NeteaseProviderClient};
pub use error::ProviderHostError;
pub use host::StdioProviderHost;
pub use js_sandbox::{
    JsProviderManifest, JsProviderSandbox, MemorySandboxStorage, SandboxHttpPolicy,
    SandboxStorageBridge,
};
pub use process::{ProviderLaunchConfig, StdioProviderProcess};
pub use registry::{AudioSourceProvider, ProviderRegistry};
#[cfg(windows)]
pub use vault::DpapiCredentialVault;
#[cfg(any(target_os = "linux", target_os = "macos"))]
pub use vault::SystemKeyringVault;
pub use vault::{
    CREDENTIALS_FILE_NAME, CredentialVault, DEFAULT_KEYRING_SERVICE_NAME, FallbackCredentialVault,
    MemoryCredentialVault, ObfuscatedFileVault, PlatformCredentialVault, default_provider_data_dir,
    default_providers_root_dir,
};
