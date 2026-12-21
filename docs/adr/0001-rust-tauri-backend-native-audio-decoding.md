# 采用 Tauri Rust 后端完成网易云音源请求与原生无损解码

`BitAria` 采用 `Tauri 2`（`Rust` 后端 + `React 19` / `TypeScript` / `Tailwind CSS 4`）构建；网易云音乐音源接口加密请求、高解析字节流拉取及无损解码统一在 `Rust` 后端（基于 `symphonia` 等原生解码库）内执行，严禁使用前端 WebView2 的 `<audio>` 标签或 `Web Audio API` 承担音乐解码与回放。

这样做的原因是：
1. Chromium WebView2 的媒体管线会将所有音频流强制重采样至 Windows 系统默认共享混音器采样率，无法提取原始采样率与按位无损脉冲编码调制（Pulse-Code Modulation, PCM）采样帧；
2. 远端音源接口声明的采样率元数据可能与实际编码文件不一致，唯有在 `Rust` 后端直接解析 `FLAC` / `MP3` 流头部结构，才能准确获取曲目真实采样率与位深并驱动下游动态切频。
