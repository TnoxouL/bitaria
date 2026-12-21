# 采用 Tauri 后端完成音频源获取与原生无损解码（已被 ADR-0003 部分修订）

> **状态说明**：本记录中“严禁使用前端 WebView2 音频管线”与“必须由后端从音频流头部提取真实格式并直出无损 PCM”的约束继续有效；关于“网易云接口与媒体解码均以纯 Rust 单进程实现”的早期设想，已由 [ADR-0003](./0003-go-netease-sidecar-and-ffmpeg-lossless-decoding.md) 修订为“Go 网易云业务 Sidecar + `FFmpeg` 统一无损解码 + Rust 实时传输核心”。

`BitAria` 采用 `Tauri 2`（`Rust` 主后端 + `React 19` / `TypeScript` / `Tailwind CSS 4`）构建，严禁使用前端 WebView2 的 `<audio>` 标签或 `Web Audio API` 承担音乐解码与回放。

这样做的原因是：
1. Chromium WebView2 的媒体管线会将所有音频流强制重采样至 Windows 系统默认共享混音器采样率，无法提取原始采样率与按位无损脉冲编码调制（Pulse-Code Modulation, PCM）采样帧；
2. 远端音源接口声明的采样率元数据可能与实际编码文件不一致，唯有在后端直接解析音频流头部结构，才能准确获取曲目真实采样率与位深并驱动下游动态切频。
