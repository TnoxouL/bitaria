use std::sync::Arc;

use crate::error::ProviderHostError;
use crate::js_sandbox::{JsProviderManifest, JsProviderSandbox, SandboxStorageBridge};
use crate::vault::CredentialVault;

pub const QQ_MUSIC_PROVIDER_ID: &str = "qqmusic";
pub const QQ_MUSIC_PLUGIN_SCRIPT: &str = include_str!("../../../docs/examples/qqmusic-provider.js");

pub fn qq_music_manifest() -> JsProviderManifest {
    JsProviderManifest {
        provider_id: QQ_MUSIC_PROVIDER_ID.to_string(),
        display_name: "QQ 音乐".to_string(),
        version: "1.1.0".to_string(),
        allowed_hosts: vec![
            "u.y.qq.com".to_string(),
            "c.y.qq.com".to_string(),
            "y.qq.com".to_string(),
            "ssl.ptlogin2.qq.com".to_string(),
            "ptlogin2.qq.com".to_string(),
            "graph.qq.com".to_string(),
            "isure.stream.qqmusic.qq.com".to_string(),
            "dl.stream.qqmusic.qq.com".to_string(),
            "y.gtimg.cn".to_string(),
        ],
        allow_private_network: false,
        private_network_authorized: false,
        memory_limit_bytes: 32 * 1024 * 1024,
        execution_timeout_ms: 10_000,
    }
}

pub fn create_builtin_qq_provider(
    vault: Arc<dyn CredentialVault>,
    storage: Arc<dyn SandboxStorageBridge>,
) -> Result<JsProviderSandbox, ProviderHostError> {
    JsProviderSandbox::new(qq_music_manifest(), QQ_MUSIC_PLUGIN_SCRIPT, vault, storage)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::js_sandbox::MemorySandboxStorage;
    use crate::registry::AudioSourceProvider;
    use crate::vault::MemoryCredentialVault;

    #[test]
    fn builtin_qq_provider_handshakes_and_tracks_auth_lifecycle() {
        let vault: Arc<dyn CredentialVault> = Arc::new(MemoryCredentialVault::default());
        let storage: Arc<dyn SandboxStorageBridge> = Arc::new(MemorySandboxStorage::default());
        let provider = create_builtin_qq_provider(vault, storage).expect("init qq sandbox");
        assert_eq!(provider.provider_id(), QQ_MUSIC_PROVIDER_ID);

        let handshake = provider.handshake().expect("qq handshake");
        assert_eq!(handshake.provider_id, QQ_MUSIC_PROVIDER_ID);
        assert_eq!(handshake.display_name, "QQ 音乐");

        let before = provider.auth_status().expect("auth status before");
        assert!(!before.logged_in);

        provider
            .import_cookies("uin=12345678; qm_keyst=demo_key")
            .expect("import cookies");
        let after = provider.auth_status().expect("auth status after");
        assert!(after.logged_in);
        assert_eq!(after.user_id, Some(12345678));

        provider.auth_logout().expect("logout");
        let cleared = provider.auth_status().expect("auth status cleared");
        assert!(!cleared.logged_in);
    }
}
