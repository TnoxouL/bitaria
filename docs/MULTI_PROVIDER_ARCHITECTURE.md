# BitAria 多音乐平台（多音源）统一接入架构方案

## 1. 背景与目标

BitAria 的核心定位是**跨平台高解析度原码直通播放器**。目前底座已通过 `bitaria-protocol` 与 `bitaria-provider`（标准输入输出 JSON-RPC 2.0 侧车进程 + 系统级凭据保险库）实现了音源与播放器内核的解耦，但 `BitAriaCore` 仍只挂载单一 `netease` 音源实例。

本方案明确多音乐平台（网易云音乐、QQ 音乐、咪咕、酷狗/酷我、自建 Subsonic/Navidrome/Jellyfin、海外 Qobuz/Tidal 等）的统一接入方式，遵循三个原则：

1. **本体极简与合规边界清晰**：BitAria 本体只维护标准协议、路由、解码与独占直通引擎，不把高风控或易变协议的第三方平台硬编码进核心仓库。
2. **跨平台混排与统一 Hi-Res 管线**：不同音源的曲目在同一播放队列内无缝切换，统一走 BitAria 内存流式解码与动态采样率独占直通（Windows DacLock / Linux PipeWire / macOS CoreAudio HAL）。
3. **能力协商而非一刀切**：按各平台真实能力动态呈现功能，不强行凑齐不存在的页面或接口。

---

## 2. 四层架构设计

### 2.1 统一曲目与资源命名空间

所有在线资源从裸字符串 ID 升级为带音源作用域的复合标识：

- `TrackRef`: `{ provider_id: String, native_id: String }`（例如 `netease:186016`、`subsonic:tr-9021`、`qobuz:4482101`）
- `PlaylistRef` / `ArtistRef` / `AlbumRef`: 同样携带 `provider_id`
- `BitAriaCore` 用 `ProviderRegistry`（`HashMap<String, Arc<dyn MusicProvider>>`）替代当前的单实例 `NeteaseProviderClient`：
  - 所有点播、直链解析、歌词拉取、歌单展开均按 `provider_id` 精确路由；
  - 播放队列天然支持跨音源混排（如第 1 首网易云 Hi-Res、第 2 首自建 Navidrome 24-bit/192kHz FLAC、第 3 首社区插件源曲目）。

### 2.2 能力协商机制（Capability Negotiation）

扩展 `ProviderHandshake` 中的能力声明位，音源启动握手时向内核上报自身支持的能力集合：

| 能力位 | 含义 | 典型支持平台 |
| :--- | :--- | :--- |
| `auth.qr` / `auth.oauth` / `auth.token` | 认证方式（二维码 / OAuth2 / 令牌或账号密码） | 网易云/QQ（扫码）、Tidal/Qobuz（OAuth）、Subsonic（令牌） |
| `catalog.search` | 单曲/歌手/专辑/歌单检索 | 全平台 |
| `catalog.playlists` | 用户歌单与收藏同步 | 网易云、QQ、Subsonic、Tidal、Qobuz |
| `catalog.roaming` | 私人漫游 / 电台续播 | 网易云、QQ、Tidal |
| `catalog.comments` | 歌曲评论区与发评 | 网易云、QQ |
| `lyrics.word_by_word` / `lyrics.lrc` | 逐字歌词或标准 LRC 歌词 | 网易云、QQ、咪咕 |
| `stream.lossless_direct` | 可返回无 DRM 的 FLAC/ALAC/WAV/PCM 音频直链 | 网易云、Subsonic/Navidrome、Qobuz、部分社区源 |
| `cloud.library` | 个人音乐云盘 | 网易云 |

前端根据当前激活音源或曲目所属音源的能力位动态显示/隐藏对应功能入口（例如 Subsonic 曲目隐藏“评论区”与“私人漫游”入口）。

### 2.3 音源分级与接入路线（含 DRM 与合规边界）

| 分级 | 定位 | 典型平台 | 接入形态 | 推荐优先级 |
| :--- | :--- | :--- | :--- | :--- |
| **一级：官方内置开放源** | 零风控、零版权争议、标准协议 | **本地曲库**（已有）、**Subsonic / OpenSubsonic（Navidrome / Airsonic）**、**Jellyfin / Emby** | 直接内置或官方轻量 Rust/Go 适配器，开箱即用 | **P0（最先落地）** |
| **二级：官方内置 / 一等商业源** | 用户自有会员账号登录、支持无 DRM Hi-Res 流 | **网易云音乐**（已有）、**Qobuz**、**Tidal**（待调研官方/开放 OAuth 边界） | 独立 JSON-RPC 2.0 Sidecar，随设置页按需启用 | **P1** |
| **三级：社区 L4 音源插件** | 协议变动频繁或风控/合规敏感的第三方平台 | **QQ 音乐**、**咪咕音乐**、**酷狗 / 酷我**、**Bilibili 音频** 等 | 扩展现有插件分级体系（L1 主题 / L2 界面 / L3 功能 → 新增 **L4 音源插件**），由社区独立插件源维护分发，BitAria 仅提供标准 JSON-RPC 2.0 协议与沙箱托管 | **P1（先定协议与插件模板）** |
| **不支持原码直通的强 DRM 源** | 强绑定 Widevine / FairPlay 硬件加密 | **Spotify**、**Apple Music** | 无法合法解出原始 PCM 送入 WASAPI/CoreAudio/PipeWire 独占直通；不承诺原码播放，仅可考虑歌单元信息导入 | 明确边界，不做破解 |

### 2.4 聚合交互体验

1. **顶栏聚合搜索**：并发查询所有已启用且声明 `catalog.search` 的音源，结果页顶部按音源标签切换（全部 / 网易云 / Navidrome / 社区源），每条曲目附带轻量来源徽标与可用最高音质标识。
2. **音源切换器与多账号管理**：设置页「账号与音源」统一列出已安装的音源卡片，各自独立登录、独立凭据加密存储（`CredentialVault` 已按 `provider_id` 分目录隔离）、支持单独启用/停用。
3. **跨平台虚拟歌单**：除同步各平台原生歌单外，支持在 BitAria 本地创建混合歌单，自由收藏来自不同音源与本地目录的曲目。
4. **L4 音源插件协议（JSON-RPC 2.0 over stdio）**：
   - 复用现有 `sidecars/bitaria-ncm-bridge` 的 JSON-RPC 2.0 帧格式；
   - 任何语言（Go、Rust、Node.js、Python）只要实现 `provider.handshake`、`auth.*`、`catalog.search`、`stream.resolve`、`lyric.get` 五组核心方法，即可零修改接入 BitAria 全部高解析度播放、缓存、下载元数据写入与插件生态。

---

## 3. 分阶段落地计划

1. **阶段 M1（内核多源化重构）**：
   - 将 `BitAriaCore` 的单一 `NeteaseProviderClient` 重构为 `ProviderRegistry`；
   - `TrackSummary` 与队列状态全链路携带 `provider_id`（向后兼容旧版持久化状态，缺省回退为 `netease`）。
2. **阶段 M2（首个新增官方源：OpenSubsonic / Navidrome）**：
   - 以 OpenSubsonic 协议验证多音源路由、跨源队列混排、多账号保险库隔离与聚合搜索闭环；
   - 同步补齐「账号与音源」管理界面。
3. **阶段 M3（L4 音源插件规范与模板仓库）**：
   - 发布正式 JSON-RPC 2.0 音源插件协议规范与最小可运行插件模板；
   - 支持用户在「插件与商店 → 插件源」中自行订阅社区音源插件（QQ 音乐、咪咕等由社区按规范自由接入）。
4. **阶段 M4（海外 Hi-Res 流媒体调研与接入）**：
   - 调研并推进 Qobuz / Tidal 合法 OAuth 接入与无损流直通。
