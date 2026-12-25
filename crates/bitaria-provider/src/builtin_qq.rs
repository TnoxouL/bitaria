use std::sync::Arc;

use crate::error::ProviderHostError;
use crate::js_sandbox::{JsProviderManifest, JsProviderSandbox, SandboxStorageBridge};
use crate::vault::CredentialVault;

pub const QQ_MUSIC_PROVIDER_ID: &str = "qqmusic";

pub fn qq_music_manifest() -> JsProviderManifest {
    JsProviderManifest {
        provider_id: QQ_MUSIC_PROVIDER_ID.to_string(),
        display_name: "QQ 音乐".to_string(),
        version: "1.1.0".to_string(),
        allowed_hosts: vec![
            "*.qq.com".to_string(),
            "qq.com".to_string(),
            "*.gtimg.cn".to_string(),
        ],
        allow_private_network: false,
        private_network_authorized: false,
        memory_limit_bytes: 32 * 1024 * 1024,
        execution_timeout_ms: 15_000,
    }
}

pub fn create_js_provider_from_manifest(
    manifest: JsProviderManifest,
    script: &str,
    vault: Arc<dyn CredentialVault>,
    storage: Arc<dyn SandboxStorageBridge>,
) -> Result<JsProviderSandbox, ProviderHostError> {
    JsProviderSandbox::new(manifest, script, vault, storage)
}

pub fn create_qq_provider_from_script(
    script: &str,
    vault: Arc<dyn CredentialVault>,
    storage: Arc<dyn SandboxStorageBridge>,
) -> Result<JsProviderSandbox, ProviderHostError> {
    create_js_provider_from_manifest(qq_music_manifest(), script, vault, storage)
}

const QQ_FALLBACK_STUB: &str = r#"
globalThis.bitariaProvider = {
  handshake() {
    return {
      provider_id: "qqmusic",
      display_name: "QQ 音乐",
      protocol_version: 1,
      capabilities: ["qr_login", "token_login"]
    };
  },
  authStatus() {
    const raw = (host.secretGet() || "").trim();
    const m = raw.match(/uin=(\d+)/);
    return {
      logged_in: Boolean(m),
      user_id: m ? Number(m[1]) : null,
      nickname: m ? "QQ User" : null,
      avatar_url: null,
      vip_type: null
    };
  },
  importCookies(params) {
    const raw = params && params.cookie_snapshot ? String(params.cookie_snapshot) : "";
    host.secretSet(raw);
    return { ok: true };
  },
  authLogout() {
    host.secretSet("");
    return { ok: true };
  }
};
"#;

pub fn create_builtin_qq_provider(
    vault: Arc<dyn CredentialVault>,
    storage: Arc<dyn SandboxStorageBridge>,
) -> Result<JsProviderSandbox, ProviderHostError> {
    let sibling = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../bitaria-official-plugins/providers/qqmusic/qqmusic-provider.js");
    if sibling.is_file() {
        let script = std::fs::read_to_string(&sibling).map_err(|err| ProviderHostError::VaultIo {
            path: sibling.clone(),
            source: err,
        })?;
        return create_qq_provider_from_script(&script, vault, storage);
    }
    create_qq_provider_from_script(QQ_FALLBACK_STUB, vault, storage)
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

    #[test]
    fn fallback_qq_stub_handshakes_and_tracks_auth_lifecycle() {
        let vault: Arc<dyn CredentialVault> = Arc::new(MemoryCredentialVault::default());
        let storage: Arc<dyn SandboxStorageBridge> = Arc::new(MemorySandboxStorage::default());
        let provider = create_qq_provider_from_script(QQ_FALLBACK_STUB, vault, storage)
            .expect("init qq fallback stub");
        let handshake = provider.handshake().expect("stub handshake");
        assert_eq!(handshake.provider_id, QQ_MUSIC_PROVIDER_ID);
        assert_eq!(handshake.display_name, "QQ 音乐");

        assert!(!provider.auth_status().expect("before").logged_in);
        provider
            .import_cookies("uin=12345678; qm_keyst=demo_key")
            .expect("import cookies");
        let after = provider.auth_status().expect("after");
        assert!(after.logged_in);
        assert_eq!(after.user_id, Some(12345678));

        provider.auth_logout().expect("logout");
        assert!(!provider.auth_status().expect("cleared").logged_in);
    }
}
