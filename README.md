# BitAria

基于 **Rust + Tauri 2 + React 19 + TypeScript + Tailwind CSS 4** 构建的高解析度桌面音乐播放器（当前首个 Beta 版本仅支持 Windows x64）。

## 核心特性

- **原生后端无损解码与流缓存秒跳**：使用 Rust 后端结合 FFmpeg / Symphonia 绕开 WebView 音频重采样链路，保留原生采样率与位深；内置磁盘异步流缓存，已缓冲曲目支持零延迟秒跳。
- **动态采样率硬件直通**：兼容 `daclock-ipc` 独占音频直通协议（未运行外部直通宿主时自动回退至系统默认输出）。
- **完整的在线与本地音乐体验**：
  - 支持网易云音乐扫码登录、每日推荐、私人漫游（多情绪/场景模式）、私人雷达、心动模式、综合搜索、歌单管理、评论区发表与浏览、音乐云盘播放与上传、一起听；
  - 支持本地无损曲库自动扫描（FLAC / NCM / WAV / ALAC / M4A / MP3 / OGG 等）、自定义下载路径与旧文件迁移、可配置下载命名格式，并在下载时通过 `lofty` 自动写入标题、艺人、专辑与内嵌封面。
- **L1 / L2 / L3 分级插件体系与商店**：
  - **L1 主题配色包**、**L2 沉浸播放页皮肤**（内置黑胶杂志、Material You 莫奈动态取色、画廊流光）、**L3 功能扩展插件**（内置听歌效率助手）；
  - 宿主统一托管独立插件设置页与多插件源订阅管理：
    - 官方插件索引仓：[TnoxouL/bitaria-plugins-registry](https://github.com/TnoxouL/bitaria-plugins-registry)
    - 插件开发模板仓：[TnoxouL/bitaria-plugin-template](https://github.com/TnoxouL/bitaria-plugin-template)
- **桌面级细节打磨**：逐字景深歌词与桌面悬浮歌词、全局自定义快捷键与 Windows SMTC 媒体卡片控制、500ms 平滑明暗过渡、全场景自定义右键菜单。

## 快速体验（Windows Beta）

前往 [Releases](https://github.com/TnoxouL/bitaria/releases) 下载 `BitAria-0.1.0-beta.2-windows-x64-setup.exe` 一键安装器（默认内置 BitAria 主程序、DacLock 后台音频直通引擎与 VB-Cable 虚拟声卡自动检测安装；卸载时支持可选保留 DacLock）。

## 文档与开源致谢

- 开源致敬与鸣谢：[docs/CREDITS.md](./docs/CREDITS.md)
- DacLock 跨平台与内置化规划：[docs/DACLOCK_CROSS_PLATFORM_AND_EMBEDDING_PLAN.md](./docs/DACLOCK_CROSS_PLATFORM_AND_EMBEDDING_PLAN.md)
- 领域词汇表与架构记录：[CONTEXT.md](./CONTEXT.md) · [docs/adr/](./docs/adr/)

## 许可证

本项目基于 [MIT License](./LICENSE) 开源；附带的 FFmpeg 合规声明见 [docs/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt](./docs/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt)。
