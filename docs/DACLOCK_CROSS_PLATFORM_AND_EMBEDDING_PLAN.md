# DacLock 全平台支持与内置化演进规划

## 1. 目标定位与分工边界

BitAria 与 DacLock 的职责边界保持清晰单一：

- **BitAria（播放器与解码层）**：负责曲库、网络流、本地标签解析、FFmpeg/Symphonia 解码、异步流缓存、播放队列与插件化 UI；只输出权威原始 PCM（保留原生采样率与位深），不主动做无意义重采样。
- **DacLock（底层独占时钟与硬件直通引擎）**：负责独占接管物理 DAC、探测设备真实支持的 `(采样率, 位深)` 矩阵、随曲目无缝切换硬件时钟频率，并在设备不支持更高采样率时给出明确的降采样协商约束。

演进目标分两步：**先实现全平台硬件直通抽象（Windows / macOS / Linux），再以可选内置引擎模式集成进 BitAria，同时保留独立轻量工具形态。**

---

## 2. 全平台音频后端架构设计

将 DacLock 底层抽象为统一的 Rust Trait `ExclusiveDacBackend`（放在独立 crate `daclock-engine` 中，供独立版与 BitAria 共用）：

| 平台 | 独占/直通后端 | 时钟自动切换机制 | 系统声音共存方案 |
| :--- | :--- | :--- | :--- |
| **Windows** | WASAPI Exclusive (Event-Driven) | `IAudioClient::IsFormatSupported` 探测矩阵 + 切歌时重建流锁定精确采样率/位深 | 搭配虚拟声卡（如 VB-Cable）做共享混音回环，或由用户一键切换独占/共享模式 |
| **macOS** | CoreAudio HAL (`kAudioDevicePropertyHogMode`) | `kAudioDevicePropertyNominalSampleRate` 动态切换 DAC 硬件时钟 + `kAudioDevicePropertyAvailableNominalSampleRates` 探测 | 独占模式下锁定目标 DAC；未独占时自动回落至 CoreAudio 默认设备 |
| **Linux** | ALSA `hw:X,Y` 直接输出 + PipeWire 量子/采样率协商 | 优先探测 PipeWire `allowed-rates` 无重采样直通（无需抢占整个桌面音频）；发烧模式支持 ALSA `hw` 纯独占 | PipeWire 天然支持动态跟随采样率且不静音其他应用；ALSA `hw` 仅在显式开启独占时接管 |

### 统一能力接口（`ExclusiveDacBackend`）
1. `enumerate_devices() -> Vec<DacDeviceCaps>`：返回每个物理 DAC 支持的采样率列表（44.1k ~ 384kHz）与位深（16/24/32-bit）。
2. `open_stream(device_id, format, mode: Exclusive | Shared) -> Result<DacStreamHandle>`：按曲目权威格式打开硬件流；若目标采样率超出物理 DAC 上限，返回 `FallbackRequired { max_rate_hz }` 由解码侧按整数倍安全降采样。
3. `negotiate_rate_change(next_format)`：曲目切换时静音渐变（5–10ms 防爆音淡出）→ 释放旧时钟 → 锁定新时钟 → 淡入起播。

---

## 3. 内置到 BitAria 的分阶段路线图

### Phase 1：抽离公共引擎 crate（`daclock-engine`）
- 将当前 Windows WASAPI 独占输出与采样率探测逻辑从独立二进制抽离为纯库 crate `daclock-engine`（零 GUI 依赖）。
- 独立版 `daclock.exe` 变为 `daclock-engine` + 极简托盘控制壳，继续服务其他第三方播放器。

### Phase 2：BitAria 内置双模式输出路由
- 在 `crates/bitaria-output` 中直接依赖 `daclock-engine`，提供三种自动/手动输出模式：
  1. **内置直通模式（默认推荐）**：BitAria 直接通过内置 `daclock-engine` 控制选定 DAC，零跨进程 IPC 延迟、零额外安装步骤。
  2. **外部 DacLock 守护模式（兼容保留）**：检测到用户运行了独立版 DacLock 时自动协同，不冲突抢占设备。
  3. **系统共享模式（安全兜底）**：普通蓝牙耳机、笔记本扬声器或未开启独占时无缝回退。

### Phase 3：跨平台编译与打包矩阵
- **Windows**：`x86_64-pc-windows-msvc` / `aarch64-pc-windows-msvc`，集成 WASAPI Exclusive + 一键引导虚拟声卡。
- **macOS**：`aarch64-apple-darwin` / `x86_64-apple-darwin`，集成 CoreAudio Hog Mode 签名与权限声明。
- **Linux**：AppImage / `.deb` / Flatpak，默认走 PipeWire 动态采样率直通，可选 ALSA `hw` 独占。

### Phase 4：UI 极简化呈现
- 在 BitAria 设置页「音频输出」提供：目标输出设备下拉选择、独占直通开关、设备支持格式只读探测面板、防爆音淡入淡出时长调节；保持主界面底部仅展示精简的信号状态胶囊（如 `96 kHz · 24-bit · 直通`）。
