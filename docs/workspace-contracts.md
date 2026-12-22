# 多模块并行工作区与跨模块共享契约说明

本文档说明 `BitAria` 为支持多 Agent 零冲突并行开发而划分的独立模块所有权边界与共享领域契约。

## 1. 模块所有权边界（物理不相交写入集）

| 模块路径 | 唯一职责 | 依赖关系 |
| --- | --- | --- |
| `crates/bitaria-protocol` | 跨模块共享数据类型、流头部权威格式、链路状态快照、曲库/歌词/音源流模型、JSON-RPC 2.0 换行帧编解码与错误码 | 仅依赖 `serde`、`serde_json`、`thiserror` |
| `crates/bitaria-decoder` | 单进程 `FFmpeg` 子进程 WAV 管道原码探测与按位无损 `i32` 立体声 PCM 提取器 | 依赖 `bitaria-protocol` |
| `crates/bitaria-output` | 外部原码音频宿主 IPC 客户端（命名管道控制 + 64 字节对齐 Seqlock 无锁共享内存环写入）与离线 Windows 标准共享音频回退输出器 | 依赖 `bitaria-protocol`、Windows `windows` crate |
| `crates/bitaria-ncm` | `.ncm` 容器头解析（AES-128-ECB + RC4 密钥盒）、$O(1)$ 随机偏移异或流式读取与单次随机令牌 `127.0.0.1:0` HTTP `Range` 回环服务 | 依赖 `bitaria-protocol`、密码学基础库 |
| `crates/bitaria-provider` | Windows 原生 DPAPI 当前用户绑定凭据保险箱，以及父子进程 `stdin`/`stdout` JSON-RPC 2.0 并发多路复用客户端与自动恢复 | 依赖 `bitaria-protocol`、Windows `windows` crate |
| `crates/bitaria-session` | 解码传输会话状态机：起播、暂停保频、输入前 `-ss` 采样级拖动跳转（递增 `generation` 清空缓冲）、200 ms 进度事件与曲末 15 秒内存预拉切歌 | 依赖 `bitaria-protocol`、`bitaria-decoder`、`bitaria-output`、`bitaria-ncm` |
| `crates/bitaria-core` | 顶层协调门面：混合播放队列、在线点播、直链 `403`/过期按已播毫秒位置无感刷新续播、音质与可选灰歌替换开关 | 汇聚全部核心子模块 |
| `sidecars/bitaria-ncm-bridge` | 基于 `go-musicfox/netease-music` 的独立零 CGO Go 音源 Sidecar，内部拆分为 `contract`、`rpc`、`gateway`、`auth`、`stream`、`catalog` 六个正交子包 | 纯 Go 1.22，通过 `stdin`/`stdout` JSON-RPC 2.0 与主进程交互 |

## 2. 跨语言 JSON-RPC 2.0 契约方法表

- `provider.handshake`：返回 `ProviderHandshake`（含 `provider_id: "netease"`、`protocol_version: 1` 与能力列表）。
- `auth.import_cookies` / `auth.export_cookies`：导入或导出持久化会话 Cookie 字符串快照。
- `auth.qr_create`：返回 `QrLoginTicket { unikey, qr_url }`（附带防风控 `chainId`，无 `log.Fatalf` 崩溃路径）。
- `auth.qr_poll`：传入 `unikey`，返回 `QrPollState`（`expired` / `waiting_scan` / `waiting_confirm` / `authorized`）。
- `auth.status` / `auth.refresh` / `auth.logout`：查询当前登录用户 `AuthSessionStatus`、续期令牌或清空内存 Jar。
- `track.resolve_stream`：传入 `{ id, level, allow_unblock }`，校验拒绝 `sky`/`jyeffect` 等空间环绕音效档位，返回 `ResolvedAudioStream`（携带 `expires_at_unix_ms` 及 `origin_tag`：`official_original`、`free_trial_preview` 或 `unblocked_third_party_replacement`）。
- `catalog.search` / `catalog.user_playlists` / `catalog.playlist_detail` / `catalog.daily_recommend` / `catalog.personal_fm` / `catalog.cloud_tracks` / `catalog.podcast_episodes` / `lyric.get`：返回共享契约定义的规整强类型曲目、歌单与合并逐字歌词结构。
