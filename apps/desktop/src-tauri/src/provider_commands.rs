use std::sync::Arc;

use bitaria_core::{
    AuthSessionStatus, BitAriaCore, CredentialVault, MemorySandboxStorage, NETEASE_PROVIDER_ID,
    PlatformCredentialVault, ProviderCapabilities, QQ_MUSIC_PROVIDER_ID, QrLoginTicket,
    QrPollState, SandboxStorageBridge, create_builtin_qq_provider,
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
    pub accent_color: String,
    pub scan_hint: String,
    pub capabilities: ProviderCapabilities,
}

async fn run_core_blocking<T, F>(core: BitAriaCore, task: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(BitAriaCore) -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || task(core))
        .await
        .map_err(|err| format!("background task join error: {err}"))?
}

fn qq_vault() -> Arc<dyn CredentialVault> {
    Arc::new(PlatformCredentialVault::with_default_dir())
}

fn build_provider_status_list(core: &BitAriaCore) -> Vec<AudioProviderStatus> {
    let registered = core.list_provider_ids();
    let primary_id = core.primary_provider_id().unwrap_or_default();
    let qq_has_cookie = qq_vault()
        .load_secret(QQ_MUSIC_PROVIDER_ID)
        .ok()
        .flatten()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let netease_enabled = registered.iter().any(|id| id == NETEASE_PROVIDER_ID);

    vec![
        AudioProviderStatus {
            provider_id: NETEASE_PROVIDER_ID.to_string(),
            display_name: "网易云音乐".to_string(),
            enabled: netease_enabled,
            is_primary: netease_enabled && primary_id == NETEASE_PROVIDER_ID,
            has_cookie: if netease_enabled {
                core.provider_auth_status(NETEASE_PROVIDER_ID)
                    .map(|s| s.logged_in)
                    .unwrap_or(false)
            } else {
                false
            },
            accent_color: "#e11d48".to_string(),
            scan_hint: "请使用网易云音乐 App 扫描二维码".to_string(),
            capabilities: if netease_enabled {
                core.provider_capabilities(NETEASE_PROVIDER_ID)
            } else {
                ProviderCapabilities::default()
            },
        },
        AudioProviderStatus {
            provider_id: QQ_MUSIC_PROVIDER_ID.to_string(),
            display_name: "QQ 音乐".to_string(),
            enabled: registered.iter().any(|id| id == QQ_MUSIC_PROVIDER_ID),
            is_primary: primary_id == QQ_MUSIC_PROVIDER_ID,
            has_cookie: qq_has_cookie,
            accent_color: "#16a34a".to_string(),
            scan_hint: "请使用手机 QQ 扫描二维码授权登录".to_string(),
            capabilities: if registered.iter().any(|id| id == QQ_MUSIC_PROVIDER_ID) {
                core.provider_capabilities(QQ_MUSIC_PROVIDER_ID)
            } else {
                ProviderCapabilities::default()
            },
        },
    ]
}

#[tauri::command]
pub async fn list_audio_providers(
    state: State<'_, AppState>,
) -> Result<Vec<AudioProviderStatus>, String> {
    let core = state.core.clone();
    run_core_blocking(core, |c| Ok(build_provider_status_list(&c))).await
}

#[tauri::command]
pub async fn set_netease_provider_enabled(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<Vec<AudioProviderStatus>, String> {
    let core = state.core.clone();
    run_core_blocking(core, move |c| {
        c.set_netease_enabled(enabled)
            .map_err(|err| format!("切换网易云音源插件失败：{err}"))?;
        Ok(build_provider_status_list(&c))
    })
    .await
}

#[tauri::command]
pub async fn set_qq_provider_enabled(
    state: State<'_, AppState>,
    enabled: bool,
    cookie: Option<String>,
) -> Result<Vec<AudioProviderStatus>, String> {
    let core = state.core.clone();
    run_core_blocking(core, move |c| {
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
            c.register_provider(Arc::new(sandbox))
                .map_err(|err| format!("注册 QQ 音乐音源失败：{err}"))?;
        } else {
            let _ = c.unregister_provider(QQ_MUSIC_PROVIDER_ID);
        }
        Ok(build_provider_status_list(&c))
    })
    .await
}

#[tauri::command]
pub async fn set_audio_provider_enabled(
    state: State<'_, AppState>,
    provider_id: String,
    enabled: bool,
    cookie: Option<String>,
) -> Result<Vec<AudioProviderStatus>, String> {
    match provider_id.trim() {
        NETEASE_PROVIDER_ID => set_netease_provider_enabled(state, enabled).await,
        QQ_MUSIC_PROVIDER_ID => set_qq_provider_enabled(state, enabled, cookie).await,
        other => Err(format!("未知声源插件：{other}")),
    }
}

#[tauri::command]
pub async fn set_primary_audio_provider(
    state: State<'_, AppState>,
    provider_id: String,
) -> Result<Vec<AudioProviderStatus>, String> {
    let core = state.core.clone();
    run_core_blocking(core, move |c| {
        let trimmed = provider_id.trim();
        if c.list_provider_ids().iter().any(|id| id == trimmed) {
            c.set_primary_provider(trimmed)
                .map_err(|err| format!("切换主音源失败：{err}"))?;
        }
        Ok(build_provider_status_list(&c))
    })
    .await
}

#[tauri::command]
pub async fn provider_qr_create(
    state: State<'_, AppState>,
    provider_id: String,
) -> Result<QrLoginTicket, String> {
    let core = state.core.clone();
    run_core_blocking(core, move |c| {
        c.provider_qr_create(&provider_id)
            .map_err(|err| err.to_string())
    })
    .await
}

#[tauri::command]
pub async fn provider_qr_poll(
    state: State<'_, AppState>,
    provider_id: String,
    unikey: String,
) -> Result<QrPollState, String> {
    let core = state.core.clone();
    run_core_blocking(core, move |c| {
        c.provider_qr_poll(&provider_id, &unikey)
            .map_err(|err| err.to_string())
    })
    .await
}

#[tauri::command]
pub async fn provider_auth_status(
    state: State<'_, AppState>,
    provider_id: String,
) -> Result<AuthSessionStatus, String> {
    let core = state.core.clone();
    run_core_blocking(core, move |c| {
        c.provider_auth_status(&provider_id)
            .map_err(|err| err.to_string())
    })
    .await
}

#[tauri::command]
pub async fn provider_auth_logout(
    state: State<'_, AppState>,
    provider_id: String,
) -> Result<(), String> {
    let core = state.core.clone();
    run_core_blocking(core, move |c| {
        c.provider_auth_logout(&provider_id)
            .map_err(|err| err.to_string())
    })
    .await
}

#[tauri::command]
pub async fn provider_import_cookies(
    state: State<'_, AppState>,
    provider_id: String,
    cookie_snapshot: String,
) -> Result<(), String> {
    let core = state.core.clone();
    run_core_blocking(core, move |c| {
        c.provider_import_cookies(&provider_id, &cookie_snapshot)
            .map_err(|err| err.to_string())
    })
    .await
}

#[tauri::command]
pub async fn provider_invoke_extension(
    state: State<'_, AppState>,
    provider_id: String,
    action: String,
    params: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let core = state.core.clone();
    let payload = params.unwrap_or_else(|| serde_json::json!({}));
    run_core_blocking(core, move |c| {
        c.provider_invoke_extension(&provider_id, &action, payload)
            .map_err(|err| err.to_string())
    })
    .await
}
