# Tauri 架构下网易云高解析音源提取与原生解码调研

## 1. 调研目标

核查在纯 `Rust` + `Tauri 2` 桌面架构下，无需额外部署 Node.js 服务即可拉取网易云音乐高解析音源，并在后端精确提取真实采样率与无损脉冲编码调制（Pulse-Code Modulation, PCM）帧的工程可行性。

## 2. 音质档位与流头部权威采样率核查

1. **音源链接接口档位**：网易云音乐 `/song/url/v1` 接口支持通过 `level` 参数请求多档音质，包括 `standard`、`exhigh`、`lossless`（无损 `FLAC`，常见 `44.1 kHz / 16-bit`）、`hires`（高解析无损 `FLAC`，常见 `48 kHz` / `96 kHz` / `192 kHz`，`24-bit`）及 `jymaster`。
2. **流头部实测校验必要性**：接口响应虽携带 `encodeType`、`br` 与 `sr` 字段，但部分曲目存在元数据标注与实际编码流不一致的情况。播放器后端在拉取流首部分块后，须以 `symphonia` 从容器头部（如 `FLAC` 的 `STREAMINFO` 元数据块）解析出的采样率与位深作为唯一权威格式，再向下游发起采样率切换握手。

## 3. 原生 Rust 协议实现生态

社区已有纯 `Rust` 实现的网易云音乐协议加解密（`weapi` / `eapi`）与接口封装库，可直接编译进 `Tauri` 后端二进制，避免打包独立 Node.js 运行时：

- Enhanced NeteaseCloudMusicApi 接口参考文档：`https://neteasecloudmusicapienhanced.js.org/`
- 原生 `Rust` 参考实现：`https://github.com/SPlayer-Dev/ncm-api-rs`、`https://github.com/two-mountains/ncmapi-rs`
