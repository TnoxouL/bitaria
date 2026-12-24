use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::config::default_desktop_config_dir;

const MAX_SKIN_CSS_BYTES: usize = 128 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkinManifestFile {
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_color_scheme")]
    pub color_scheme: String,
    #[serde(default)]
    pub tokens: Option<Value>,
    #[serde(default)]
    pub dark_tokens: Option<Value>,
    #[serde(default)]
    pub light_tokens: Option<Value>,
    #[serde(default)]
    pub stylesheet: Option<String>,
}

fn default_color_scheme() -> String {
    "dark".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledSkinPackage {
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: String,
    pub description: String,
    pub color_scheme: String,
    pub tokens: Option<Value>,
    pub dark_tokens: Option<Value>,
    pub light_tokens: Option<Value>,
    pub css: Option<String>,
    pub package_path: String,
}

pub fn validate_skin_id(skin_id: &str) -> Result<String, String> {
    let trimmed = skin_id.trim();
    if trimmed.is_empty() || trimmed.len() > 80 {
        return Err("皮肤 ID 长度必须在 1 到 80 个字符之间".to_string());
    }
    if trimmed.contains("..") || trimmed.starts_with('.') || trimmed.ends_with('.') {
        return Err("皮肤 ID 包含非法路径片段".to_string());
    }
    let valid = trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
    if !valid {
        return Err("皮肤 ID 仅允许字母、数字、点、横线与下划线".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn validate_safe_skin_css(css: &str) -> Result<(), String> {
    if css.len() > MAX_SKIN_CSS_BYTES {
        return Err("皮肤样式文件超过 128 KB 安全上限".to_string());
    }
    let lowered = css.to_ascii_lowercase();
    let forbidden = [
        "@import",
        "expression(",
        "javascript:",
        "behavior:",
        "-moz-binding",
        "url(http:",
        "url(https:",
        "url(\"http:",
        "url(\"https:",
        "url('http:",
        "url('https:",
        "url(//",
        "url(\"//",
        "url('//",
    ];
    for needle in forbidden {
        if lowered.contains(needle) {
            return Err(format!("皮肤样式包含被安全策略禁止的规则：{needle}"));
        }
    }
    Ok(())
}

pub fn skin_plugins_dir() -> PathBuf {
    default_desktop_config_dir().join("plugins").join("skins")
}

pub fn skin_package_dir(skin_id: &str) -> Result<PathBuf, String> {
    let safe_id = validate_skin_id(skin_id)?;
    Ok(skin_plugins_dir().join(safe_id))
}

fn skin_uninstalled_marker_in(skins_dir: &Path, skin_id: &str) -> PathBuf {
    skins_dir.join(format!(".uninstalled-{}", skin_id.trim()))
}

pub fn mark_skin_uninstalled(skin_id: &str) {
    if let Ok(safe_id) = validate_skin_id(skin_id) {
        let dir = skin_plugins_dir();
        if fs::create_dir_all(&dir).is_ok() {
            let _ = fs::write(skin_uninstalled_marker_in(&dir, &safe_id), b"1");
        }
    }
}

pub fn clear_skin_uninstalled(skin_id: &str) {
    if let Ok(safe_id) = validate_skin_id(skin_id) {
        let marker = skin_uninstalled_marker_in(&skin_plugins_dir(), &safe_id);
        if marker.exists() {
            let _ = fs::remove_file(marker);
        }
    }
}

fn bundled_skins_search_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(explicit) = std::env::var("BITARIA_BUNDLED_SKINS_DIR") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            roots.push(PathBuf::from(trimmed));
        }
    }
    if let Ok(exe_path) = std::env::current_exe()
        && let Some(exe_dir) = exe_path.parent()
    {
        roots.push(exe_dir.join("bundled-skins"));
        if let Some(parent) = exe_dir.parent() {
            roots.push(parent.join("Resources").join("bundled-skins"));
            roots.push(parent.join("share").join("bitaria").join("bundled-skins"));
        }
    }
    roots
}

fn copy_skin_files(src: &Path, dst: &Path) -> usize {
    let Ok(entries) = fs::read_dir(src) else {
        return 0;
    };
    if fs::create_dir_all(dst).is_err() {
        return 0;
    }
    let mut copied = 0usize;
    for entry in entries.flatten() {
        let from = entry.path();
        if !from.is_file() {
            continue;
        }
        let Some(name) = from.file_name() else {
            continue;
        };
        if fs::copy(&from, dst.join(name)).is_ok() {
            copied += 1;
        }
    }
    copied
}

pub fn seed_bundled_skins_from_roots(roots: &[PathBuf], skins_dir: &Path) -> usize {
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
            let Ok(safe_id) = validate_skin_id(&raw_id) else {
                continue;
            };
            if skin_uninstalled_marker_in(skins_dir, &safe_id).exists() {
                continue;
            }
            let dst_dir = skins_dir.join(&safe_id);
            let already_present = fs::read_dir(&dst_dir)
                .ok()
                .and_then(|mut it| it.next())
                .is_some();
            if already_present {
                continue;
            }
            if copy_skin_files(&src_dir, &dst_dir) > 0 {
                seeded += 1;
            }
        }
    }
    seeded
}

pub fn seed_bundled_skins_if_needed() -> usize {
    let roots = bundled_skins_search_roots();
    seed_bundled_skins_from_roots(&roots, &skin_plugins_dir())
}

pub fn load_skin_package_from_dir(dir: &Path) -> Result<InstalledSkinPackage, String> {
    let manifest_path = dir.join("manifest.json");
    let raw = fs::read_to_string(&manifest_path)
        .map_err(|err| format!("读取皮肤清单失败：{err}"))?;
    let manifest: SkinManifestFile =
        serde_json::from_str(&raw).map_err(|err| format!("解析皮肤清单 JSON 失败：{err}"))?;
    let safe_id = validate_skin_id(&manifest.id)?;
    let mut tokens = manifest.tokens;
    let mut dark_tokens = manifest.dark_tokens;
    let mut light_tokens = manifest.light_tokens;

    let tokens_file = dir.join("tokens.json");
    if tokens_file.is_file() {
        let raw_tokens = fs::read_to_string(&tokens_file)
            .map_err(|err| format!("读取皮肤令牌文件失败：{err}"))?;
        let parsed: Value = serde_json::from_str(&raw_tokens)
            .map_err(|err| format!("解析皮肤令牌 JSON 失败：{err}"))?;
        if dark_tokens.is_none() {
            dark_tokens = parsed.get("darkTokens").cloned();
        }
        if light_tokens.is_none() {
            light_tokens = parsed.get("lightTokens").cloned();
        }
        if tokens.is_none() {
            tokens = parsed
                .get("tokens")
                .cloned()
                .or_else(|| dark_tokens.clone())
                .or_else(|| light_tokens.clone())
                .or(Some(parsed));
        }
    }

    let css_name = manifest.stylesheet.as_deref().unwrap_or("theme.css");
    let css_path = dir.join(css_name);
    let css = if css_path.is_file() {
        let content = fs::read_to_string(&css_path)
            .map_err(|err| format!("读取皮肤样式文件失败：{err}"))?;
        validate_safe_skin_css(&content)?;
        Some(content)
    } else {
        None
    };

    Ok(InstalledSkinPackage {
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
        color_scheme: if manifest.color_scheme.eq_ignore_ascii_case("light") {
            "light".to_string()
        } else {
            "dark".to_string()
        },
        tokens,
        dark_tokens,
        light_tokens,
        css,
        package_path: dir.to_string_lossy().into_owned(),
    })
}

pub fn list_installed_skin_packages_in(skins_dir: &Path) -> Vec<InstalledSkinPackage> {
    let Ok(entries) = fs::read_dir(skins_dir) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    for entry in entries.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        if let Ok(pkg) = load_skin_package_from_dir(&dir) {
            items.push(pkg);
        }
    }
    items.sort_by(|a, b| a.id.cmp(&b.id));
    items
}

pub fn list_installed_skin_packages() -> Vec<InstalledSkinPackage> {
    list_installed_skin_packages_in(&skin_plugins_dir())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("bitaria-skin-test-{label}-{nanos}"));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn seed_scans_loads_and_respects_uninstall_marker() {
        let root = make_temp_dir("seed");
        let bundled = root.join("bundled-skins");
        let user_skins = root.join("user-skins");
        let skin_src = bundled.join("official.abyss-aurora");
        fs::create_dir_all(&skin_src).expect("create bundled skin");
        fs::write(
            skin_src.join("manifest.json"),
            r#"{"id":"official.abyss-aurora","name":"深海极光","version":"1.0.0","colorScheme":"dark"}"#,
        )
        .expect("write manifest");
        fs::write(
            skin_src.join("tokens.json"),
            r##"{"darkTokens":{"bgBase":"#060e0c","accent":"#2dd4bf"},
"lightTokens":{"bgBase":"#eefaf7","accent":"#0d9488"}}"##,
        )
        .expect("write tokens");
        fs::write(
            skin_src.join("theme.css"),
            "[data-bitaria-skin='official.abyss-aurora'] { --ba-accent: #2dd4bf; }",
        )
        .expect("write css");

        assert_eq!(seed_bundled_skins_from_roots(&[bundled.clone()], &user_skins), 1);
        let listed = list_installed_skin_packages_in(&user_skins);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, "official.abyss-aurora");
        assert!(listed[0].dark_tokens.is_some());
        assert!(listed[0].light_tokens.is_some());
        assert!(listed[0].css.is_some());

        fs::remove_dir_all(user_skins.join("official.abyss-aurora")).expect("remove skin");
        fs::write(skin_uninstalled_marker_in(&user_skins, "official.abyss-aurora"), b"1")
            .expect("write marker");
        assert_eq!(seed_bundled_skins_from_roots(&[bundled], &user_skins), 0);
        assert!(list_installed_skin_packages_in(&user_skins).is_empty());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_unsafe_css_and_invalid_skin_ids() {
        assert!(validate_skin_id("../evil").is_err());
        assert!(validate_skin_id("bad/id").is_err());
        assert!(validate_skin_id("official.kyoto-crimson").is_ok());

        assert!(validate_safe_skin_css("@import url('https://evil.example/a.css');").is_err());
        assert!(validate_safe_skin_css("body { background: url(https://evil.example/a.png); }").is_err());
        assert!(validate_safe_skin_css("body { color: #fff; }").is_ok());
    }
}
