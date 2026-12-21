# 后端音频解码与跨语言网易云音源生态调研

## 1. 调研边界与核查时间

- **核查日期**：2026-12-22
- **调研问题**：
  1. 当 `BitAria` 面向网易云音乐全量立体声内容及未来多平台网络音源时，媒体流解析与无损解码应采用纯 Rust 解码组合还是统一 `FFmpeg` 方案；
  2. 跨 Rust / Go / Node.js / Python 生态中，哪些网易云音乐 API 开源库具备全量接口覆盖、活跃风控维护、友好许可证与可控部署体积。

## 2. 网易云音源格式与解码底座对比

### 2.1 网易云 `/song/url/v1` 常见音质档位与实际格式

依据 `NeteaseCloudMusicApiEnhanced/api-enhanced` 与 `SPlayer-Dev/ncm-api-rs`（`src/api/song_url_v1.rs`）源码核查：

- **立体声主路径（本项目中标范围）**：`standard`（128k MP3）、`higher`（较高 MP3/AAC）、`exhigh`（320k MP3/M4A）、`lossless`（无损 FLAC）、`hires`（Hi-Res FLAC，常见 24-bit 48/96/192 kHz）、`jymaster`（超清母带，高规格立体声 FLAC）；另含本地加密容器 `.ncm`（AES-128-ECB 解 RC4 密钥盒后流式异或还原为标准 FLAC/MP3）。
- **AI 空间与环绕音效（已明确划出范围）**：`jyeffect`（高清臻音）、`sky`（沉浸环绕声，附带 `immerseType: "c51"`）、`dolby`（MP4 封装 E-AC-3）。
- **其他网络内容与扩展平台**：播客、电台、有声书与外部平台可能涉及 HTTP 重定向、防盗链请求头、无 `Content-Length` 连续流、HLS（`.m3u8`）、DASH（`.m4s`）、`Opus`、`APE`、`WavPack` 等。

### 2.2 `symphonia 0.6.1` 与 `FFmpeg` 对比

| 维度 | `symphonia 0.6.1` + `stream-download` | `FFmpeg`（统一无损解码） |
| --- | --- | --- |
| 来源与许可 | `pdeljanov/Symphonia`（MPL-2.0，3535 stars，2026-12-05 提交） | FFmpeg 官方（LGPL-2.1+，禁用 GPL 组件时无传染风险） |
| 标准无损格式 | 原生支持 FLAC / WAV / ALAC / AIFF / MP3 / AAC / OGG | 全覆盖，另原生支持 Opus / APE / WavPack / DSD |
| 网络流协议 | 无内置网络与清单协议，需依赖 `stream-download` 且要求 HTTP `Range` | 原生通吃 HTTP(S)、自定义请求头、302 跳转、HLS（`.m3u8`）、DASH、断流重连 |
| 部署体积 | 静态编入主程序，体积最小 | 完整静态版 ~50–80 MB；仅启用音频组件与 HTTP/HLS 裁剪版可压至 ~3–8 MB |
| 选型决策 | 不作为主引擎 | **已选定为主解码引擎**（严禁隐式重采样，以流头部探测为权威采样率，前置 Rust 流式 `.ncm` 解密） |

## 3. 跨语言网易云全量 API 开源项目一手核查

以下数据直接核查自 GitHub REST API 与仓库源码树（2026-12-22）：

| 仓库 | 语言 | Stars / 最近推送 | 代码规模与关键特性 | 许可证 | 评估结论 |
| --- | --- | --- | --- | --- | --- |
| `go-musicfox/netease-music` | Go (`1.22`) | 47 stars（主工程 `go-musicfox` 2708 stars，2026-12-20 活跃）；库本身 `2026-11-27` 推送 | 453 个 `.go` 源文件；覆盖登录/验证码/令牌刷新/风控修复/全档位音质/播客/云盘及最新 `xeapi`/`neapi` 传输；内置 `UnblockNeteaseMusic` 可选支持 | MIT | **最终选定**：风控最新、零 CGO、本机 `go 1.22.2` 可直接交叉编译约 10–15 MB 零依赖 Windows Sidecar |
| `SPlayer-Dev/ncm-api-rs` | Rust | 75 stars，`2026-04-07`（`v0.1.0`） | 399 个 `.rs` 文件，1:1 移植自 `api-enhanced`（371+ 接口、`#![deny(unsafe_code)]`、可选 Axum 服务） | WTFPL | 代码整洁，但停更约 8 个月，缺 2026 年底新风控补丁 |
| `NeteaseCloudMusicApiEnhanced/api-enhanced` | JavaScript | 2404 stars，主仓已归档（`archived: true`，最后推送 `2026-12-11`） | 全网最全参考母本（370+ 接口） | MIT（npm） | 用 `bun build --compile` 打包单文件约 50–80 MB，体量偏重且主仓归档 |
| `chaunsin/netease-cloud-music` | Go (`1.26`) | 436 stars，`2026-12-13` 推送 | 偏签到/合伙人/下载等自动化工具，客户端全量曲库与发现接口覆盖不及 `go-musicfox/netease-music` | MIT | 仅作参考，不作主底座 |
| `SPlayer-Dev/SPlayer-Next` | Electron + Rust | 活跃 | Electron + Vue + NAPI-RS FFmpeg 整机方案 | **AGPL-3.0** | 强传染许可证且强绑定 Electron，禁止直接复用源码 |

## 4. 尚待后续调研单解决的未决事实

1. `FFmpeg` Windows 音频专精裁剪构建的具体编译配置、LGPL 许可边界与精确 Seek/流头探测延迟；
2. `go-musicfox/netease-music` 各核心业务调用签名、风控 Cookie 持久化机制与高解析直链过期刷新规律。
