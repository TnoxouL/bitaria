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

### Phase 4：UI 极简化与纯后台无感运行
- **不常驻系统托盘**：DacLock 正式定位为**纯后台静默守护进程/服务**，不占用 Windows 右下角系统托盘图标；随 BitAria 启动按需拉起或后台静默保活，对普通用户完全透明。
- **极简诊断页即可**：DacLock 自身无需精致 UI，仅保留极简状态/采样率探测窗口供高级排查使用；日常控制统一收口在 BitAria 设置页「音频输出」与底栏精简信号状态胶囊（如 `96 kHz · 24-bit · 直通`）。

---

## 4. 一键式发布安装器与可选卸载方案（Windows 优先）

面向普通用户提供**一键开箱即用**的正式安装包（Tauri 2 + NSIS `setup.exe`），默认完成全套音频直通环境部署，同时在卸载时尊重用户对独立组件的选择：

### 4.1 一键安装流程（NSIS `installer.nsi` / `hooks.nsh`）
1. **安装包内置组件清单**：
   - `bitaria.exe`（主播放器）与 `bitaria-ncm-bridge.exe`（曲库桥接进程）
   - `daclock-service.exe`（纯后台无托盘 DacLock 音频直通守护引擎）
   - 虚拟声卡安装包/静默安装器（Windows 侧为 VB-Cable / Virtual Audio Driver 离线包或校验下载器；macOS 侧后续对接 BlackHole；Linux 侧原生走 PipeWire 无需虚拟声卡）
   - LGPL 合规说明与可选 `ffmpeg.exe`
2. **安装向导默认勾选（一键下一步）**：
   - `[x] BitAria 高解析度播放器（必选）`
   - `[x] 安装 DacLock 后台音频直通引擎（默认勾选，纯后台运行、不占托盘）`
   - `[x] 自动安装虚拟声卡驱动（默认勾选，确保独占直通时系统其他应用声音正常共存）`
3. **静默部署动作**：
   - 安装完成阶段自动以静默参数部署虚拟声卡（检测已安装则自动跳过，避免重复弹窗或重置用户设备）；
   - 注册 DacLock 后台自启/按需唤起入口（不创建多余桌面快捷方式与托盘图标）；
   - 写入安装清单状态至注册表 / `%APPDATA%\BitAria\install_manifest.json`，记录哪些组件由本次安装器部署。

### 4.2 卸载流程（可选卸载 DacLock）
- 在 NSIS 卸载向导（`un.onInit` / 自定义卸载选项页）中提供清晰勾选：
  - `[x] 卸载 BitAria 主程序`
  - `[ ] 同时卸载 DacLock 后台音频引擎`（**明确提示**：如果你使用其他播放器继续搭配 DacLock，可保持不勾选或取消勾选以保留；勾选后先优雅停止后台进程再清理二进制与注册项）
  - `[ ] 同时卸载随包安装的虚拟声卡驱动`（默认不强制移除，防止误删用户原本就在使用的虚拟声卡；仅当 `install_manifest.json` 标记为本安装器首次安装且用户主动勾选时才执行卸载）
  - `[ ] 清除本地配置、插件数据与缓存`（默认保留，方便重装升级不丢歌单/插件/快捷键设置）

### 4.3 后续跨平台安装包对齐
- **macOS**：`.dmg` + `.pkg` 安装包，内置 CoreAudio 后台守护组件，卸载脚本同样询问是否保留 DacLock。
- **Linux**：AppImage / `.deb`，默认走 PipeWire 动态采样率直通，无需安装虚拟声卡即可无感运行。

