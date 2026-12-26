use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::config::default_desktop_config_dir;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeatureManifestFile {
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub repo: String,
    #[serde(default)]
    pub cover: String,
    #[serde(default = "default_true")]
    pub enabled_by_default: bool,
    #[serde(default)]
    pub settings_schema: Vec<Value>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledFeaturePackage {
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: String,
    pub description: String,
    #[serde(default)]
    pub repo: String,
    #[serde(default)]
    pub cover: String,
    pub enabled_by_default: bool,
    pub settings_schema: Vec<Value>,
    pub package_path: String,
}

pub fn validate_feature_id(feature_id: &str) -> Result<String, String> {
    let trimmed = feature_id.trim();
    if trimmed.is_empty() || trimmed.len() > 80 {
        return Err("功能插件 ID 长度必须在 1 到 80 个字符之间".to_string());
    }
    if trimmed.contains("..") || trimmed.starts_with('.') || trimmed.ends_with('.') {
        return Err("功能插件 ID 包含非法路径片段".to_string());
    }
    let valid = trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
    if !valid {
        return Err("功能插件 ID 仅允许字母、数字、点、横线与下划线".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn feature_plugins_dir() -> PathBuf {
    default_desktop_config_dir().join("plugins").join("features")
}

pub fn feature_package_dir(feature_id: &str) -> Result<PathBuf, String> {
    let safe_id = validate_feature_id(feature_id)?;
    Ok(feature_plugins_dir().join(safe_id))
}

fn feature_uninstalled_marker_in(dir: &Path, feature_id: &str) -> PathBuf {
    dir.join(format!(".uninstalled-{}", feature_id.trim()))
}

pub fn mark_feature_uninstalled(feature_id: &str) {
    if let Ok(safe_id) = validate_feature_id(feature_id) {
        let dir = feature_plugins_dir();
        if fs::create_dir_all(&dir).is_ok() {
            let _ = fs::write(feature_uninstalled_marker_in(&dir, &safe_id), b"1");
        }
    }
}

pub fn clear_feature_uninstalled(feature_id: &str) {
    if let Ok(safe_id) = validate_feature_id(feature_id) {
        let marker = feature_uninstalled_marker_in(&feature_plugins_dir(), &safe_id);
        if marker.exists() {
            let _ = fs::remove_file(marker);
        }
    }
}

fn bundled_features_search_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(explicit) = std::env::var("BITARIA_BUNDLED_FEATURES_DIR") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            roots.push(PathBuf::from(trimmed));
        }
    }
    if let Ok(exe_path) = std::env::current_exe()
        && let Some(exe_dir) = exe_path.parent()
    {
        roots.push(exe_dir.join("bundled-features"));
        if let Some(parent) = exe_dir.parent() {
            roots.push(parent.join("Resources").join("bundled-features"));
            roots.push(parent.join("share").join("bitaria").join("bundled-features"));
        }
    }
    roots
}

fn copy_feature_files(src: &Path, dst: &Path) -> usize {
    let Ok(entries) = fs::read_dir(src) else {
        return 0;
    };
    if fs::create_dir_all(dst).is_err() {
        return 0;
    }
    let mut copied = 0usize;
    for entry in entries.flatten() {
        let from = entry.path();
        let Some(name) = from.file_name() else {
            continue;
        };
        let target = dst.join(name);
        if from.is_dir() {
            copied += copy_feature_files(&from, &target);
        } else if from.is_file() && fs::copy(&from, &target).is_ok() {
            copied += 1;
        }
    }
    copied
}

pub fn seed_bundled_features_from_roots(roots: &[PathBuf], dst_root: &Path) -> usize {
    let mut seeded = 0usize;
    for root in roots {
        let Ok(entries) = fs::read_dir(root) else {
            continue;
        };
        for entry in entries.flatten() {
            let src_dir = entry.path();
            if !src_dir.is_dir() {
                continue;
            }
            let Some(name_os) = src_dir.file_name() else {
                continue;
            };
            let raw_id = name_os.to_string_lossy();
            let Ok(safe_id) = validate_feature_id(&raw_id) else {
                continue;
            };
            if feature_uninstalled_marker_in(dst_root, &safe_id).exists() {
                continue;
            }
            let dst_dir = dst_root.join(&safe_id);
            let already_present = fs::read_dir(&dst_dir)
                .ok()
                .and_then(|mut it| it.next())
                .is_some();
            if already_present {
                continue;
            }
            if copy_feature_files(&src_dir, &dst_dir) > 0 {
                seeded += 1;
            }
        }
    }
    seeded
}

pub fn seed_bundled_features_if_needed() -> usize {
    let roots = bundled_features_search_roots();
    seed_bundled_features_from_roots(&roots, &feature_plugins_dir())
}

pub fn load_feature_package_from_dir(dir: &Path) -> Result<InstalledFeaturePackage, String> {
    let raw = fs::read_to_string(dir.join("manifest.json"))
        .map_err(|err| format!("读取功能插件清单失败：{err}"))?;
    let manifest: FeatureManifestFile =
        serde_json::from_str(&raw).map_err(|err| format!("解析功能插件清单失败：{err}"))?;
    let safe_id = validate_feature_id(&manifest.id)?;
    Ok(InstalledFeaturePackage {
        id: safe_id,
        name: if manifest.name.trim().is_empty() {
            manifest.id
        } else {
            manifest.name.trim().to_string()
        },
        version: if manifest.version.trim().is_empty() {
            "1.0.0".to_string()
        } else {
            manifest.version.trim().to_string()
        },
        author: if manifest.author.trim().is_empty() {
            "Community".to_string()
        } else {
            manifest.author.trim().to_string()
        },
        description: manifest.description.trim().to_string(),
        repo: manifest.repo.trim().to_string(),
        cover: resolve_local_cover_data_url(dir, manifest.cover.trim()).unwrap_or_else(|| {
            let raw_cover = manifest.cover.trim();
            if raw_cover.starts_with("http://")
                || raw_cover.starts_with("https://")
                || raw_cover.starts_with("data:")
            {
                raw_cover.to_string()
            } else {
                String::new()
            }
        }),
        enabled_by_default: manifest.enabled_by_default,
        settings_schema: manifest.settings_schema,
        package_path: dir.to_string_lossy().into_owned(),
    })
}

fn resolve_local_cover_data_url(dir: &Path, manifest_cover: &str) -> Option<String> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if !manifest_cover.is_empty()
        && !manifest_cover.starts_with("http://")
        && !manifest_cover.starts_with("https://")
        && !manifest_cover.starts_with("data:")
        && !manifest_cover.contains("..")
    {
        candidates.push(dir.join(manifest_cover));
    }
    for rel in [
        "assets/cover.webp",
        "assets/cover.png",
        "assets/cover.svg",
        "assets/cover.jpg",
        "cover.webp",
        "cover.png",
        "cover.svg",
        "cover.jpg",
    ] {
        candidates.push(dir.join(rel));
    }
    for path in candidates {
        if !path.is_file() {
            continue;
        }
        let Ok(bytes) = fs::read(&path) else {
            continue;
        };
        if bytes.is_empty() || bytes.len() > 2 * 1024 * 1024 {
            continue;
        }
        let mime = match path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref()
        {
            Some("webp") => "image/webp",
            Some("png") => "image/png",
            Some("svg") => "image/svg+xml",
            Some("jpg") | Some("jpeg") => "image/jpeg",
            _ => continue,
        };
        return Some(format!("data:{mime};base64,{}", encode_base64(&bytes)));
    }
    None
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = u32::from(chunk[0]);
        let b1 = if chunk.len() > 1 { u32::from(chunk[1]) } else { 0 };
        let b2 = if chunk.len() > 2 { u32::from(chunk[2]) } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

pub fn list_installed_feature_packages_in(dir: &Path) -> Vec<InstalledFeaturePackage> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir()
            && let Ok(pkg) = load_feature_package_from_dir(&p)
        {
            items.push(pkg);
        }
    }
    items.sort_by(|a, b| a.id.cmp(&b.id));
    items
}

pub fn list_installed_feature_packages() -> Vec<InstalledFeaturePackage> {
    list_installed_feature_packages_in(&feature_plugins_dir())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn seeds_lists_and_respects_uninstall_marker() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let root = std::env::temp_dir().join(format!("bitaria-feat-test-{nanos}"));
        let bundled = root.join("bundled-features");
        let user_dir = root.join("user-features");
        let src = bundled.join("official.playback-enhancer");
        fs::create_dir_all(&src).expect("mkdir");
        fs::write(
            src.join("manifest.json"),
            r#"{"id":"official.playback-enhancer","name":"听歌效率助手","version":"1.0.0"}"#,
        )
        .expect("write");

        assert_eq!(seed_bundled_features_from_roots(&[bundled.clone()], &user_dir), 1);
        let list = list_installed_feature_packages_in(&user_dir);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, "official.playback-enhancer");

        fs::remove_dir_all(user_dir.join("official.playback-enhancer")).expect("rm");
        fs::write(
            feature_uninstalled_marker_in(&user_dir, "official.playback-enhancer"),
            b"1",
        )
        .expect("marker");
        assert_eq!(seed_bundled_features_from_roots(&[bundled], &user_dir), 0);
        let _ = fs::remove_dir_all(&root);
    }
}
