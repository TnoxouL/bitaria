# BitAria 多音源插件（L4）与曲目变换钩子开发指南

BitAria 本体仅负责多音源路由（`ProviderRegistry`）、嵌入式统一曲库存储（`LibraryStore`）、原码解码与独占输出管线；第三方音乐平台与跨平台排序、去重、灰歌换源策略均可通过标准插件接口自由扩展。

## 1. 第三方音源提供方（L4 Provider Plugin）

支持两条对等运行时轨道：
- **轨道 A（后端侧车进程）**：标准输入输出 `JSON-RPC 2.0` 侧车（任意语言，适合复杂协议或原生加解密）；
- **轨道 B（轻量单文件 JS 沙箱）**：运行于 Rust 后端内嵌 `rquickjs`（QuickJS-NG）独立沙箱，每个插件独立内存配额与超时中断。

### 最小 3 方法准入（轨道 B 示例）

完整可运行模板见 `docs/examples/minimal-js-provider.js`。只要导出以下 3 个方法即可注册进 `ProviderRegistry` 并支持跨源搜索与原码直通播放：

1. `handshake()`：返回 `{ provider_id, display_name, protocol_version: 1, capabilities }`；
2. `search({ keywords, category, limit, offset })`：返回 `SearchPage { tracks, playlists, total, has_more }`；
3. `resolveStream({ track_id, tier, allow_unblock })`：返回 `ResolvedAudioStream { url, headers, container_hint, origin_tag: { kind: "official_original" }, ... }`。

可选方法按 `capabilities` 按需实现：`getLyric`、`userPlaylists`、`playlistDetail`。

### 受控宿主能力（`host.*`）与安全边界

- `host.httpRequest(reqJson)`：由 Rust 后端代理发起 HTTP 请求（绕过 CORS），强制校验 `manifest.allowed_hosts` 域名白名单、单次超时与 10 MiB 响应上限；默认禁止访问 `localhost` 与私网 IP，仅对声明 `allow_private_network: true` 且经用户显式授权的自建 NAS 插件放行。
- `host.cryptoMd5` / `host.cryptoSha256` / `host.cryptoHmacSha256` / `host.base64Encode` / `host.base64Decode`：常用加解密原语。
- `host.secretGet` / `host.secretSet`：严格绑定自身 `provider_id` 凭据保险库槽位，无法跨插件读取其他音源凭据。
- `host.storageGet` / `host.storageSet`：严格绑定自身 `plugin_id` 的 SQLite `plugin_kv` 隔离存储（支持 TTL 过期）。

## 2. 曲目列表变换与换源钩子插件

完整示例见 `docs/examples/minimal-dedup-hook.js`。本体开放 4 个标准挂载点，多插件按 `priority`（数字越小越先）串联执行：

| 挂载点 | 触发时机 | 硬超时 | 返回模型 |
| :--- | :--- | :--- | :--- |
| `onSearchResults` | 聚合搜索结果返回后 | `300 ms` | `DisplayTrackItem[]` |
| `onPlaylistTracks` | 歌单/红心列表加载后 | `300 ms` | `DisplayTrackItem[]` |
| `onBeforePlayResolve` | 播前选源阶段 | `300 ms` | 可选替换 `TrackSummary` |
| `onPlayFallback` | 主音源无版权/403/失败时 | `5 s` | 可选替补 `TrackSummary` |

- 当插件将多平台同曲折叠为单行时，只需把备选源放入 `DisplayTrackItem.alternates`，BitAria 前端即自动在曲目右键菜单呈现「切换音源版本」入口，插件无需编写任何界面代码。
- 任意插件超时、抛错或 panic 均会自动熔断跳过并回退上一阶段数据，绝不阻塞主界面或打断播放。
