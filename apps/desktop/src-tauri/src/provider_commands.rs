use std::sync::Arc;

use bitaria_core::{
    CredentialVault, MemorySandboxStorage, NETEASE_PROVIDER_ID, PlatformCredentialVault,
    QQ_MUSIC_PROVIDER_ID, SandboxStorageBridge, create_builtin_qq_provider,
};
use serde::Serialize;
use tauri::State;

use crate::AppState;

#[derive(Debug, Clone, Serialize)]
pub struct AudioProviderStatus {
    pub provider_id: String,
    pub display_name: String,
    pub enabled: bool,
    pub is_primary: bool,
    pub has_cookie: bool,
}

fn qq_vault() -> Arc<dyn CredentialVault> {
    Arc::new(PlatformCredentialVault::with_default_dir())
}

fn build_provider_status_list(state: &AppState) -> Vec<AudioProviderStatus> {
    let registered = state.core.list_provider_ids();
    let primary_id = state
        .core
        .primary_provider_id()
        .unwrap_or_else(|| NETEASE_PROVIDER_ID.to_string());
    let qq_has_cookie = qq_vault()
        .load_secret(QQ_MUSIC_PROVIDER_ID)
        .ok()
        .flatten()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);

    vec![
        AudioProviderStatus {
            provider_id: NETEASE_PROVIDER_ID.to_string(),
            display_name: "网易云音乐".to_string(),
            enabled: registered.iter().any(|id| id == NETEASE_PROVIDER_ID),
            is_primary: primary_id == NETEASE_PROVIDER_ID,
            has_cookie: state
                .core
                .auth_status()
                .map(|s| s.logged_in)
                .unwrap_or(false),
        },
        AudioProviderStatus {
            provider_id: QQ_MUSIC_PROVIDER_ID.to_string(),
            display_name: "QQ 音乐（官方 JS 音源）".to_string(),
            enabled: registered.iter().any(|id| id == QQ_MUSIC_PROVIDER_ID),
            is_primary: primary_id == QQ_MUSIC_PROVIDER_ID,
            has_cookie: qq_has_cookie,
        },
    ]
}

#[tauri::command]
pub async fn list_audio_providers(
    state: State<'_, AppState>,
) -> Result<Vec<AudioProviderStatus>, String> {
    Ok(build_provider_status_list(&state))
}

#[tauri::command]
pub async fn set_qq_provider_enabled(
    state: State<'_, AppState>,
    enabled: bool,
    cookie: Option<String>,
) -> Result<Vec<AudioProviderStatus>, String> {
    let vault = qq_vault();
    if let Some(raw_cookie) = cookie {
        let trimmed = raw_cookie.trim();
        if trimmed.is_empty() {
            let _ = vault.purge_secret(QQ_MUSIC_PROVIDER_ID);
        } else {
            vault
                .save_secret(QQ_MUSIC_PROVIDER_ID, trimmed)
                .map_err(|err| format!("保存 QQ 音乐 Cookie 失败：{err}"))?;
        }
    }

    if enabled {
        let storage: Arc<dyn SandboxStorageBridge> = Arc::new(MemorySandboxStorage::default());
        let sandbox = create_builtin_qq_provider(vault, storage)
            .map_err(|err| format!("加载 QQ 音乐 JS 音源失败：{err}"))?;
        state
            .core
            .register_provider(Arc::new(sandbox))
            .map_err(|err| format!("注册 QQ 音乐音源失败：{err}"))?;
    } else {
        let _ = state.core.unregister_provider(QQ_MUSIC_PROVIDER_ID);
    }

    Ok(build_provider_status_list(&state))
}

#[tauri::command]
pub async fn set_primary_audio_provider(
    state: State<'_, AppState>,
    provider_id: String,
) -> Result<Vec<AudioProviderStatus>, String> {
    let trimmed = provider_id.trim();
    if state
        .core
        .list_provider_ids()
        .iter()
        .any(|id| id == trimmed)
    {
        state
            .core
            .set_primary_provider(trimmed)
            .map_err(|err| format!("切换主音源失败：{err}"))?;
    }
    Ok(build_provider_status_list(&state))
}
