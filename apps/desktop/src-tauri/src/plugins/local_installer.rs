use std::fs;
use std::io::Read;
use std::path::Path;

use serde::Serialize;
use serde_json::Value;
use tauri::State;

use crate::AppState;
use crate::provider_commands::{
    install_feature_package, install_provider_package, install_skin_package,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledLocalPluginItem {
    pub id: String,
    pub name: String,
    pub level: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkippedLocalPluginItem {
    pub file_name: String,
    pub reason: String,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalPluginInstallReport {
    pub installed: Vec<InstalledLocalPluginItem>,
    pub skipped: Vec<SkippedLocalPluginItem>,
}

enum DetectedKind {
    L1Skin,
    L2Feature,
    L3Provider,
}

fn read_manifest_json_from_path(path: &Path) -> Result<Value, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if ext == "json" {
        let raw = fs::read_to_string(path).map_err(|_| "无法读取 JSON 文件".to_string())?;
        return serde_json::from_str(&raw).map_err(|_| "JSON 格式无效".to_string());
    }
    if ext != "zip" {
        return Err("仅支持 .zip 插件包或 .json 插件清单".to_string());
    }
    let file = fs::File::open(path).map_err(|_| "无法打开压缩包".to_string())?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|_| "不是有效的 .zip 压缩包".to_string())?;
    for i in 0..archive.len() {
        let Ok(mut entry) = archive.by_index(i) else {
            continue;
        };
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().replace('\\', "/");
        if name == "manifest.json" || name.ends_with("/manifest.json") {
            let mut buf = String::new();
            entry
                .read_to_string(&mut buf)
                .map_err(|_| "无法读取 manifest.json".to_string())?;
            return serde_json::from_str(&buf)
                .map_err(|_| "manifest.json 格式无效".to_string());
        }
    }
    Err("压缩包内缺少 manifest.json".to_string())
}

fn detect_plugin_kind(manifest: &Value) -> Result<(DetectedKind, String, String), String> {
    let obj = manifest
        .as_object()
        .ok_or_else(|| "插件清单必须为 JSON 对象".to_string())?;
    let id = obj
        .get("id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            obj.get("provider_id")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .ok_or_else(|| "清单缺少 id 字段".to_string())?
        .to_string();
    let name = obj
        .get("name")
        .or_else(|| obj.get("display_name"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&id)
        .to_string();

    let kind = obj.get("kind").and_then(|v| v.as_str()).unwrap_or("");
    let has_provider_id = obj
        .get("provider_id")
        .or_else(|| obj.get("providerId"))
        .and_then(|v| v.as_str())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);

    if kind == "provider" || has_provider_id {
        return Ok((DetectedKind::L3Provider, id, name));
    }
    if kind == "feature"
        || (kind.is_empty()
            && (obj.contains_key("enabledByDefault") || obj.contains_key("settingsSchema"))
            && !obj.contains_key("tokens")
            && !obj.contains_key("colorScheme"))
    {
        return Ok((DetectedKind::L2Feature, id, name));
    }
    if kind == "theme"
        || kind == "slot"
        || obj.contains_key("tokens")
        || obj.contains_key("darkTokens")
        || obj.contains_key("lightTokens")
        || obj.contains_key("colorScheme")
        || obj.contains_key("slots")
    {
        return Ok((DetectedKind::L1Skin, id, name));
    }
    Err("不符合 BitAria 插件清单规范".to_string())
}

#[tauri::command]
pub async fn pick_local_plugin_files() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let picked = rfd::FileDialog::new()
            .set_title("选择本地 BitAria 插件包（支持多选 .zip / .json）")
            .add_filter("BitAria 插件包", &["zip", "json"])
            .pick_files();
        Ok(picked
            .unwrap_or_default()
            .into_iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect())
    })
    .await
    .map_err(|err| format!("打开文件选择器失败：{err}"))?
}

#[tauri::command]
pub async fn install_local_plugin_packages(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<LocalPluginInstallReport, String> {
    let mut report = LocalPluginInstallReport::default();
    for raw_path in paths {
        let trimmed = raw_path.trim().to_string();
        if trimmed.is_empty() {
            continue;
        }
        let path_obj = Path::new(&trimmed);
        let file_name = path_obj
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&trimmed)
            .to_string();
        if !path_obj.is_file() {
            report.skipped.push(SkippedLocalPluginItem {
                file_name,
                reason: "不是有效文件".to_string(),
            });
            continue;
        }
        let manifest = match read_manifest_json_from_path(path_obj) {
            Ok(v) => v,
            Err(reason) => {
                report.skipped.push(SkippedLocalPluginItem { file_name, reason });
                continue;
            }
        };
        let (kind, id, name) = match detect_plugin_kind(&manifest) {
            Ok(v) => v,
            Err(reason) => {
                report.skipped.push(SkippedLocalPluginItem { file_name, reason });
                continue;
            }
        };
        match kind {
            DetectedKind::L1Skin => match install_skin_package(trimmed).await {
                Ok(_) => report.installed.push(InstalledLocalPluginItem {
                    id,
                    name,
                    level: "L1".to_string(),
                }),
                Err(reason) => report.skipped.push(SkippedLocalPluginItem { file_name, reason }),
            },
            DetectedKind::L2Feature => match install_feature_package(trimmed).await {
                Ok(_) => report.installed.push(InstalledLocalPluginItem {
                    id,
                    name,
                    level: "L2".to_string(),
                }),
                Err(reason) => report.skipped.push(SkippedLocalPluginItem { file_name, reason }),
            },
            DetectedKind::L3Provider => {
                let provider_id = manifest
                    .get("provider_id")
                    .or_else(|| manifest.get("providerId"))
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(&id)
                    .to_string();
                match install_provider_package(state.clone(), provider_id, trimmed).await {
                    Ok(_) => report.installed.push(InstalledLocalPluginItem {
                        id,
                        name,
                        level: "L3".to_string(),
                    }),
                    Err(reason) => {
                        report.skipped.push(SkippedLocalPluginItem { file_name, reason })
                    }
                }
            }
        }
    }
    Ok(report)
}
