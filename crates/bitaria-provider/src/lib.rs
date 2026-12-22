pub mod client;
pub mod error;
pub mod host;
pub mod process;
pub mod vault;

pub use bitaria_protocol::ProviderHandshake;
pub use client::{NETEASE_PROVIDER_ID, NeteaseProviderClient};
pub use error::ProviderHostError;
pub use host::StdioProviderHost;
pub use process::{ProviderLaunchConfig, StdioProviderProcess};
#[cfg(windows)]
pub use vault::DpapiCredentialVault;
pub use vault::{
    CREDENTIALS_FILE_NAME, CredentialVault, MemoryCredentialVault, ObfuscatedFileVault,
    PlatformCredentialVault, default_provider_data_dir, default_providers_root_dir,
};
