# `go-musicfox/netease-music` 核心接口、风控持久化与直链生命周期调研

## 1. 调研边界与一手来源

- **对应任务单**：[调研 go-musicfox/netease-music 核心接口、风控与直链过期机制](https://github.com/TnoxouL/bitaria/issues/3)
- **核查时间**：2026-12-22
- **一手核查源码**：
  1. `github.com/go-musicfox/netease-music`（`master` 分支，MIT 协议，`go.mod` 要求 `go 1.22`）：
     - `util/request.go`、`util/config.go`、`util/common.go`、`util/xeapi.go`、`util/neapi.go`
     - `service/login_qr_service.go`、`service/login_refresh_service.go`、`service/user_account_service.go`
     - `service/song_url_v1_service.go`、`service/song_url_service.go`、`service/song_detail_service.go`
     - `service/lyric_service.go`、`service/lyric_new_service.go`
     - `service/search_service.go`、`service/recommend_songs_service.go`、`service/personal_fm_service.go`
     - `service/user_playlist_service.go`、`service/playlist_detail_service.go`、`service/playlist_track_all_service.go`、`service/user_cloud_service.go`
  2. `github.com/go-musicfox/go-musicfox` 主客户端生产调用参考（`master` 分支）：
     - `utils/app/cookie.go`、`utils/netease/songinfo.go`、`utils/netease/lyric.go`、`utils/netease/filter.go`、`utils/struct/structs.go`、`internal/netease/song.go`、`internal/track/fetcher.go`

---

## 2. 核心业务接口映射与生产避坑要点

### 2.1 首期核心能力与 Go Service 对应表

| 业务域 | `netease-music` 类型 / 底层入口 | 关键参数与调用注意事项 |
| --- | --- | --- |
| **二维码登录生成** | `service.LoginQRService.GetKey()` | 自动附加新版风控所需的 `chainId`（`util.GenerateChainID`）；**注意**：上游 `GetKey()` 在 `json.Unmarshal` 失败时调用了 `log.Fatalf`，Sidecar 宜自行调用 `util.CallWeapi("https://music.163.com/weapi/login/qrcode/unikey", ...)` + `util.GenerateChainID` 以避免异常响应导致 Sidecar 进程直接退出 |
| **扫码状态轮询** | `service.LoginQRService{UniKey}.CheckQR()` | 自动调用 `util.ApplyRequestStrategy`；响应码 `800` 过期、`801` 待扫码、`802` 待确认、`803` 登录成功（Cookie 自动写入全局 `CookieJar`，此时须立即持久化落盘） |
| **账号信息与令牌刷新** | `service.UserAccountService.AccountInfo()` / `service.LoginRefreshService.LoginRefresh()` | `AccountInfo` 返回当前登录 `profile` / `account`（`userId == 0` 视为未登录）；`LoginRefresh` 注入 `__csrf` 刷新续期 Cookie |
| **综合搜索** | `service.SearchService{S, Type, Limit, Offset}.Search()` | 底层走 `/api/cloudsearch/pc`；`Type`: `"1"` 单曲、`"10"` 专辑、`"100"` 歌手、`"1000"` 歌单、`"1009"` 播客电台、`"2000"` 声音 |
| **每日推荐与私人 FM** | `service.RecommendSongsService` / `service.RecommendResourceService` / `service.PersonalFmService` | `RecommendSongs` 内部自动注入 `os=ios` Cookie 获取完整 `data.dailySongs` |
| **用户歌单与全量曲目** | `service.UserPlaylistService` / `service.PlaylistDetailService` / `service.PlaylistTrackAllService` | 用户首个歌单即为“我喜欢的音乐”；大歌单若 `playlist.tracks` 不完整，提取 `playlist.trackIds` 按每批 `500` 首调用 `service.SongDetailService` 分批补齐 |
| **音乐云盘** | `service.UserCloudService{Limit, Offset}.UserCloud()` | 自动注入 `os=pc` Cookie，返回用户私人云盘无损曲目列表 |
| **播客与电台** | `service.DjProgramService` / `service.DjProgramDetailService` / `service.DjSublistService` | 覆盖订阅播客列表及单期节目主音频 ID 提取 |
| **标准歌词与逐字歌词** | `service.LyricService` + `util.CreateRequest` (`/eapi/song/lyric/v1`) | **避坑**：`service.LyricNewService` 硬编码了 `yv="0"`；须参照 `go-musicfox` 主仓 `utils/netease/lyric.go`，显式以 `Crypto: "eapi", Url: "/api/song/lyric/v1"` 请求 `https://interface.music.163.com/eapi/song/lyric/v1` 并传 `yv="1", ytv="1", yrv="1"` 才能获取逐字歌词 `yrc`、逐字翻译 `ytlrc` 与音译 `yromalrc`；云盘歌曲可额外调 `/eapi/cloud/lyric/get` |
| **播放上报（可选）** | `service.ScrobbleService{ID, Sourceid, Time}.Scrobble()` | 曲目自然结束或切歌时可选上报听歌记录 |

### 2.2 高解析播放直链解析与试听/灰歌回退机制

核查 `service/song_url_v1_service.go` 与 `go-musicfox` 主仓 `utils/netease/songinfo.go` 发现关键行为差异：

1. **高解析主通道（`SongUrlV1Service`）**：
   - 支持档位常量：`Standard`（`standard`）、`Higher`（`higher`）、`Exhigh`（`exhigh`）、`Lossless`（`lossless`）、`Hires`（`hires`）、`JYMaster`（`jymaster`，超清母带）；（`BitAria` 明确不暴露 `JYEffect` 与 `Sky`）。
   - 该服务内部调用 `util.CallWeapi("https://music.163.com/weapi/song/enhance/player/url/v1", data)`，默认 `encodeType: "flac"`。
   - **试听片段识别**：当账号无 VIP 权限或曲目受限时，接口仍返回 HTTP/业务码 `200` 及非空 `data[0].url`，但同时携带非空的 `data[0].freeTrialInfo`（仅约 30 秒试听片段），且可能命中版权提示假音频后缀（`/resource/n2/73/84/3759149332.mp3`）。Sidecar 必须显式解析并将 `is_free_trial` 标记暴露给上层，不能静默当作完整曲目。
2. **可选灰歌解锁回退（`UnblockNeteaseMusic`）**：
   - `SongUrlV1Service` 因直接走 `CallWeapi` **不会**触发 `util.CreateRequest` 中的 `UNMSwitch` 拦截器；
   - 仅当用户在配置中显式开启灰歌解锁，且 `SongUrlV1Service` 返回空 `url` 或试听片段时，才回退调用 `service.SongUrlService{ID, Br}`（走 `util.CreateRequest` 的 `UNMFlag` 通道或外部 `UNMProxyURL`）。默认保持关闭以确保音源纯净与合规可控。

---

## 3. Cookie Jar 持久化、加密传输与风控处理

1. **全局 `CookieJar` 注入顺序（强制约束）**：
   - `util.GetGlobalCookieJar()` 内部使用 `sync.Once` 初始化；Sidecar 进程启动时**必须在调用任何 `service` 或 `GetGlobalCookieJar()` 之前**先加载本地持久化 `http.CookieJar`（如 `github.com/juju/persistent-cookiejar` 或自定义原子 JSON 文件 Jar），通过 `util.SetGlobalCookieJar(jar)` 注入，并在缺少 `sDeviceId` 时调用 `util.GenerateSDeviceId()` 补齐并保存。
   - 每次扫码成功（`803`）、令牌刷新（`LoginRefresh`）或收到新 `Set-Cookie` 后立即落盘保存。
   - 若通过外部导入原始 Cookie 字符串，需如 `utils/app/cookie.go` 所示为每项补齐 `Path: "/"` 与 `Expires`（如 365 天），否则持久化 Jar 会在进程退出时将其视作会话 Cookie 丢弃。
2. **多协议支持**：
   - 库内已完整包含 `weapi`、`eapi`、`linuxapi` 以及 2026 年底同步的 `xeapi`（ECDH + AES + HMAC-SHA256，`interface3.music.163.com`）与 `neapi` 实现，无需上层重复编写任何密码学代码。
3. **响应业务码二次校验（防 502 HTML 假阳性）**：
   - `util.CreateRequest` 在上游网关返回非 JSON 错误页（无 `code` 字段）时会回退返回 `resCode = 200`；
   - Sidecar 统一响应解析器必须显式二次读取响应 JSON 根级 `code` 字段：
     - `200`：成功
     - `301` / `302` / `20001`：未登录或登录态失效（`NeedLogin`）
     - `-462`：触发高频请求风控（`TooManyRequests`，应向上层返回明确限流错误并退避，禁止自动紧密重试）
     - `520` 或 JSON 解析失败：上游网络/网关异常

---

## 4. 音频直链有效期、请求头与过期续播

1. **直链有效期（`expi`）**：
   - `/song/url/v1` 响应的 `data[0]` 包含 `url`、`br`、`sr`（声明采样率，仅作 UI 预展示，不作为硬件切频依据）、`size`、`md5`、`type`、`encodeType`、`level` 及 **`expi`（有效期秒数，通常为 `1200` 秒即 20 分钟）**。
   - Sidecar 返回直链时应按 `expires_at_unix = now + expi` 一并附上过期时间戳。
2. **拉流请求头要求**：
   - `go-musicfox` 的 `internal/track/fetcher.go` 证实网易云音乐 CDN（`*.music.126.net`）直链只需普通 HTTP(S) `GET` 即可拉取并原生支持 `Range` 分片请求；`FFmpeg` 拉流时统一附带 `Referer: https://music.163.com/` 与桌面 `User-Agent` 即可最大化防盗链兼容性。
3. **暂停久置或中途直链过期恢复**：
   - 当用户暂停超过 `expi` 后恢复播放或拖动进度条，或 `FFmpeg` 读取远程流遇到 HTTP `403` 时，Rust 解码传输会话只需记录当前已播放毫秒位置，调用 Go Sidecar 重新获取该曲目最新直链，再以 `-ss <position_sec>` 重新拉起 `FFmpeg` 即可无缝续播。

## 5. 未决事实说明

- 无阻塞架构决策的未决事实；Go Sidecar 本地通信协议、统一音源提供方字段模型与凭据存储位置交由下游契约决策单拍板。
