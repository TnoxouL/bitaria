# 轻量 JS 音源插件运行沙箱与后端 HTTP 代理选型调研

关联决策单：[轻量 JS 音源插件运行沙箱与后端 HTTP 代理选型调研](https://github.com/TnoxouL/bitaria/issues/35)

## 1. 调研问题与边界

在 Tauri 2（Rust 后端 + 系统 WebView）架构下，如何安全、低门槛、跨平台一致地运行第三方社区编写的轻量单文件 JS 音源插件，同时满足 BitAria `CONTEXT.md` 中“音源业务请求与协议加解密全部驻留后端进程体系”的架构约束。

## 2. 候选方案对比（一手事实）

| 评估维度 | 方案 A：Rust 后端内嵌 `rquickjs`（QuickJS-NG） | 方案 B：Rust 后端内嵌 `boa_engine`（纯 Rust JS） | 方案 C：前端 WebView 隔离 Worker + Tauri 代理命令 |
| :--- | :--- | :--- | :--- |
| **架构契合度** | **完全契合**：音源逻辑完全驻留 Rust 后端，无窗口/托盘隐藏时的 WebView 节流风险 | 完全契合，纯 Rust 零 C 依赖 | **违背 `CONTEXT.md` 边界**：依赖前端 WebView 存活，窗口隐藏或三端 WebView 差异易引发不可控行为 |
| **二进制体积增量** | 约 1.0–2.5 MB（QuickJS-NG 核心约 ~210 KiB，配合 LTO 极轻量）[1] | 体积显著更大（通常 5–10 MB+），执行速度弱于 QuickJS-NG | 零引擎增量，但需在前端维护双端桥接状态机 |
| **三端构建兼容性** | 官方 crate 提供 Linux / macOS / Windows 预生成绑定，GitHub Actions 原生三端 runner 直接用系统 C 编译器构建稳定 [1][2] | 纯 Rust，三端无 C 编译器依赖 | 依赖 WebView2 / WebKitGTK / WKWebView 一致性，排障成本高 |
| **安全隔离与防滥用** | 原生支持按插件独立 `AsyncRuntime` / `AsyncContext`、内存配额上限、执行中断超时（防死循环 DoS）[1][2] | 支持基础隔离，但内存/中断与异步生态成熟度不如 `rquickjs` | Worker 仍运行在前端进程域，无法对单脚本施加精确内存硬上限 |
| **社区开发体验** | 标准 ES2023+ / `async-await`，可封装与 MusicFree 类似的简洁导出对象接口（`search` / `getMediaSource` / `getLyric` / `getPlaylist`）[3] | ES 兼容度高，但异步宿主绑定不如 `rquickjs` 顺手 | 熟悉，但需要额外隔离 DOM/IPC 暴露面 |

## 3. 推荐选型与最小运行时能力集

**推荐采用方案 A：Rust 后端内嵌 `rquickjs`（QuickJS-NG）独立沙箱**，并遵循**最小能力注入（Capability-Based Bridge）**原则，仅向 JS 沙箱暴露 4 组受控宿主 API（不暴露任何文件系统、环境变量、子进程或全局网络直连权限）：

1. **`host.http.request(req)`（受控 HTTP 代理）**：
   - 由 Rust 侧统一发起请求（原生绕过浏览器 CORS），强制注入单次超时上限（默认 15s）与响应体大小上限（默认 10 MB）；
   - 按插件清单声明的 `allowedHosts` 域名白名单校验目标主机，拒绝访问 `localhost` / 局域网私有 IP（除非插件显式声明 `localNetwork: true` 且用户确认，用于自建 Navidrome/Subsonic）。
2. **`host.crypto`（常用密码学与编解码原语）**：
   - 提供 `md5` / `sha256` / `hmacSha256` / `aesCbc` / `aesEcb` / `base64` / `hex`，免去社区脚本打包庞大 JS 加密库。
3. **`host.secret`（隔离凭据槽位）**：
   - 仅允许读写当前插件自身 `provider_id` 在操作系统凭据保险库中的槽位，严禁跨插件读取其他音源的 Cookie/Token。
4. **`host.storage`（隔离键值存储）**：
   - 绑定到嵌入式 SQLite 中按 `plugin_id` 隔离的插件表，供插件缓存 Token、设备标识或自定义状态。

## 4. 尚待下游决策确认的边界

- 轻量 JS 音源脚本与后端 `JSON-RPC 2.0` 侧车进程在「错误码、方法签名与能力声明」上的统一归一化（归属决策单 `#34`）。
- 轻量 JS 音源脚本能否同时注册「曲目列表变换钩子（排序/去重/换源）」，或与 L4 音源插件分开声明（归属决策单 `#37`）。

## 5. 引用来源

- [1] `rquickjs` crate（QuickJS-NG Rust 绑定，内存控制、AsyncRuntime 与预生成三端绑定）：https://crates.io/crates/rquickjs / https://docs.rs/rquickjs
- [2] Tauri 2 跨平台原生构建与体积优化指南：https://v2.tauri.app/
- [3] MusicFree 开源 JS 音源插件接口契约（`search` / `getMediaSource` / `getLyric`）：https://github.com/maotoumao/MusicFree
