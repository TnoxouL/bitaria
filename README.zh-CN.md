<div align="center">

<img src="apps/desktop/public/bitaria-logo.svg" width="120" height="120" alt="BitAria Logo" />

# BitAria

**面向高解析度音频与可扩展视觉体验的原生桌面音乐工作站**

基于 **Rust + Tauri 2 + React 19 + TypeScript + Tailwind CSS 4** 构建  
绕开 WebView 音频重采样链路 · 支持硬件采样率直通 · 分级插件与主题生态

[English](./README.md) | **简体中文**

[![Release](https://img.shields.io/github/v/release/TnoxouL/bitaria?include_prereleases&style=flat-square&color=2563eb)](https://github.com/TnoxouL/bitaria/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981?style=flat-square)](./LICENSE)
[![Rust](https://img.shields.io/badge/Rust-2024%20Edition-ea580c?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Tauri 2](https://img.shields.io/badge/Tauri-2.x-0ea5e9?style=flat-square&logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![React 19](https://img.shields.io/badge/React-19-06b6d4?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20x64%20%7C%20Linux%20%7C%20macOS-64748b?style=flat-square)](#多平台支持矩阵与路线图)

[界面预览](#-界面预览) · [快速安装](#-快速安装) · [核心特性](#-核心特性) · [系统架构](#-系统架构) · [插件生态](#-分级插件生态) · [路线图与 i18n](#多平台支持矩阵与路线图) · [从源码构建](#-从源码构建)

</div>

---

## 🖼️ 界面预览

<table>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/home-workbench.png" alt="BitAria 主界面工作台" />
      <p align="center"><b>主界面工作台</b> — 推荐卡片、全列表实时检索与右侧双语逐字歌词</p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/immersive-nowplaying.png" alt="BitAria 黑胶杂志沉浸播放页" />
      <p align="center"><b>黑胶杂志沉浸舞台</b> — 实体唱片封套、景深逐字歌词与 96 段听觉频谱</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/dsp-equalizer.png" alt="BitAria 64-bit DSP 参量均衡器" />
      <p align="center"><b>64-bit DSP 音频控制台</b> — 10 段参量均衡器、BS2B 声场交叉馈送、ReplayGain 2.0 与 TPDF 抖动</p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/plugin-store.png" alt="BitAria 分级插件与商店" />
      <p align="center"><b>分级插件与商店</b> — L1 界面美化、L2 功能增强与 L3 多音源提供方统一管理</p>
    </td>
  </tr>
</table>

---

## ✨ 核心特性

### 🎧 原生高解析度音频引擎
- **零 WebView 重采样链路**：解码与音频输出全部下沉至 Rust 原生后端（Symphonia / FFmpeg），保留音源真实采样率（44.1 kHz – 192 kHz）与真实位深（16 / 24 / 32-bit）。
- **分平台原生直通与双模无缝回退**：
  - **Windows**：通过无锁共享内存 IPC 对接 **DacLock** 用户态 WASAPI 独占音频宿主，自动跟随曲目切换硬件采样率并通过 VB-CABLE 保持系统声音共存；未启用时零中断回退至系统共享输出。
  - **Linux**：原生支持 PipeWire 动态采样率协商（`default.clock.allowed-rates`）与 ALSA `hw` 独占直通。
  - **macOS**：原生支持 CoreAudio HAL Hog Mode 独占输出与共享回退。
- **异步磁盘流缓存与零延迟秒跳**：在线无损与高解析度流边播边缓存，已缓冲区间支持瞬时进度跳转与预加载进度可视化。
- **严谨音质透明标识**：动态探测曲目真实可用音质档位与位深，区分原生母带/无损与 AI 增强流，支持默认隐藏 AI 增强档位。

### 🎵 完整在线曲库与本地无损管理
- **全功能在线体验**：扫码登录、每日推荐、私人漫游（默认 / 熟悉 / 探索 / 情绪场景与无限衍生）、私人雷达、心动模式、综合搜索与热搜联想、歌单管理、评论区浏览与发表、音乐云盘播放与上传、一起听。
- **本地无损曲库与智能下载**：
  - 自动扫描本地 `FLAC / NCM / WAV / ALAC / M4A / MP3 / OGG / APE / DSF` 曲库，默认纳入下载目录；
  - 支持自定义下载路径（变更时支持旧文件一键迁移）、自定义文件命名格式，并在下载完成时通过 `lofty` 自动写入标题、艺人、专辑与高清内嵌封面。

### 🧩 分级插件与主题生态
- **L1 界面美化插件**：在默认黑胶杂志骨架之上按需启用视觉与播放页扩展（如官方旗舰插件 **Material You 莫奈全面美化**），支持独立开关、实时外观定制与卸载。
- **L2 功能增强插件**：无侵入扩展播放行为与快捷能力（如官方 **听歌效率助手**），由宿主统一托管独立插件设置页。
- **L3 多音源提供方插件**：将流媒体曲库与账号完全解耦为独立音源插件（官方提供 **网易云音乐** 与 **QQ 音乐**），支持主音源切换、官方会员标识与多源聚合检索。

### 🖥️ 桌面级交互打磨
- 逐字景深滚动歌词（支持直接划词复制、单键四态 `译/音` 切换、多维歌词个性化设置）与透明置顶图标化桌面悬浮歌词；
- 全局自定义快捷键录制与清除、Windows SMTC / Linux MPRIS2 / macOS NowPlaying 媒体集成、全场景自定义右键菜单与堆叠式底部轻提示。

---

## 🏗️ 系统架构

```mermaid
flowchart LR
  subgraph UI["桌面前端（Tauri 2 WebView · React 19 + Tailwind CSS 4）"]
    Views["首页 / 发现 / 歌单 / 下载 / 综合搜索 / 沉浸播放页"]
    Plugins["插件运行时（L1 主题 · L2 播放页皮肤 · L3 功能插件）"]
    Views <--> Plugins
  end

  subgraph Core["Rust 核心工作区（crates/）"]
    BitAriaCore["bitaria-core（曲库 · 队列 · 下载 · 设置 · 状态机）"]
    Session["bitaria-session（播放会话 · 异步磁盘流缓存）"]
    Decoder["bitaria-decoder & bitaria-ncm（无损解码 · NCM 解密）"]
    Provider["bitaria-provider（JSON-RPC 宿主 · 系统凭据库）"]
    Output["bitaria-output（双模输出 · 跨平台共享内存 IPC 与原生后端）"]
  end

  subgraph External["外部进程与系统层"]
    Sidecar["bitaria-ncm-bridge（Go Sidecar 曲库与登录桥接）"]
    Exclusive["独占音频直通（Windows DacLock / Linux PipeWire·ALSA / macOS CoreAudio）"]
    Shared["系统共享输出回退"]
  end

  UI <-->|"Tauri Commands & Events"| BitAriaCore
  BitAriaCore --> Session
  Session --> Decoder
  BitAriaCore <--> Provider
  Provider <-->|"Stdio JSON-RPC"| Sidecar
  Session --> Output
  Output -->|"独占直通（优先）"| Exclusive
  Output -->|"共享回退（自动）"| Shared
```

---

## 📦 快速安装

### Windows x64（一键离线安装器）
1. 前往 [GitHub Releases](https://github.com/TnoxouL/bitaria/releases) 下载最新版本的 `BitAria-*-windows-x64-setup.exe`。
2. 双击运行安装向导，默认一键包含：
   - **BitAria 播放器主程序**与曲库桥接服务；
   - **DacLock 后台音频直通宿主**（支持无托盘后台静默常驻，卸载时可选保留）；
   - **VB-Cable 虚拟声卡驱动离线包**（注册表瞬时检测，已安装自动跳过，未安装静默离线部署）。

---

## 🌐 多平台支持矩阵与路线图

BitAria 按 [多平台演进路线图（#22）](https://github.com/TnoxouL/bitaria/issues/22) 与 [多平台架构规格书（#25）](https://github.com/TnoxouL/bitaria/issues/25) 推进全平台原生支持：

| 平台 | 桌面安装包 | 独占音频直通 | 系统媒体控制 | 系统凭据存储 | 里程碑 / 当前状态 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Windows x64** | NSIS `.exe` 一键安装器 / 便携 `.zip` | WASAPI Exclusive（via DacLock IPC） | Windows SMTC + 全局媒体键 | Windows DPAPI | ✅ 已发布 |
| **Linux x64** | `.deb` / `.rpm` / `.pkg.tar.zst` / `AppImage` | 原生 PipeWire 动态切频 + ALSA `hw` | D-Bus MPRIS2 | Secret Service（无头自动降级） | ✅ 已发布 |
| **macOS** | 源码自行构建（`scripts/build-macos.sh`） | 原生 CoreAudio HAL Hog Mode | NowPlaying + 远程媒体中心 | macOS Keychain | ⚠️ 暂不提供预编译包（无 Mac 设备且 CI 分配不到 macOS Runner） |

### 后续规划（Roadmap）
- **前端界面多语言国际化（i18n — 中英双语）**：依托 React + TypeScript WebView 架构，后续提供完整的简体中文 / English 界面切换。
- **更广泛的音频硬件适配**：持续完善各类 USB DAC、多声道设备与空间音频环境的兼容性。

> [!NOTE]
> **关于暂不提供 macOS 预编译安装包的说明**
>
> 由于开发者手头没有 macOS 设备可供实机测试，且 GitHub Actions 免费托管的 macOS 构建机长期排队无法分配成功，因此当前 GitHub Releases 仅自动构建并发布 **Windows** 与 **Linux** 安装包。仓库中仍保留 macOS 音频后端与本地打包脚本（`scripts/build-macos.sh`），有 Mac 设备的用户可自行从源码构建，也欢迎提交实机测试反馈或 PR。

> [!IMPORTANT]
> **手头测试设备有限，诚挚欢迎社区测试与 PR！**
>
> 我们个人持有的测试设备非常有限，仅覆盖了常规桌面双声道 USB DAC 与基础 Windows/Linux 环境。像 **杜比全景声（Dolby Atmos）/ 空间音效、多声道 HDMI / AVR 功放、macOS 外接解码器以及各类发烧级 USB/I2S DAC** 等场景，我们想测但有心无力。非常欢迎拥有相关硬件的朋友提交测试反馈或直接发 PR 一起完善！

---

## 🧩 分级插件生态

- **官方插件源码仓库**：[TnoxouL/bitaria-official-plugins](https://github.com/TnoxouL/bitaria-official-plugins)
- **官方插件索引仓库**：[TnoxouL/bitaria-plugins-registry](https://github.com/TnoxouL/bitaria-plugins-registry)
- **官方插件开发模板**：[TnoxouL/bitaria-plugin-template](https://github.com/TnoxouL/bitaria-plugin-template)

---

## 🛠️ 从源码构建

```bash
# 运行 Rust 核心工作区全部单元测试与集成测试
cargo test --workspace

# 运行 Go Sidecar 测试
(cd sidecars/bitaria-ncm-bridge && go test ./...)

# 安装前端依赖并构建桌面前端
(cd apps/desktop && pnpm install && pnpm build)

# 在 Linux 上交叉构建 Windows 便携版与一键安装器
./scripts/build-windows.sh
./scripts/build-windows-installer.sh 0.6.2
```

---

## 📚 相关文档与开源致谢

- **跨平台路线图与架构设计**：[docs/CROSS_PLATFORM_ROADMAP.md](./docs/CROSS_PLATFORM_ROADMAP.md)
- **Linux / macOS 音频调研**：[linux-audio-passthrough.md](./docs/research/linux-audio-passthrough.md) · [macos-coreaudio-and-windowing.md](./docs/research/macos-coreaudio-and-windowing.md)
- **领域词汇表与架构决策记录**：[CONTEXT.md](./CONTEXT.md) · [docs/adr/](./docs/adr/)
- **开源致敬与鸣谢**：[docs/CREDITS.md](./docs/CREDITS.md)

---

## 📄 许可证

本项目基于 [MIT License](./LICENSE) 开源；附带的 FFmpeg 合规声明见 [docs/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt](./docs/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt)。
