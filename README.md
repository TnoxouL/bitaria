# BitAria

基于 `Tauri 2`（`Rust` 后端 + `React 19` / `TypeScript` / `Tailwind CSS 4`）构建的 Windows 高解析桌面音乐播放器。

## 核心特性

- **后端无损解码与音源解耦**：通过基于 `go-musicfox/netease-music` 的独立 Go Sidecar 托管网易云音乐全量业务接口，并在 `Tauri` 后端统一由 `FFmpeg`（禁用隐式重采样）与流式 `.ncm` 解密层完成流头部权威格式探测与原生位深无损解码，彻底绕开前端 WebView 音频重采样链路。
- **原码动态采样率输出**：通过 `daclock-ipc` 协议对接外部音频宿主进程，按曲目实测采样率动态驱动物理数模转换器（Digital-to-Analog Converter, DAC）输出，并在播放器界面实时呈现端到端信号链路状态。

## 文档导航

- 领域词汇表：[CONTEXT.md](./CONTEXT.md)
- 架构决策记录：[docs/adr/](./docs/adr/)
- 后端解码与跨语言网易云生态调研：[docs/research/backend-audio-and-source-ecosystem.md](./docs/research/backend-audio-and-source-ecosystem.md)
- Git 身份门禁说明：[docs/git-identity-guard.md](./docs/git-identity-guard.md)
