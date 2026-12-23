# macOS CoreAudio 独占模式时钟切换与无边框窗口交通灯适配调研

> 关联决策票：[TnoxouL/bitaria#24](https://github.com/TnoxouL/bitaria/issues/24)  
> 关联路线图：[TnoxouL/bitaria#22](https://github.com/TnoxouL/bitaria/issues/22) · 关联规格书：[TnoxouL/bitaria#25](https://github.com/TnoxouL/bitaria/issues/25)

## 一、CoreAudio HAL 独占锁频（Hog Mode）与采样率切换

### 1. 独占锁获取、释放与异常回收
- 使用 `AudioObjectGetPropertyData` / `AudioObjectSetPropertyData` 操作 `kAudioDevicePropertyHogMode`（作用域 `kAudioObjectPropertyScopeGlobal`，元素 `kAudioObjectPropertyElementMain`，类型 `pid_t`）。
- `-1` 表示空闲；获取前先读回确认非他人占用，写入当前 `pid_t` 后**再次读回校验**防止并发竞争；释放时先 `AudioDeviceStop` 与 `AudioDeviceDestroyIOProcID`，仅在持有者仍为自身 `pid_t` 时写回 `-1`。
- 进程异常退出后 `coreaudiod` 会自动回收独占锁，但应用侧仍应在 `Drop`、设备热插拔和休眠唤醒路径显式释放。

### 2. 异步采样率切换与属性监听
- 通过 `kAudioDevicePropertyAvailableNominalSampleRates` 查询 `AudioValueRange` 数组，写入 `kAudioDevicePropertyNominalSampleRate` 前校验目标采样率受支持且与当前值差异 `>= 1.0 Hz`。
- 外置 USB DAC 切换时钟需要 50–300 ms 异步锁相：切频前先 `AudioDeviceStop`，注册 `kAudioDevicePropertyNominalSampleRate` 监听并带超时读回确认稳定后再 `AudioDeviceStart`。
- 监听 `kAudioHardwarePropertyDevices`、`kAudioHardwarePropertyDefaultOutputDevice`、`kAudioDevicePropertyDeviceIsAlive`、`kAudioDevicePropertyNominalSampleRate` 与 `kAudioDevicePropertyHogMode`；回调内仅投递无锁/通道消息，禁止在回调内重入 `AudioObjectSetPropertyData` 或加业务重锁，销毁前必须成对调用 `AudioObjectRemovePropertyListener`。

### 3. 输出路径与 Rust 依赖选型
- **主力依赖**：`crates/bitaria-output` 在 `[target.'cfg(target_os = "macos")'.dependencies]` 下直接引入 `coreaudio-sys = "0.2"`（配合已有 `libc`）。
- **分层输出策略**：
  1. 独占模式：Hog Mode + `kAudioDevicePropertyNominalSampleRate` 锁频 + `AudioDeviceCreateIOProcID`；优先协商 `kAudioStreamPropertyPhysicalFormat` 原生有符号整型（Integer Mode），硬件不支持或校验失败则同采样率降级至独占 `Float32` 流（上报 `AudioBackendKind::MacOsCoreAudioExclusive`）。
  2. 共享回退：独占冲突、采样率不支持或用户关闭独占时，无缝回退至 CoreAudio 共享模式（上报 `AudioBackendKind::MacOsCoreAudioShared` 并实时上报系统当前硬件采样率）。

## 二、无边框标题栏、交通灯、悬浮歌词与 NowPlaying

### 1. 主窗口与前端导航栏适配
- macOS 主窗口采用 `decorations: true` + `titleBarStyle: "Overlay"` + `hiddenTitle: true` + `trafficLightPosition`，保留原生红黄绿交通灯、圆角阴影与全屏平铺交互（不沿用 Windows 的 `decorations: false`）。
- 在 `apps/desktop/src-tauri/capabilities/default.json` 中补齐 `"core:window:allow-start-dragging"`，确保 `data-tauri-drag-region` 拖拽生效。
- 前端 React 顶部导航栏按平台区分：macOS 非全屏时左侧预留 `76–80px` 给原生交通灯（原生全屏时自动收敛），右侧隐藏 Windows 风格的最小化/最大化/关闭三键；并在 Rust 端监听 `RunEvent::Reopen` 响应 Dock 点击恢复主窗口。

### 2. 悬浮歌词窗口与系统媒体控制
- **悬浮歌词**：对 `desktop-lyrics` 窗口在 macOS 下使用 `objc2-app-kit`（或 `tauri-nspanel`）将其配置为非激活悬浮面板（`NSWindowStyleMask::NonactivatingPanel` + `CanJoinAllSpaces | FullScreenAuxiliary`），支持跨 Space 与覆盖全屏应用，同时保持 `set_ignore_cursor_events(locked)` 穿透与主窗口/托盘解锁入口。
- **NowPlaying**：接入 `souvlaki = "0.9"` 对接 `MPNowPlayingInfoCenter` 与 `MPRemoteCommandCenter`（必要时可平滑替换 `objc2-media-player`）。
- **`.dmg` 打包与签名**：补齐 `icons/icon.icns`，配置 `bundle.targets: ["app", "dmg"]` 与 `hardenedRuntime: true`，并在发布流水线预留 Apple 签名与 `notarytool` 公证扩展点。
