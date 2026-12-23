# BitAria & DacLock 多平台架构与分阶段规划

当前 BitAria（`v0.1.0-beta.2`）已完成 Windows x64 完整闭环。经过全仓库代码边界审计，核心解码（`bitaria-decoder`）、流缓存（`bitaria-session`）、音频标签（`lofty`）、本地曲库、Go Sidecar 与前端 UI **已 100% 跨平台**，仅有 **5 个 OS 适配边界模块** 需要按平台实现。

---

## 1. 平台适配矩阵（Windows / macOS / Linux）

| 适配模块 | Windows (已落地) | macOS (Apple Silicon / Intel) | Linux (X11 / Wayland) |
| :--- | :--- | :--- | :--- |
| **1. 音频输出与动态直通** (`bitaria-output` / `daclock`) | WASAPI Exclusive + 共享回落；VB-Cable 虚拟声卡随安装器离线打包 | CoreAudio HAL (`Hog Mode` 独占 + `NominalSampleRate` 自动锁频) + 默认共享回落；可选 BlackHole 虚拟声卡 | PipeWire 原生动态 `allowed-rates` 无重采样直通（无需抢占桌面音频，无需虚拟声卡）+ 可选 ALSA `hw:X,Y` 独占 |
| **2. 进程间通信** (`daclock-ipc`) | Windows Named Pipe + Shared Memory Ring | Unix Domain Socket (`/tmp/daclock.sock`) + POSIX `shm_open` Ring | Unix Domain Socket (`$XDG_RUNTIME_DIR/daclock.sock`) + `memfd_create` / POSIX `shm` |
| **3. 系统媒体卡片与全局快捷键** (`smtc.rs` / `media_keys.rs`) | WinRT SMTC + Win32 `RegisterHotKey` | `MPNowPlayingInfoCenter` + `MPRemoteCommandCenter` + `NSEvent` 媒体键 | D-Bus `org.mpris.MediaPlayer2` (MPRIS2，支持 GNOME / KDE / Waybar 媒体卡片与原生媒体键) |
| **4. 凭据加密存储** (`bitaria-provider/vault.rs`) | Windows DPAPI (`CryptProtectData`) | macOS Keychain (`security-framework`) | Linux Secret Service (`libsecret` / `keyring`) + 文件权限回退 (`0600`) |
| **5. 窗口与文件选择器** (`src-tauri`) | `rfd` 原生对话 + Win32 鼠标穿透桌面歌词 | `rfd` Cocoa 对话 + `NSWindow.ignoresMouseEvents` + macOS 红绿灯标题栏适配 | `rfd` XDG Portal + GTK/Wayland `ignore_cursor_events` + 无边框拖拽适配 |
| **6. 发行安装包** | NSIS 一键安装器（含 BitAria + DacLock + 离线 VB-Cable） | 通用 `.dmg` / `.pkg`（含 BitAria + DacLock 后台守护） | AppImage + `.deb` + Flatpak（内置 PipeWire 直通，零外部依赖） |

---

## 2. 分阶段落地路线图

### Phase 1：平台抽象层解耦（公共前置，预计 1 轮）
- **抽离 `daclock-engine` 公共 crate**：从 `daclock` 剥离 WASAPI 细节，定义跨平台 `ExclusiveDacBackend` Trait；将 `daclock-ipc` 的传输层拆为 `windows_pipe` 与 `unix_shm` 双实现。
- **扩展 `bitaria-output` 跨平台后端**：将当前 `windows_wasapi.rs` 平级补充 `linux_pipewire.rs`（基于 `cpal` / `libpipewire` / ALSA）与 `macos_coreaudio.rs`（基于 CoreAudio HAL）。
- **将 `rfd` 从 `[target.'cfg(windows)'.dependencies]` 提升为全平台通用依赖**，消除 macOS / Linux 下文件与目录选择器的平台条件分支。

### Phase 2：Linux 原生支持（最先落地，本机 WSL/Linux 可直接验证）
- **音频直通**：实现 PipeWire 原生输出（自动传递曲目采样率，支持 PipeWire `default.clock.allowed-rates` 零重采样）与 ALSA `hw` 发烧独占模式。
- **桌面集成**：实现 MPRIS2 D-Bus 服务（`souvlaki` 或 `mpris-server`），让 GNOME / KDE / Hyprland 锁屏与状态栏完整显示封面、歌名、进度与切歌控制。
- **凭据与打包**：接入 Linux Secret Service 加密存储，新增 `scripts/build-linux.sh` 产出 `.deb` 与 `AppImage`。

### Phase 3：macOS 原生支持（Universal / Apple Silicon 优先）
- **音频直通**：实现 CoreAudio HAL 独占（`kAudioDevicePropertyHogMode`）与硬件时钟自动切换（`kAudioDevicePropertyNominalSampleRate`），普通模式下自动回落默认音频设备。
- **桌面集成**：接入 `MPNowPlayingInfoCenter`（支持 macOS 控制中心与 AirPods/键盘媒体键）；适配无边框窗口的左侧原生红绿灯交通灯按钮（避让顶栏 Logo 与返回按钮）。
- **打包**：配置 GitHub Actions `macos-latest` 自动构建签名 `.dmg` 安装镜像（仅由稳定版/Beta `vX.Y.Z` tag 触发，不消耗日常 push CI）。

### Phase 4：全平台统一内置 DacLock 后台引擎与多平台 CI 发布矩阵
- **纯后台无托盘 DacLock 协同**：BitAria 启动时自动拉起内置的 `daclock` 后台引擎，退出或卸载时按用户选择保留/停止。
- **多平台 Release 矩阵**：`v0.2.0` 起一个 Tag 自动产出：
  - `BitAria-<ver>-windows-x64-setup.exe`（NSIS 一键安装器，含离线 VB-Cable + DacLock）
  - `BitAria-<ver>-macos-arm64.dmg` / `x64.dmg`
  - `BitAria-<ver>-linux-x86_64.AppImage` & `.deb`
