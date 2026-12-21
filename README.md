# BitAria

基于 `Tauri 2`（`Rust` 后端 + `React 19` / `TypeScript` / `Tailwind CSS 4`）构建的 Windows 高解析桌面音乐播放器。

## 核心特性

- **后端原生无损解码**：在 `Rust` 侧直接完成网易云音乐高解析音源拉取与本地无损音频文件解码，从容器流头部解析真实采样率与位深，彻底绕开前端 WebView 音频重采样链路。
- **原码动态采样率输出**：通过 `daclock-ipc` 协议对接外部音频宿主进程，按曲目实测采样率动态驱动物理数模转换器（Digital-to-Analog Converter, DAC）输出，并在播放器界面实时呈现端到端信号链路状态。

## 文档导航

- 领域词汇表：[CONTEXT.md](./CONTEXT.md)
- 架构决策记录：[docs/adr/](./docs/adr/)
- 音源接口与后端解码调研：[docs/research/netease-hires-decoding-in-tauri.md](./docs/research/netease-hires-decoding-in-tauri.md)
- Git 身份门禁说明：[docs/git-identity-guard.md](./docs/git-identity-guard.md)
