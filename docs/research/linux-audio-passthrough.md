# Linux 音频直通选型调研：PipeWire 动态采样率协商与 ALSA `hw` 独占边界

> 关联决策票：[TnoxouL/bitaria#23](https://github.com/TnoxouL/bitaria/issues/23)  
> 关联路线图：[TnoxouL/bitaria#22](https://github.com/TnoxouL/bitaria/issues/22) · 关联规格书：[TnoxouL/bitaria#25](https://github.com/TnoxouL/bitaria/issues/25)

## 一、PipeWire 动态采样率协商机制

### 1. 核心配置项与属性语义
- `default.clock.rate`：PipeWire 图默认时钟采样率，主流发行版默认多为 `48000` Hz。
- `default.clock.allowed-rates`：允许动态切换的采样率白名单，默认值为空数组 `[]`。显式配置（如 `[ 44100 48000 88200 96000 176400 192000 ]`，上限 32 个）后，PipeWire 仅在目标节点处于空闲状态时切换图时钟。
- `node.rate`（格式 `1/RATE`）：客户端流向图建议的采样率，仅当目标值位于 `clock.allowed-rates` 且节点空闲时触发切换。
- `node.force-rate`（`PW_KEY_NODE_FORCE_RATE`）：可强制关联图与驱动切换采样率（设为 `0` 解除），但会对同一图内的其他并发流触发实时重采样，且受硬件能力上限约束。

### 2. 未配置 `allowed-rates` 时的行为与真实采样率探测
- 当系统未配置多采样率时，客户端请求 44.1 / 96 / 192 kHz 不会失败，PipeWire 会在流端口与图之间自动插入简单插件接口（Simple Plugin API, SPA）重采样模块，将音频静默重采样到图时钟（通常 48 kHz）。
- 仅凭流创建成功或 `SPA_PARAM_Format` 回调不能判定“位元完美直通”。在原生 PipeWire 路径下，流进入 `PW_STREAM_STATE_STREAMING` 后应调用 `pw_stream_get_time_n()` 读取 `pw_time.rate`，将其与曲目源采样率比对；对直连声卡节点也可只读核查 `/proc/asound/cardX/pcmYp/sub0/hw_params` 作为硬件层辅助印证。

### 3. Rust 接入路径对比
- **静态链接 `pipewire-rs`**：构建期依赖 `libpipewire-0.3-dev`、`clang`、`libclang-dev`；`AppImage` 严禁打包 `libpipewire-0.3.so.0`（易与宿主守护进程及插件发生 ABI 失配），且在纯 ALSA/PulseAudio 环境会因缺库直接无法启动。
- **`alsa` crate（`0.9.x`）**：仅依赖极轻且 ABI 稳定的 `libasound2-dev`，无 `clang`/`bindgen` 开销；既可走 `pipewire` / `default` 插件实现日常零配置播放，又可直接控制 `hw:X,Y` 硬件独占。
- **按需 `dlopen("libpipewire-0.3.so.0")` 封装最小 `pw_stream` 子集**：无构建期重依赖，无 PipeWire 时安全降级，兼顾跨发行版打包与真实图时钟探测。

## 二、ALSA `hw:X,Y` 硬件独占直通边界

- **严格格式与无损打包**：优先按 `Format::S32LE` → `Format::S243LE`（USB Audio Class 2.0 解码器最常见的 24-bit 3 字节紧凑小端）→ `Format::S24LE` → `Format::S16LE` 探测。硬件仅支持 `S24_3LE` 时，由 BitAria 将 `i32` 无损打包为 3 字节流写入 `io_bytes()`，避免用 `plughw` 掩盖重采样。
- **采样率精确核验与状态机**：`set_rate(target_hz, ValueOr::Nearest)` 后必须读回 `hwp.get_rate()` 确认等于 `target_hz`，不等即视为协商失败并回退；切歌重配硬件参数前必须先释放现有 `IO` 句柄，写循环需处理 `EPIPE`（欠载恢复）与 `ESTRPIPE`（休眠唤醒恢复）。
- **占用检测与协作释放**：通过 `err.errno() == libc::EBUSY` 识别声卡占用。在用户显式启用独占模式时，可通过纯 Rust `zbus` 调用 WirePlumber 的 D-Bus `org.freedesktop.ReserveDevice1.Audio{card}` 的 `RequestRelease(100)` 请求协作让出设备（配合短间隔退避重试打开 `hw:`），停止播放或退出时归还占位名；不建议用 `pw-metadata` 修改全局 `clock.force-rate`（崩溃会残留全局锁频）。

## 三、最终选型与运行时回退策略

1. **第一阶段（`#29` 核心落地）**：
   - 采用 **`alsa = "0.9"` + `zbus = "5"`**（`zbus` 同时复用于 `#28` 的 MPRIS2 媒体控制）。
   - 提供 `LinuxAlsaExclusiveSink`（`zbus` `ReserveDevice1` 协作释放 + 严格 `hw:X,Y` 无损位深打包与精确采样率核验）与 `LinuxPipeWireAlsaSink`（打开 `pipewire` / `default` 零配置播放，系统已配 `allowed-rates` 时自动直通）。
2. **第二阶段（信号路径审计增强）**：
   - 引入轻量 `dlopen("libpipewire-0.3.so.0")` 原生 `pw_stream` 后端，利用 `pw_stream_get_time_n().rate` 精确区分“PipeWire 原生无重采样”与“PipeWire 重采样”，并提供可选 `node.force-rate` 开关与配置指引。
3. **运行时回退顺序**：
   - 用户选择 ALSA `hw` 独占：`ReserveDevice1` 请求释放 → 打开 `hw:X,Y` 精确匹配 → 若 `EBUSY` / `EINVAL` 则自动降级至共享路径并在状态栏回传原因。
   - 默认模式：优先原生 PipeWire（二阶段）→ `alsa` `pipewire`/`default` → 全部失败才返回错误。
4. **打包红线**：`AppImage` 与 `.deb` 均不得内嵌 `libasound.so.2` 与 `libpipewire-0.3.so.0`，始终链接宿主机系统库。
