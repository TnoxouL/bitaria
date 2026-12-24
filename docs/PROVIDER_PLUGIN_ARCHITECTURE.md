# 多声源平台插件化架构设计（v0.5.0）

## 架构目标

BitAria 本体仅保留**纯本地高解析度音频播放引擎**与**统一的多声源平台接口**。任何特定音乐平台（网易云音乐、QQ 音乐及未来第三方声源）的账号登录、曲库解析、每日签到、云盘、心动模式、漫游与一起听等特性，均通过统一的声源插件契约接入；当所有声源插件停用或卸载后，BitAria 自然退化为纯净本地播放器。

## 核心契约

### 1. 能力声明（`ProviderCapabilities`）

定义于 `crates/bitaria-protocol/src/catalog.rs`，由各声源提供方通过 `AudioSourceProvider::capabilities()` 声明，并随 `list_audio_providers` 返回至桌面前端：

| 能力字段 | 含义 |
| :--- | :--- |
| `daily_signin` | 支持平台每日签到（如云贝签到、会员成长值乐签） |
| `cloud_drive` | 支持个人云盘曲目浏览与上传 |
| `heartbeat_mode` | 支持红心歌单心动模式 |
| `personal_roaming` | 支持私人漫游 / 电台续播 |
| `listen_together` | 支持一起听房间协同 |
| `comments` | 支持曲目 / 歌单 / 专辑评论区与楼层回复 |
| `qr_login` | 支持二维码扫码登录 |

前端界面严格根据已启用声源的 `capabilities` 动态渲染对应入口，不再硬编码判断具体 `provider_id`。

### 2. 通用扩展调用通道（`provider_invoke_extension`）

- Rust 提供方接口：`AudioSourceProvider::invoke_extension(action, params)`；
- 注册表路由：`ProviderRegistry::invoke_extension(provider_id, action, params)`；
- Tauri 命令：`provider_invoke_extension(provider_id, action, params)`；
- JS 沙箱提供方：自动桥接至沙箱脚本的 `invokeExtension({ action, params })`，使第三方 JS 声源插件无需修改 Rust 本体即可暴露平台专属能力。

## 迁移进度与后续演进

1. **已完成**：
   - 引入 `ProviderCapabilities` 与 `invoke_extension` 通用通道（覆盖 Rust 原生与 JS 沙箱双端）；
   - 在 `AudioSourceProvider` 上补全账号、曲库、评论、歌单管理、漫游与音质查询的通用契约；
   - `bitaria-core` 业务路径全部 34 处历史直连调用已清零，统一经 `ProviderRegistry`（按主音源或 `first_provider_with_capability`）路由；
   - 统一声源启停命令为 `set_audio_provider_enabled(provider_id, enabled, cookie)`，并由 `AudioProviderStatus` 下发 `accent_color` 与 `scan_hint` 元信息，消除 `AuthPanel` 等前端组件对具体平台 ID 的硬编码；
   - 将网易云每日云贝签到与黑胶 VIP 乐签完全移入 `official.provider-netease` 插件运行时及独立插件设置项，经由 `provider_invoke_extension("netease", "daily_signin", {})` 调用；
   - 前端抽离共享 `useProviderCapabilities` Hook，首页主音源与心动模式、账号面板同步逻辑、以及播放舞台的一起听/评论入口全部按 `ProviderCapabilities` 动态渲染；
   - `BitAriaCore` 已将 `bitaria-ncm-bridge` 改造为可选懒加载外部声源包（优先查找 `plugins/providers/netease/`，兼容旁路目录；未安装时纯净启动为本地播放器），提供 `install_provider_package` / `uninstall_provider_package` 与独立声源打包脚本 `scripts/build-provider-netease.sh`。
2. **后续演进**：
   - 将官方插件商店索引（`bitaria-plugins-registry`）与 `install_provider_package` 打通，实现声源插件包的一键在线下载、校验与更新。
