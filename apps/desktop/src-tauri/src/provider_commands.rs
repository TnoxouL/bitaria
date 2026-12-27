use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use bitaria_core::{
    AuthSessionStatus, BitAriaCore, CredentialVault, FeatureManifestFile, InstalledFeaturePackage,
    InstalledSkinPackage, JsProviderManifest, MemorySandboxStorage, NETEASE_PROVIDER_ID,
    PlatformCredentialVault, ProviderCapabilities, QQ_MUSIC_PROVIDER_ID, QrLoginTicket,
    QrPollState, SandboxStorageBridge, SkinManifestFile, clear_feature_uninstalled,
    clear_provider_uninstalled, clear_skin_uninstalled, create_js_provider_from_manifest,
    create_qq_provider_from_script, discover_provider_packages, feature_package_dir,
    list_installed_feature_packages, list_installed_skin_packages, load_feature_package_from_dir,
    load_skin_package_from_dir, mark_feature_uninstalled, mark_provider_uninstalled,
    mark_skin_uninstalled, provider_package_dir, resolve_installed_qq_provider_script,
    skin_package_dir, validate_feature_id, validate_safe_skin_css, validate_skin_id,
};
use serde::Serialize;
use tauri::State;

use crate::AppState;

#[derive(Debug, Clone, Serialize)]
pub struct AudioProviderStatus {
    pub provider_id: String,
    pub display_name: String,
    pub version: Option<String>,
    pub enabled: bool,
    pub installed: bool,
    pub package_path: Option<String>,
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
    let netease_path = core.installed_netease_bridge_path();
    let netease_installed = netease_path.is_some();
    let qq_enabled = registered.iter().any(|id| id == QQ_MUSIC_PROVIDER_ID);
    let qq_path = resolve_installed_qq_provider_script();
    let qq_installed = qq_path.is_some();

    let discovered = discover_provider_packages();
    let netease_version = discovered
        .iter()
        .find(|d| d.provider_id == NETEASE_PROVIDER_ID)
        .map(|d| d.version.clone());
    let qq_version = discovered
        .iter()
        .find(|d| d.provider_id == QQ_MUSIC_PROVIDER_ID)
        .map(|d| d.version.clone());

    let mut list = vec![
        AudioProviderStatus {
            provider_id: NETEASE_PROVIDER_ID.to_string(),
            display_name: "网易云音乐".to_string(),
            version: netease_version,
            enabled: netease_enabled,
            installed: netease_installed,
            package_path: netease_path.map(|p| p.to_string_lossy().into_owned()),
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
            version: qq_version,
            enabled: qq_enabled,
            installed: qq_installed,
            package_path: qq_path.map(|p| p.to_string_lossy().into_owned()),
            is_primary: qq_enabled && primary_id == QQ_MUSIC_PROVIDER_ID,
            has_cookie: qq_has_cookie,
            accent_color: "#16a34a".to_string(),
            scan_hint: "请使用手机 QQ 扫描二维码授权登录".to_string(),
            capabilities: if qq_enabled {
                core.provider_capabilities(QQ_MUSIC_PROVIDER_ID)
            } else {
                ProviderCapabilities::default()
            },
        },
    ];
    for disc in discovered {
        if disc.provider_id == NETEASE_PROVIDER_ID || disc.provider_id == QQ_MUSIC_PROVIDER_ID {
            continue;
        }
        let pid = disc.provider_id;
        let enabled = registered.iter().any(|id| id == &pid);
        let has_cookie = qq_vault()
            .load_secret(&pid)
            .ok()
            .flatten()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);
        list.push(AudioProviderStatus {
            provider_id: pid.clone(),
            display_name: disc.display_name,
            version: Some(disc.version),
            enabled,
            installed: true,
            package_path: Some(disc.entry_path.to_string_lossy().into_owned()),
            is_primary: enabled && primary_id == pid,
            has_cookie,
            accent_color: disc.accent_color,
            scan_hint: disc.scan_hint,
            capabilities: if enabled {
                core.provider_capabilities(&pid)
            } else {
                ProviderCapabilities::default()
            },
        });
    }
    list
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
            let script_path = resolve_installed_qq_provider_script()
                .ok_or_else(|| "QQ 音乐外置声源包未安装，请先导入声源包".to_string())?;
            let script = fs::read_to_string(&script_path)
                .map_err(|err| format!("读取 QQ 音乐外置脚本失败：{err}"))?;
            let storage: Arc<dyn SandboxStorageBridge> = Arc::new(MemorySandboxStorage::default());
            let sandbox = create_qq_provider_from_script(&script, vault, storage)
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
        other => {
            let pid = other.to_string();
            let core = state.core.clone();
            run_core_blocking(core, move |c| {
                if !enabled {
                    let _ = c.unregister_provider(&pid);
                    return Ok(build_provider_status_list(&c));
                }
                let disc = discover_provider_packages()
                    .into_iter()
                    .find(|d| d.provider_id == pid)
                    .ok_or_else(|| format!("未找到外置声源包：{pid}"))?;
                if !disc.is_js {
                    return Err(format!("暂不支持动态启动该二进制声源：{pid}"));
                }
                let script = fs::read_to_string(&disc.entry_path)
                    .map_err(|err| format!("读取外置声源脚本失败：{err}"))?;
                let manifest = JsProviderManifest {
                    provider_id: disc.provider_id.clone(),
                    display_name: disc.display_name.clone(),
                    version: disc.version.clone(),
                    allowed_hosts: disc.allowed_hosts.clone(),
                    allow_private_network: false,
                    private_network_authorized: false,
                    memory_limit_bytes: 32 * 1024 * 1024,
                    execution_timeout_ms: 15_000,
                };
                let storage: Arc<dyn SandboxStorageBridge> =
                    Arc::new(MemorySandboxStorage::default());
                let sandbox =
                    create_js_provider_from_manifest(manifest, &script, qq_vault(), storage)
                        .map_err(|err| format!("加载外置 JS 声源失败：{err}"))?;
                c.register_provider(Arc::new(sandbox))
                    .map_err(|err| format!("注册外置 JS 声源失败：{err}"))?;
                Ok(build_provider_status_list(&c))
            })
            .await
        }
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

#[tauri::command]
pub async fn read_provider_ui_bundle(
    provider_id: String,
    entry_key: String,
) -> Result<Option<String>, String> {
    let pid = provider_id.trim().to_string();
    let key = entry_key.trim().to_string();
    if pid.is_empty() || key.is_empty() {
        return Ok(None);
    }
    let dir = provider_package_dir(&pid);
    let manifest_path = dir.join("manifest.json");
    if !manifest_path.is_file() {
        return Ok(None);
    }
    let raw_manifest =
        fs::read_to_string(&manifest_path).map_err(|err| format!("读取插件清单失败：{err}"))?;
    let parsed: serde_json::Value =
        serde_json::from_str(&raw_manifest).map_err(|err| format!("解析插件清单失败：{err}"))?;
    let rel = parsed
        .get("ui_entries")
        .and_then(|m| m.get(&key))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let Some(rel_path) = rel else {
        return Ok(None);
    };
    if rel_path.starts_with('/') || rel_path.starts_with('\\') || rel_path.contains("..") {
        return Err("非法插件 UI 入口路径".to_string());
    }
    let full_path = dir.join(rel_path);
    if !full_path.is_file() {
        return Ok(None);
    }
    let canon_dir = fs::canonicalize(&dir).map_err(|err| format!("校验插件目录失败：{err}"))?;
    let canon_file = fs::canonicalize(&full_path).map_err(|err| format!("校验插件文件失败：{err}"))?;
    if !canon_file.starts_with(&canon_dir) {
        return Err("插件 UI 入口超出包目录边界".to_string());
    }
    let code = fs::read_to_string(&canon_file).map_err(|err| format!("读取插件 UI 失败：{err}"))?;
    Ok(Some(code))
}

#[tauri::command]
pub async fn pick_provider_package_file() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let picked = rfd::FileDialog::new()
            .set_title("选择声源引擎包或脚本文件")
            .add_filter("声源包 / 程序 / 脚本", &["zip", "exe", "bin", "js"])
            .pick_file();
        Ok(picked.map(|p| p.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|err| format!("打开文件选择器失败：{err}"))?
}

fn extract_zip_package(
    zip_path: &std::path::Path,
    dst_dir: &std::path::Path,
) -> Result<(), String> {
    let file = fs::File::open(zip_path).map_err(|err| format!("打开压缩包失败：{err}"))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|err| format!("解析压缩包失败：{err}"))?;
    for idx in 0..archive.len() {
        let mut entry = archive
            .by_index(idx)
            .map_err(|err| format!("读取压缩包条目失败：{err}"))?;
        let Some(enclosed) = entry.enclosed_name() else {
            continue;
        };
        let out_path = dst_dir.join(enclosed);
        if entry.is_dir() {
            fs::create_dir_all(&out_path).map_err(|err| format!("创建目录失败：{err}"))?;
            continue;
        }
        if let Some(parent) = out_path.parent() {
            fs::create_dir_all(parent).map_err(|err| format!("创建目录失败：{err}"))?;
        }
        let mut out_file =
            fs::File::create(&out_path).map_err(|err| format!("写入文件失败：{err}"))?;
        std::io::copy(&mut entry, &mut out_file).map_err(|err| format!("解压文件失败：{err}"))?;
        #[cfg(unix)]
        if let Some(mode) = entry.unix_mode() {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&out_path, fs::Permissions::from_mode(mode));
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn install_provider_package(
    state: State<'_, AppState>,
    provider_id: String,
    source_path: String,
) -> Result<Vec<AudioProviderStatus>, String> {
    let core = state.core.clone();
    run_core_blocking(core, move |c| {
        let pid = provider_id.trim();
        if pid != NETEASE_PROVIDER_ID && pid != QQ_MUSIC_PROVIDER_ID {
            return Err(format!("暂不支持外部包安装：{pid}"));
        }
        let src = PathBuf::from(source_path.trim());
        if !src.is_file() {
            return Err("所选插件包文件不存在".to_string());
        }
        if pid == NETEASE_PROVIDER_ID {
            let _ = c.set_netease_enabled(false);
        } else {
            let _ = c.unregister_provider(QQ_MUSIC_PROVIDER_ID);
        }
        let dst_dir = provider_package_dir(pid);
        if dst_dir.exists() {
            let _ = fs::remove_dir_all(&dst_dir);
        }
        fs::create_dir_all(&dst_dir).map_err(|err| format!("创建插件目录失败：{err}"))?;
        let is_zip = src
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("zip"))
            .unwrap_or(false);
        if is_zip {
            extract_zip_package(&src, &dst_dir)?;
        } else {
            let target_name = if pid == NETEASE_PROVIDER_ID {
                if cfg!(windows) {
                    "bitaria-ncm-bridge.exe"
                } else {
                    "bitaria-ncm-bridge"
                }
            } else {
                "qqmusic-provider.js"
            };
            let dst = dst_dir.join(target_name);
            fs::copy(&src, &dst).map_err(|err| format!("复制声源插件文件失败：{err}"))?;
            #[cfg(unix)]
            if pid == NETEASE_PROVIDER_ID {
                use std::os::unix::fs::PermissionsExt;
                if let Ok(meta) = fs::metadata(&dst) {
                    let mut perms = meta.permissions();
                    perms.set_mode(0o755);
                    let _ = fs::set_permissions(&dst, perms);
                }
            }
        }
        clear_provider_uninstalled(pid);
        if pid == NETEASE_PROVIDER_ID {
            c.set_netease_enabled(true)
                .map_err(|err| format!("启用刚安装的声源插件失败：{err}"))?;
        } else {
            let script_path = resolve_installed_qq_provider_script()
                .ok_or_else(|| "安装包中未找到 qqmusic-provider.js".to_string())?;
            let script = fs::read_to_string(&script_path)
                .map_err(|err| format!("读取 QQ 音乐外置脚本失败：{err}"))?;
            let storage: Arc<dyn SandboxStorageBridge> = Arc::new(MemorySandboxStorage::default());
            let sandbox = create_qq_provider_from_script(&script, qq_vault(), storage)
                .map_err(|err| format!("加载 QQ 音乐 JS 音源失败：{err}"))?;
            c.register_provider(Arc::new(sandbox))
                .map_err(|err| format!("注册 QQ 音乐音源失败：{err}"))?;
        }
        Ok(build_provider_status_list(&c))
    })
    .await
}

#[tauri::command]
pub async fn uninstall_provider_package(
    state: State<'_, AppState>,
    provider_id: String,
) -> Result<Vec<AudioProviderStatus>, String> {
    let core = state.core.clone();
    run_core_blocking(core, move |c| {
        let pid = provider_id.trim();
        if pid == NETEASE_PROVIDER_ID {
            let _ = c.set_netease_enabled(false);
        } else if pid == QQ_MUSIC_PROVIDER_ID {
            let _ = c.unregister_provider(QQ_MUSIC_PROVIDER_ID);
        } else {
            return Err(format!("未知声源插件：{pid}"));
        }
        let pkg_dir = provider_package_dir(pid);
        if pkg_dir.exists() {
            fs::remove_dir_all(&pkg_dir).map_err(|err| format!("移除插件包目录失败：{err}"))?;
        }
        mark_provider_uninstalled(pid);
        Ok(build_provider_status_list(&c))
    })
    .await
}

#[tauri::command]
pub async fn list_skin_packages() -> Result<Vec<InstalledSkinPackage>, String> {
    tauri::async_runtime::spawn_blocking(list_installed_skin_packages)
        .await
        .map_err(|err| format!("读取外置皮肤列表失败：{err}"))
}

#[tauri::command]
pub async fn pick_skin_package_file() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let picked = rfd::FileDialog::new()
            .set_title("选择 L1 外置皮肤包 (.zip / .json)")
            .add_filter("BitAria 皮肤包", &["zip", "json"])
            .pick_file();
        Ok(picked.map(|p| p.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|err| format!("打开文件选择器失败：{err}"))?
}

fn copy_dir_recursive_flat(src: &std::path::Path, dst: &std::path::Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|err| format!("创建插件目录失败：{err}"))?;
    let entries = fs::read_dir(src).map_err(|err| format!("读取暂存目录失败：{err}"))?;
    for entry in entries.flatten() {
        let from = entry.path();
        let Some(name) = from.file_name() else {
            continue;
        };
        let target = dst.join(name);
        if from.is_dir() {
            copy_dir_recursive_flat(&from, &target)?;
        } else if from.is_file() {
            fs::copy(&from, &target).map_err(|err| format!("复制插件文件失败：{err}"))?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn install_skin_package(
    source_path: String,
) -> Result<Vec<InstalledSkinPackage>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let src = PathBuf::from(source_path.trim());
        if !src.is_file() {
            return Err("所选皮肤包文件不存在".to_string());
        }
        let is_zip = src
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("zip"))
            .unwrap_or(false);
        if is_zip {
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let tmp_dir = std::env::temp_dir().join(format!("bitaria-skin-stage-{stamp}"));
            let _ = fs::remove_dir_all(&tmp_dir);
            fs::create_dir_all(&tmp_dir).map_err(|err| format!("创建临时解压目录失败：{err}"))?;
            let res = (|| -> Result<String, String> {
                extract_zip_package(&src, &tmp_dir)?;
                let loaded = load_skin_package_from_dir(&tmp_dir)?;
                let dst_dir = skin_package_dir(&loaded.id)?;
                if dst_dir.exists() {
                    let _ = fs::remove_dir_all(&dst_dir);
                }
                copy_dir_recursive_flat(&tmp_dir, &dst_dir)?;
                Ok(loaded.id)
            })();
            let _ = fs::remove_dir_all(&tmp_dir);
            let installed_id = res?;
            clear_skin_uninstalled(&installed_id);
        } else {
            let raw = fs::read_to_string(&src).map_err(|err| format!("读取皮肤清单失败：{err}"))?;
            let manifest: SkinManifestFile =
                serde_json::from_str(&raw).map_err(|err| format!("解析皮肤 JSON 失败：{err}"))?;
            let safe_id = validate_skin_id(&manifest.id)?;
            if let Some(css) = serde_json::from_str::<serde_json::Value>(&raw)
                .ok()
                .and_then(|v| {
                    v.get("customCss")
                        .and_then(|c| c.as_str())
                        .map(str::to_string)
                })
            {
                validate_safe_skin_css(&css)?;
            }
            let dst_dir = skin_package_dir(&safe_id)?;
            if dst_dir.exists() {
                let _ = fs::remove_dir_all(&dst_dir);
            }
            fs::create_dir_all(&dst_dir).map_err(|err| format!("创建皮肤目录失败：{err}"))?;
            fs::write(dst_dir.join("manifest.json"), raw)
                .map_err(|err| format!("保存皮肤清单失败：{err}"))?;
            clear_skin_uninstalled(&safe_id);
        }
        Ok(list_installed_skin_packages())
    })
    .await
    .map_err(|err| format!("安装皮肤包任务异常：{err}"))?
}

#[tauri::command]
pub async fn uninstall_skin_package(skin_id: String) -> Result<Vec<InstalledSkinPackage>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe_id = validate_skin_id(&skin_id)?;
        let dst_dir = skin_package_dir(&safe_id)?;
        if dst_dir.exists() {
            fs::remove_dir_all(&dst_dir).map_err(|err| format!("删除皮肤包目录失败：{err}"))?;
        }
        mark_skin_uninstalled(&safe_id);
        Ok(list_installed_skin_packages())
    })
    .await
    .map_err(|err| format!("卸载皮肤包任务异常：{err}"))?
}

fn download_https_to_temp(
    download_url: &str,
    default_ext: &str,
    max_bytes: u64,
) -> Result<PathBuf, String> {
    let trimmed = download_url.trim();
    if !trimmed.starts_with("https://") {
        return Err("仅允许通过 HTTPS 链接在线下载插件包".to_string());
    }
    let clean_path = trimmed.split('?').next().unwrap_or(trimmed);
    let ext = if clean_path.to_ascii_lowercase().ends_with(".zip") {
        "zip"
    } else if clean_path.to_ascii_lowercase().ends_with(".json") {
        "json"
    } else if clean_path.to_ascii_lowercase().ends_with(".js") {
        "js"
    } else if clean_path.to_ascii_lowercase().ends_with(".exe") {
        "exe"
    } else {
        default_ext
    };
    let agent = ureq::AgentBuilder::new()
        .timeout(std::time::Duration::from_secs(30))
        .build();
    let resp = agent
        .get(trimmed)
        .set("User-Agent", "BitAria-Desktop/0.5.0")
        .call()
        .map_err(|err| format!("在线下载插件包失败：{err}"))?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_path = std::env::temp_dir().join(format!("bitaria-dl-{stamp}.{ext}"));
    let mut out = fs::File::create(&tmp_path).map_err(|err| format!("创建临时文件失败：{err}"))?;
    let mut reader = std::io::Read::take(resp.into_reader(), max_bytes + 1);
    let written =
        std::io::copy(&mut reader, &mut out).map_err(|err| format!("保存下载数据失败：{err}"))?;
    if written > max_bytes {
        let _ = fs::remove_file(&tmp_path);
        return Err("插件包体积超过安全限制".to_string());
    }
    Ok(tmp_path)
}

#[tauri::command]
pub async fn install_provider_package_from_url(
    state: State<'_, AppState>,
    provider_id: String,
    download_url: String,
) -> Result<Vec<AudioProviderStatus>, String> {
    let url_owned = download_url.clone();
    let tmp_path = tauri::async_runtime::spawn_blocking(move || {
        download_https_to_temp(&url_owned, "zip", 64 * 1024 * 1024)
    })
    .await
    .map_err(|err| format!("下载任务异常：{err}"))??;
    let res =
        install_provider_package(state, provider_id, tmp_path.to_string_lossy().into_owned()).await;
    let _ = fs::remove_file(&tmp_path);
    res
}

#[tauri::command]
pub async fn install_skin_package_from_url(
    download_url: String,
) -> Result<Vec<InstalledSkinPackage>, String> {
    let url_owned = download_url.clone();
    let tmp_path = tauri::async_runtime::spawn_blocking(move || {
        download_https_to_temp(&url_owned, "zip", 16 * 1024 * 1024)
    })
    .await
    .map_err(|err| format!("下载任务异常：{err}"))??;
    let res = install_skin_package(tmp_path.to_string_lossy().into_owned()).await;
    let _ = fs::remove_file(&tmp_path);
    res
}

#[tauri::command]
pub async fn install_feature_package_from_url(
    download_url: String,
) -> Result<Vec<InstalledFeaturePackage>, String> {
    let url_owned = download_url.clone();
    let tmp_path = tauri::async_runtime::spawn_blocking(move || {
        download_https_to_temp(&url_owned, "zip", 32 * 1024 * 1024)
    })
    .await
    .map_err(|err| format!("下载任务异常：{err}"))??;
    let res = install_feature_package(tmp_path.to_string_lossy().into_owned()).await;
    let _ = fs::remove_file(&tmp_path);
    res
}

#[tauri::command]
pub async fn list_feature_packages() -> Result<Vec<InstalledFeaturePackage>, String> {
    tauri::async_runtime::spawn_blocking(list_installed_feature_packages)
        .await
        .map_err(|err| format!("读取外置功能插件列表失败：{err}"))
}

#[tauri::command]
pub async fn pick_feature_package_file() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let picked = rfd::FileDialog::new()
            .set_title("选择 L2 外置功能插件包 (.zip / .json)")
            .add_filter("BitAria 功能插件包", &["zip", "json"])
            .pick_file();
        Ok(picked.map(|p| p.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|err| format!("打开文件选择器失败：{err}"))?
}

#[tauri::command]
pub async fn install_feature_package(
    source_path: String,
) -> Result<Vec<InstalledFeaturePackage>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let src = PathBuf::from(source_path.trim());
        if !src.is_file() {
            return Err("所选功能插件包不存在".to_string());
        }
        let is_zip = src
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("zip"))
            .unwrap_or(false);
        if is_zip {
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let tmp_dir = std::env::temp_dir().join(format!("bitaria-feat-stage-{stamp}"));
            let _ = fs::remove_dir_all(&tmp_dir);
            fs::create_dir_all(&tmp_dir).map_err(|err| format!("创建临时目录失败：{err}"))?;
            let res = (|| -> Result<String, String> {
                extract_zip_package(&src, &tmp_dir)?;
                let loaded = load_feature_package_from_dir(&tmp_dir)?;
                let dst_dir = feature_package_dir(&loaded.id)?;
                if dst_dir.exists() {
                    let _ = fs::remove_dir_all(&dst_dir);
                }
                copy_dir_recursive_flat(&tmp_dir, &dst_dir)?;
                Ok(loaded.id)
            })();
            let _ = fs::remove_dir_all(&tmp_dir);
            let installed_id = res?;
            clear_feature_uninstalled(&installed_id);
        } else {
            let raw =
                fs::read_to_string(&src).map_err(|err| format!("读取功能插件清单失败：{err}"))?;
            let manifest: FeatureManifestFile = serde_json::from_str(&raw)
                .map_err(|err| format!("解析功能插件 JSON 失败：{err}"))?;
            let safe_id = validate_feature_id(&manifest.id)?;
            let dst_dir = feature_package_dir(&safe_id)?;
            if dst_dir.exists() {
                let _ = fs::remove_dir_all(&dst_dir);
            }
            fs::create_dir_all(&dst_dir).map_err(|err| format!("创建功能插件目录失败：{err}"))?;
            fs::write(dst_dir.join("manifest.json"), raw)
                .map_err(|err| format!("保存功能插件清单失败：{err}"))?;
            clear_feature_uninstalled(&safe_id);
        }
        Ok(list_installed_feature_packages())
    })
    .await
    .map_err(|err| format!("安装功能插件任务异常：{err}"))?
}

#[tauri::command]
pub async fn uninstall_feature_package(
    feature_id: String,
) -> Result<Vec<InstalledFeaturePackage>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe_id = validate_feature_id(&feature_id)?;
        let dst_dir = feature_package_dir(&safe_id)?;
        if dst_dir.exists() {
            fs::remove_dir_all(&dst_dir).map_err(|err| format!("删除功能插件目录失败：{err}"))?;
        }
        mark_feature_uninstalled(&safe_id);
        Ok(list_installed_feature_packages())
    })
    .await
    .map_err(|err| format!("卸载功能插件任务异常：{err}"))?
}
