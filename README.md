<div align="center">

<img src="apps/desktop/public/bitaria-logo.svg" width="120" height="120" alt="BitAria Logo" />

# BitAria

**面向高解析度音频与可扩展视觉体验的原生桌面音乐工作站**

基于 **Rust + Tauri 2 + React 19 + TypeScript + Tailwind CSS 4** 构建  
绕开 WebView 音频重采样链路 · 支持硬件采样率直通 · 分级插件与主题生态

[![Release](https://img.shields.io/github/v/release/TnoxouL/bitaria?include_prereleases&style=flat-square&color=2563eb)](https://github.com/TnoxouL/bitaria/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981?style=flat-square)](./LICENSE)
[![Rust](https://img.shields.io/badge/Rust-2024%20Edition-ea580c?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Tauri 2](https://img.shields.io/badge/Tauri-2.x-0ea5e9?style=flat-square&logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![React 19](https://img.shields.io/badge/React-19-06b6d4?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20x64%20%7C%20Linux%20%7C%20macOS-64748b?style=flat-square)](#多平台支持矩阵)

[快速安装](#-快速安装) · [核心特性](#-核心特性) · [系统架构](#-系统架构) · [插件生态](#-分级插件生态) · [多平台路线图](#多平台支持矩阵) · [本地构建](#-从源码构建)

</div>

---

## ✨ 核心特性

### 🎧 原生高解析度音频引擎
- **零 WebView 重采样链路**：解码与音频输出全部下沉至 Rust 原生后端（Symphonia / FFmpeg），保留音源真实采样率（44.1 kHz – 192 kHz）与真实位深（16 / 24 / 32-bit）。
- **双模无缝输出与硬件锁频直通**：兼容 `daclock-ipc` 独占音频直通协议（共享内存环形缓冲 + 控制通道），在检测到后台直通引擎时自动按音源采样率切换硬件时钟；未启用或冲突时零中断回退至系统共享输出。
- **异步磁盘流缓存与零延迟秒跳**：在线无损与高解析度流边播边缓存，已缓冲区间支持瞬时进度跳转与预加载进度可视化。
- **严谨音质透明标识**：动态探测曲目真实可用音质档位与位深，区分原生母带/无损与 AI 增强流，支持默认隐藏 AI 增强档位。

### 🎵 完整在线曲库与本地无损管理
- **全功能在线体验**：网易云音乐扫码登录、每日推荐、私人漫游（默认 / 熟悉 / 探索 / 场景情绪模式与无限衍生）、私人雷达、心动模式、综合搜索与热搜联想、歌单管理、评论区浏览与发表、音乐云盘播放与上传、一起听。
- **本地无损曲库与智能下载**：
  - 自动扫描本地 `FLAC / NCM / WAV / ALAC / M4A / MP3 / OGG / APE / DSF` 曲库，默认纳入下载目录；
  - 支持自定义下载路径（变更时支持旧文件一键迁移）、自定义文件命名格式，并在下载完成时通过 `lofty` 自动写入标题、艺人、专辑与高清内嵌封面。

### 🧩 分级插件与主题生态
- **L1 主题配色包**：轻量声明式色彩令牌覆盖，适配明暗双主题 500ms 平滑过渡。
- **L2 沉浸播放页皮肤**：内置黑胶杂志、Material You 莫奈动态取色（多布局与背景质感定制）、画廊流光。
- **L3 功能扩展插件**：支持无侵入扩展播放行为与快捷能力，内置听歌效率助手，由宿主统一托管独立插件设置页与多插件源订阅管理。

### 🖥️ 桌面级交互打磨
- 逐字景深滚动歌词（支持直接划词复制、译文/音译即时居中对齐）与独立置顶桌面悬浮歌词；
- 全局自定义快捷键录制与清除、Windows 系统媒体传输控制（SMTC）与托盘快捷控制；
- 覆盖歌单、曲目、歌词、下载页的全场景自定义右键菜单与堆叠式底部轻提示。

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
    Output["bitaria-output（双模输出 · 跨平台共享内存 IPC）"]
  end

  subgraph External["外部进程与系统层"]
    Sidecar["bitaria-ncm-bridge（Go Sidecar 曲库与登录桥接）"]
    Exclusive["独占音频直通宿主（Windows DacLock / Linux PipeWire·ALSA / macOS CoreAudio）"]
    Shared["系统共享输出回退（WASAPI / PipeWire / CoreAudio）"]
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

### 仓库模块总览

| 目录 / Crate | 职责说明 |
| :--- | :--- |
| `apps/desktop` | Tauri 2 桌面宿主与 React 19 + TypeScript + Tailwind CSS 4 前端界面 |
| `crates/bitaria-core` | 核心业务编排：播放控制、歌单/本地曲库扫描、下载与标签写入、配置持久化 |
| `crates/bitaria-session` | 播放会话状态机、异步 HTTP/本地流缓存与无缝预加载 |
| `crates/bitaria-decoder` | 基于 Symphonia / FFmpeg 的高解析度无损音频探测与解码 |
| `crates/bitaria-ncm` | NCM 加密音频流式解密与元数据提取 |
| `crates/bitaria-output` | 跨平台音频输出抽象、共享内存环形缓冲（Windows 命名管道 / POSIX shm + UDS）与双模自动回退 |
| `crates/bitaria-provider` | Sidecar 进程托管与跨平台凭据加密存储（DPAPI / Secret Service / Keychain） |
| `crates/bitaria-protocol` | 跨模块强类型协议、音频格式契约与信号路径快照定义 |
| `sidecars/bitaria-ncm-bridge` | Go 编写的在线音乐目录、登录与云盘桥接服务 |
| `installer/windows` | NSIS 一键式 Windows 离线安装器脚本（内置 DacLock 与 VB-Cable 离线部署） |

---

## 📦 快速安装

### Windows x64（一键离线安装器）

1. 前往 [GitHub Releases](https://github.com/TnoxouL/bitaria/releases) 下载最新版本的 `BitAria-*-windows-x64-setup.exe`。
2. 双击运行安装向导，默认一键包含：
   - **BitAria 播放器主程序**与曲库桥接服务；
   - **DacLock 后台音频直通引擎**（纯后台无托盘，卸载时支持可选保留）；
   - **VB-Cable 虚拟声卡驱动离线包**（通过注册表瞬时检测，已安装时自动跳过，未安装时静默离线部署）。

---

## 🌐 多平台支持矩阵

BitAria 正在按 [多平台演进路线图（#22）](https://github.com/TnoxouL/bitaria/issues/22) 与 [多平台架构规格书（#25）](https://github.com/TnoxouL/bitaria/issues/25) 推进全平台原生支持：

| 平台 | 桌面安装包 | 独占音频直通 | 系统媒体控制 | 系统凭据存储 | 当前状态 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Windows x64** | NSIS `.exe` 一键安装器 | WASAPI Exclusive（via DacLock IPC） | Windows SMTC + 全局媒体键 | Windows DPAPI | ✅ 已发布 Beta |
| **Linux x64** | `.deb` / `AppImage` | PipeWire 动态采样率协商 + ALSA `hw` 独占 | D-Bus MPRIS2 | Secret Service（无头自动降级） | 🚧 公共层已完成，进入平台实现（[#28](https://github.com/TnoxouL/bitaria/issues/28) · [#29](https://github.com/TnoxouL/bitaria/issues/29)） |
| **macOS** | `.dmg`（Apple Silicon / Intel） | CoreAudio HAL Hog Mode 独占锁频 | NowPlaying + 远程媒体中心 | macOS Keychain | 📋 公共层已完成，规划就绪（[#30](https://github.com/TnoxouL/bitaria/issues/30) · [#31](https://github.com/TnoxouL/bitaria/issues/31)） |

---

## 🧩 分级插件生态

BitAria 内置插件商店并支持自定义第三方插件源：

- **官方插件索引仓库**：[TnoxouL/bitaria-plugins-registry](https://github.com/TnoxouL/bitaria-plugins-registry)
- **官方插件开发模板**：[TnoxouL/bitaria-plugin-template](https://github.com/TnoxouL/bitaria-plugin-template)

| 插件分级 | 能力范围 | 内置示例 |
| :--- | :--- | :--- |
| **L1 主题包** | 自定义全局色彩、圆角与明暗视觉变量 | 莫奈晨雾、暗夜黑胶等 |
| **L2 播放页皮肤** | 接管沉浸式播放页布局、动效与质感渲染 | Material You 莫奈、黑胶杂志、画廊流光 |
| **L3 功能插件** | 注册快捷键、播放事件钩子与统一宿主设置项 | 听歌效率助手 |

---

## 🛠️ 从源码构建

### 环境要求
- Rust 工具链（`edition = 2024`）
- Node.js 20+ 与 `pnpm`
- Go 1.22+（构建 `bitaria-ncm-bridge`）
- （可选）NSIS `makensis`（打包 Windows 安装器）

### 常用开发与验证命令

```bash
# 运行 Rust 核心工作区全部单元测试与集成测试
cargo test --workspace

# 运行 Go Sidecar 测试
(cd sidecars/bitaria-ncm-bridge && go test ./...)

# 安装前端依赖并启动桌面开发模式
(cd apps/desktop && pnpm install && pnpm build)

# 在 Linux 上交叉构建 Windows 便携版与一键安装器
./scripts/build-windows.sh
./scripts/build-windows-installer.sh 0.1.0-beta.3
```

---

## 📚 相关文档与开源致谢

- **跨平台路线图与架构设计**：[docs/CROSS_PLATFORM_ROADMAP.md](./docs/CROSS_PLATFORM_ROADMAP.md)
- **Linux 音频直通选型调研**：[docs/research/linux-audio-passthrough.md](./docs/research/linux-audio-passthrough.md)
- **DacLock 跨平台与内置化规划**：[docs/DACLOCK_CROSS_PLATFORM_AND_EMBEDDING_PLAN.md](./docs/DACLOCK_CROSS_PLATFORM_AND_EMBEDDING_PLAN.md)
- **领域词汇表与架构决策记录**：[CONTEXT.md](./CONTEXT.md) · [docs/adr/](./docs/adr/)
- **开源致敬与鸣谢**：[docs/CREDITS.md](./docs/CREDITS.md)

---

## 📄 许可证

本项目基于 [MIT License](./LICENSE) 开源；附带的 FFmpeg 合规声明见 [docs/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt](./docs/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt)。
