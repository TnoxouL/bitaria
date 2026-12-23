# BitAria 0.4.0 数字信号处理（DSP）引擎架构与实施规范

## 1. 设计目标与边界

BitAria 的音频播放链路在 `bitaria-session` 中统一承接在线流媒体（网易云音乐、QQ 音乐等 L3 音源插件）与本地无损曲库解码后的脉冲编码调制（Pulse-Code Modulation, PCM）数据流。为兼顾发烧友对位精确直通（Bit-Perfect Bypass）与精细化调音的双重诉求，0.4.0 版本引入纯 Rust 实现的 64 位数字信号处理（Digital Signal Processing, DSP）引擎 `bitaria-dsp`，遵循以下四条不可违背的工程原则：

1. **零损耗位精确直通（Bit-Perfect Bypass）**：当 DSP 总开关关闭，或所有子模块均未激活且前级增益为 `0.0 dB`、声道平衡为居中时，音频会话层完全绕过 DSP，原始 `i32` PCM 样本零修改直达输出槽（DACLock 独占 / WASAPI / CoreAudio / ALSA）。
2. **64 位双精度浮点内部管线（`f64`）**：任一处理模块激活时，将交错立体声 Q31 `i32` PCM（满刻度 `[-2^31, 2^31 - 1]`）转换为 `f64` 双精度浮点进行级联处理，避免多段滤波器累积量化误差与本底噪声抬升。
3. **信号路径诚实透明**：`SignalPathSnapshot` 实时上报当前 DSP 运行状态与活跃节点列表（如 `64-bit PEQ`、`BS2B 交叉馈送`、`余量 -3.0 dB`），前端信号路径面板如实区分「位精确直通」与「64-bit DSP 增强输出」。
4. **交互职责分离**：
   - **全局 DSP 引擎**：作为官方内置 **L2 功能插件**（在「设置 → 插件与商店 / 音质与 DSP」提供完整频响曲线编辑器与预设管理）并在播放器底栏与沉浸式播放页提供一键开关与预设快速切换面板。
   - **本地曲库发烧工具**：保留在「本地与已下载」页面，后续承接本地批量响度扫描、CUE 整轨分轨与元数据整理。

---

## 2. 音频管线接入点与处理顺序

### 2.1 接入点

在 `crates/bitaria-session/src/engine.rs` 中，解码器产出的 PCM（无论是预加载缓冲 `pending_pcm` 还是实时解码 `decoder.read_samples`）统一汇入 `active.staged_write_buf`，随后由 `self.sink.write_samples` 写入输出端。

`DspProcessor` 驻留在 `SessionEngine` 内，在样本写入 `staged_write_buf` 之前就地处理：

```text
FfmpegDecodeSession (Q31 i32 stereo interleaved)
        │
        ▼
  [DspProcessor::process_interleaved_i32]  ◀── 绕过开关关闭时 0 拷贝直通
        │  1. Q31 i32 → f64 (÷ 2^31)
        │  2. 前级增益 + 余量衰减 (Preamp + Headroom dB)
        │  3. 10 段参数均衡器 (Direct Form II Transposed Biquad Cascade)
        │  4. 耳机声场交叉馈送 (BS2B, 可选)
        │  5. 左右声道平衡 (Constant-Power / Linear Balance)
        │  6. 防削波软限幅 (Soft-Knee Limiter, 可选)
        │  7. TPDF 抖动与目标位深量化 → Q31 i32
        ▼
  AudioOutputSink (DACLock / WASAPI / CoreAudio / ALSA)
```

### 2.2 采样率切换与状态重置

- 当切歌或采样率变更（如 `44.1 kHz → 96 kHz`）时，`DspProcessor::prepare(sample_rate_hz, target_bits)` 重新计算全部二阶无限冲激响应（Infinite Impulse Response, IIR）双二阶（Biquad）滤波器系数与 BS2B 滤波器系数，并清零延迟线状态。
- 当用户在播放中实时拖动参数均衡器（Parametric Equalizer, PEQ）或切换预设时，通过 `EngineCommand::UpdateDspConfig` 将新配置送入音频线程，仅更新滤波器系数而不清空延迟线，实现平滑无爆音（click-free）过渡；若切换了总开关或滤波拓扑则做平滑重置。

---

## 3. 核心模块规格（0.4.0 第一期 + BS2B）

### 3.1 数据契约（`crates/bitaria-protocol/src/dsp.rs`）

- `DspConfig`：
  - `enabled: bool`：总开关（默认 `false`，保持开箱即用位精确直通）。
  - `active_preset_id: Option<String>`：当前激活预设 ID。
  - `preamp_db: f64`：前级增益，范围 `[-24.0, +12.0]` dB。
  - `headroom_db: f64`：余量衰减，范围 `[-12.0, 0.0]` dB（用于避免 PEQ 正增益导致数字削波）。
  - `balance: f64`：左右声道平衡，范围 `[-1.0, +1.0]`（`0.0` 居中，负值偏左，正值偏右）。
  - `limiter_enabled: bool`：是否启用防削波软限幅（默认 `true`）。
  - `dither_enabled: bool`：是否对 16/24-bit 输出启用三角概率密度函数抖动（Triangular Probability Density Function Dithering, TPDF Dithering，默认 `true`）。
  - `peq_enabled: bool`：PEQ 模块开关。
  - `peq_bands: Vec<PeqBand>`：参数均衡器频段列表（默认 10 段标准倍频程中心频率：`31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000 Hz`，也支持 AutoEQ 导入任意频点数量）。
  - `crossfeed_mode: CrossfeedMode`：`Off` / `Default`（700 Hz, 4.5 dB）/ `ChuMoy`（700 Hz, 6.0 dB）/ `JanMeier`（650 Hz, 9.5 dB）。
- `PeqFilterType`：`Peaking`、`LowShelf`、`HighShelf`、`LowPass`、`HighPass`。
- `DspSignalSummary`（嵌入 `SignalPathSnapshot.dsp`）：
  - `active: bool`：当前是否实际经过 DSP 处理（`false` 即严格位精确直通）。
  - `internal_precision_bits: u8`：内部运算位宽（`64`）。
  - `active_nodes: Vec<String>`：按处理顺序排列的活跃节点说明（例如 `["余量 -3.0 dB", "10 段 PEQ", "BS2B (Chu Moy)", "TPDF 抖动"]`）。

### 3.2 滤波器数学实现（Audio EQ Cookbook）

基于 Robert Bristow-Johnson《Audio EQ Cookbook》双线性变换公式在 `f64` 下计算每个频段的标准化二阶系数 `(b0, b1, b2, a1, a2)`，并使用转置直接 II 型（Direct Form II Transposed）结构执行单样本迭代，兼具数值稳定性与高动态范围。

同时提供纯函数 `compute_frequency_response_db(&DspConfig, freq_hz: f64, sample_rate_hz: u32) -> f64`，供测试验证以及前端绘制精确的 20 Hz–20 kHz 对数频响曲线。

### 3.3 AutoEQ 文本导入解析

支持直接解析 EqualizerAPO / AutoEQ 标准 `.txt` 文本格式：

```text
Preamp: -6.2 dB
Filter 1: ON LSC Fc 105 Hz Gain 5.5 dB Q 0.70
Filter 2: ON PK Fc 210 Hz Gain -2.1 dB Q 1.41
Filter 3: ON HSC Fc 10000 Hz Gain -1.8 dB Q 0.70
```

支持 `PK` / `PEQ`（峰值）、`LSC` / `LS`（低架）、`HSC` / `HS`（高架）、`LP` / `LPQ`（低通）、`HP` / `HPQ`（高通）以及 `OFF` 禁用标记，自动提取 `Preamp` 与所有有效频段。

### 3.4 BS2B 耳机声场交叉馈送

采用 Boris Mikhaylov 的 BS2B（Bauer Stereophonic-to-Binaural）单极点低通交叉馈送与高架补偿拓扑，在立体声左右声道之间按目标截止频率与馈送电平（`fcut` / `feed`）合成自然耳间时间/强度差，缓解头中效应。

### 3.5 TPDF 抖动与防削波限幅

- **软限幅**：对超过 `-0.5 dBFS` 的峰值使用平滑 `tanh` 膝部压缩，确保最终输出严格位于 `[-1.0, +1.0)` 内，防止整数溢出爆音。
- **TPDF 抖动**：使用确定性高速伪随机数生成器（Xorshift64*）在每次量化前生成两个均匀分布随机数之差构成三角分布噪声（幅度 `±1 LSB`），仅在目标有效位深 `< 32` 时注入。

---

## 4. 持久化与 IPC 契约

- **配置持久化**：`dsp_config.json` 与 `dsp_presets.json` 存储在 BitAria 应用数据目录，启动时自动加载并应用到 `SessionController`。
- **Tauri 命令**：
  - `get_dsp_config() -> DspConfig`
  - `set_dsp_config(config: DspConfig) -> DspConfig`
  - `parse_autoeq_text(text: String) -> Result<AutoEqImportResult, String>`
  - `get_dsp_presets() -> Vec<DspPreset>`
  - `save_dsp_preset(preset: DspPreset) -> Vec<DspPreset>`
  - `delete_dsp_preset(id: String) -> Vec<DspPreset>`

---

## 5. 演进路线

- **0.4.0（本次实现）**：`bitaria-dsp` 64 位引擎、位精确直通、10 段 PEQ + SVG 交互频响曲线、AutoEQ `.txt` 导入、前级增益/余量/平衡/防削波限幅/TPDF 抖动、BS2B 耳机交叉馈送、信号路径透出、L2 插件完整配置页 + 播放栏快捷预设弹窗。
- **0.4.x 后续**：ReplayGain 2.0 响度读取与本地曲库批量扫描器、FFT 卷积引擎（`.wav` IR 脉冲响应）、CUE 整轨分轨与 NAS/WebDAV 本地发烧曲库增强。
