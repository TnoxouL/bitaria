use std::process::Command;

use serde::{Deserialize, Serialize};

const LATEST_RELEASE_API: &str = "https://api.github.com/repos/TnoxouL/bitaria/releases/latest";
const FALLBACK_RELEASES_URL: &str = "https://github.com/TnoxouL/bitaria/releases";

#[derive(Debug, Clone, Serialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_name: String,
    pub release_url: String,
    pub download_url: String,
    pub asset_name: Option<String>,
    pub published_at: Option<String>,
    pub release_notes: String,
}

#[derive(Debug, Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    html_url: Option<String>,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

fn parse_semver_key(raw: &str) -> (u64, u64, u64, u8, String) {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    let (core, pre) = match trimmed.split_once('-') {
        Some((c, p)) => (c, p.to_string()),
        None => (trimmed, String::new()),
    };
    let mut parts = core.split('.');
    let major = parts
        .next()
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);
    let minor = parts
        .next()
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);
    let patch = parts
        .next()
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);
    let stability = if pre.is_empty() { 1 } else { 0 };
    (major, minor, patch, stability, pre)
}

fn is_newer_version(latest: &str, current: &str) -> bool {
    parse_semver_key(latest) > parse_semver_key(current)
}

fn pick_recommended_asset(assets: &[GithubAsset]) -> Option<&GithubAsset> {
    let find_by = |predicate: &dyn Fn(&str) -> bool| {
        assets
            .iter()
            .find(|a| predicate(&a.name.to_ascii_lowercase()))
    };

    #[cfg(target_os = "windows")]
    {
        return find_by(&|n| n.ends_with("-setup.exe"))
            .or_else(|| find_by(&|n| n.ends_with(".exe")))
            .or_else(|| find_by(&|n| n.contains("windows") && n.ends_with(".zip")));
    }

    #[cfg(target_os = "macos")]
    {
        #[cfg(target_arch = "aarch64")]
        let preferred = find_by(&|n| n.contains("arm64") && n.ends_with(".dmg"))
            .or_else(|| find_by(&|n| n.contains("aarch64") && n.ends_with(".dmg")));
        #[cfg(not(target_arch = "aarch64"))]
        let preferred = find_by(&|n| {
            (n.contains("x64") || n.contains("x86_64") || n.contains("intel"))
                && n.ends_with(".dmg")
        });
        return preferred.or_else(|| find_by(&|n| n.ends_with(".dmg")));
    }

    #[cfg(target_os = "linux")]
    {
        return find_by(&|n| n.ends_with(".appimage"))
            .or_else(|| find_by(&|n| n.ends_with(".deb")))
            .or_else(|| find_by(&|n| n.ends_with(".rpm")))
            .or_else(|| find_by(&|n| n.ends_with(".pkg.tar.zst")));
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        let _ = find_by;
        None
    }
}

fn fetch_latest_release_json() -> Result<String, String> {
    #[cfg(windows)]
    let curl_bin = "curl.exe";
    #[cfg(not(windows))]
    let curl_bin = "curl";

    let mut cmd = Command::new(curl_bin);
    cmd.args([
        "-fsSL",
        "--max-time",
        "10",
        "-H",
        "Accept: application/vnd.github+json",
        "-H",
        &format!("User-Agent: BitAria/{}", env!("CARGO_PKG_VERSION")),
        LATEST_RELEASE_API,
    ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }

    let output = cmd
        .output()
        .map_err(|err| format!("无法调用网络请求工具：{err}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "连接 GitHub 获取最新版本失败，请检查网络连接".to_string()
        } else {
            format!("获取最新版本失败：{stderr}")
        });
    }
    String::from_utf8(output.stdout).map_err(|err| format!("响应编码无效：{err}"))
}

#[tauri::command]
pub async fn check_for_updates() -> Result<UpdateCheckResult, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let raw = fetch_latest_release_json()?;
        let release: GithubRelease =
            serde_json::from_str(&raw).map_err(|err| format!("解析版本信息失败：{err}"))?;
        let current_version = env!("CARGO_PKG_VERSION").to_string();
        let latest_version = release
            .tag_name
            .trim()
            .trim_start_matches(['v', 'V'])
            .to_string();
        let has_update = is_newer_version(&latest_version, &current_version);
        let release_url = release
            .html_url
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| FALLBACK_RELEASES_URL.to_string());
        let picked = pick_recommended_asset(&release.assets);
        let download_url = picked
            .map(|a| a.browser_download_url.clone())
            .unwrap_or_else(|| release_url.clone());
        let asset_name = picked.map(|a| a.name.clone());
        let release_name = release
            .name
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| format!("BitAria v{latest_version}"));
        let release_notes = release.body.unwrap_or_default().trim().to_string();

        Ok(UpdateCheckResult {
            current_version,
            latest_version,
            has_update,
            release_name,
            release_url,
            download_url,
            asset_name,
            published_at: release.published_at,
            release_notes,
        })
    })
    .await
    .map_err(|err| format!("检查更新任务异常：{err}"))?
}

#[tauri::command]
pub async fn download_and_install_update(
    app: tauri::AppHandle,
    download_url: String,
) -> Result<(), String> {
    let trimmed = download_url.trim().to_string();
    let allowed = trimmed.starts_with("https://github.com/TnoxouL/bitaria/releases/download/")
        && trimmed.to_ascii_lowercase().ends_with("-setup.exe")
        && !trimmed.chars().any(|c| c.is_control());
    if !allowed {
        return Err("仅支持从 BitAria 官方 GitHub Release 下载 Windows 安装包".to_string());
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err("当前平台请点击手动下载安装包更新".to_string())
    }

    #[cfg(target_os = "windows")]
    {
        let exe_path = tauri::async_runtime::spawn_blocking(move || {
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let dst = std::env::temp_dir().join(format!("BitAria-update-{stamp}.exe"));
            let mut cmd = Command::new("curl.exe");
            cmd.args([
                "-fsSL",
                "--max-time",
                "180",
                "-o",
                &dst.to_string_lossy(),
                &trimmed,
            ]);
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
            let out = cmd
                .output()
                .map_err(|err| format!("启动下载工具失败：{err}"))?;
            if !out.status.success() {
                let _ = std::fs::remove_file(&dst);
                let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                return Err(if stderr.is_empty() {
                    "下载更新安装包失败，请检查网络连接".to_string()
                } else {
                    format!("下载更新安装包失败：{stderr}")
                });
            }
            if !dst.is_file() {
                return Err("下载完成但未找到安装包文件".to_string());
            }
            Ok::<std::path::PathBuf, String>(dst)
        })
        .await
        .map_err(|err| format!("下载更新任务异常：{err}"))??;

        let is_all_users = std::env::current_exe()
            .ok()
            .and_then(|p| p.to_str().map(|s| s.to_ascii_lowercase()))
            .is_some_and(|s| s.contains("\\program files"));
        let mode_arg = if is_all_users {
            "/AllUsers /S /LAUNCH"
        } else {
            "/CurrentUser /S /LAUNCH"
        };
        if is_all_users {
            use std::ffi::OsStr;
            use std::os::windows::ffi::OsStrExt;
            use windows::Win32::UI::Shell::ShellExecuteW;
            use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
            use windows::core::{PCWSTR, w};

            let wide_exe: Vec<u16> = OsStr::new(&exe_path).encode_wide().chain(Some(0)).collect();
            let wide_args: Vec<u16> = OsStr::new(mode_arg).encode_wide().chain(Some(0)).collect();
            let ret = unsafe {
                ShellExecuteW(
                    None,
                    w!("runas"),
                    PCWSTR(wide_exe.as_ptr()),
                    PCWSTR(wide_args.as_ptr()),
                    PCWSTR::null(),
                    SW_SHOWNORMAL,
                )
            };
            if (ret.0 as isize) <= 32 {
                return Err("启动管理员权限静默更新失败或已取消".to_string());
            }
        } else {
            let mut installer = Command::new(&exe_path);
            installer.args(["/CurrentUser", "/S", "/LAUNCH"]);
            installer
                .spawn()
                .map_err(|err| format!("启动静默更新安装器失败：{err}"))?;
        }
        app.exit(0);
        Ok(())
    }
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://"))
        || trimmed.chars().any(|c| c.is_control())
    {
        return Err("仅支持打开 http/https 外部链接".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        use windows::core::{PCWSTR, w};

        let wide_url: Vec<u16> = OsStr::new(trimmed).encode_wide().chain(Some(0)).collect();
        let ret = unsafe {
            ShellExecuteW(
                None,
                w!("open"),
                PCWSTR(wide_url.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        if (ret.0 as isize) <= 32 {
            return Err(format!("调用系统默认浏览器失败（code={}）", ret.0 as isize));
        }
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(trimmed)
            .spawn()
            .map_err(|err| format!("打开外部链接失败：{err}"))?;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map_err(|err| format!("打开外部链接失败：{err}"))?;
        Ok(())
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        let _ = trimmed;
        Err("当前平台暂不支持打开外部链接".to_string())
    }
}
