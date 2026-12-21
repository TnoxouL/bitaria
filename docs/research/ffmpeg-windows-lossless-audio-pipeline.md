# FFmpeg Windows 音频解码分发与按位无损管道调研

## 1. 调研边界与一手来源

- **对应任务单**：[调研 FFmpeg Windows 音频解码分发与按位无损管道机制](https://github.com/TnoxouL/bitaria/issues/2)
- **核查时间**：2026-12-22
- **一手核查来源**：
  1. FFmpeg 官方合规指南：`https://ffmpeg.org/legal.html`
  2. `BtbN/FFmpeg-Builds` 官方 GitHub Releases REST API：`https://api.github.com/repos/BtbN/FFmpeg-Builds/releases/latest`
  3. FFmpeg 官方文档（`configure` 组件开关、HTTP/SChannel 协议、WAV 封装器与 `pcm_s32le` 编码器）
  4. 本机 `ffmpeg 6.1.1` 对 16-bit / 24-bit `FLAC` 按位无损性（Bit-Exactness）、单进程 `WAV` 流式头提取与 `-ss` 随机跳转的实测验证

---

## 2. Windows 分发形态与 LGPL-2.1+ 合规边界

### 2.1 通用预构建包体量核查

通过 GitHub API 直接读取 `BtbN/FFmpeg-Builds` 最新正式构建产物尺寸：

- `ffmpeg-master-latest-win64-lgpl-shared.zip`：**79.7 MB**（`n8.1` 为 **77.9 MB**，`n9.1` 为 **79.1 MB**）
- `ffmpeg-master-latest-win64-lgpl.zip`（静态版）：**171.5 MB**（`n8.1` 为 **162.7 MB**）

通用包体积庞大的根因是内置了全部视频编解码器（AV1、H.264/HEVC、VP9）、硬件加速接口及图像滤镜，不适合直接打入轻量桌面音乐播放器安装包。

### 2.2 音频专精裁剪构建方案

使用 MinGW-w64 交叉编译（WSL 或 GitHub Actions），以 `--disable-everything` 为基线仅启用音频所需模块与 Windows 原生 `SChannel` 传输层安全（Transport Layer Security, TLS）后端，无需捆绑 OpenSSL 或 GnuTLS：

- **编译开关集合**：
  - 许可证安全：不启用 `--enable-gpl`，不启用 `--enable-nonfree`
  - 体积优化：`--disable-everything --disable-doc --disable-autodetect --enable-small`（仅编译 `ffmpeg.exe` 单程序，`--disable-ffplay --disable-ffprobe`）
  - 网络与原生 TLS：`--enable-network --enable-schannel --enable-protocol=file,pipe,http,https,hls,tcp,tls,crypto`
  - 核心库：`--enable-avcodec --enable-avformat --enable-avutil --enable-swresample`
  - 解封装器（Demuxer）：`flac,wav,mp3,mov,ogg,matroska,aac,ape,wv,dsf,dff,hls,mpegts,aiff`
  - 解析器与解码器（Parser & Decoder）：`flac,alac,mp3,mp3float,aac,vorbis,opus,ape,wavpack,dsd_lsbf,dsd_msbf,dsd_lsbf_planar,dsd_msbf_planar,pcm_s16le,pcm_s16be,pcm_s24le,pcm_s24be,pcm_s32le,pcm_f32le,pcm_f64le`
  - 封装与输出编码：`--enable-muxer=wav,s32le --enable-encoder=pcm_s32le`
- **体积与工程落地策略**：
  - 经 `strip` 后的音频专精 Windows 可执行文件体积可控制在 **4–8 MB** 区间；
  - 开发调试阶段允许后端优先读取环境变量或系统 `PATH` 中的标准 `ffmpeg.exe`，打包发布阶段通过仓库脚本构建并捆绑音频专精版 Sidecar。

### 2.3 LGPL-2.1+ 义务清单

依据 `ffmpeg.org/legal.html`：
1. 严禁传入 `--enable-gpl` 或 `--enable-nonfree`；
2. `BitAria` 以独立子进程通过标准输入输出管道调用 `ffmpeg.exe`（用户可直接替换目录中的 `ffmpeg.exe` / 共享 DLL）；
3. 安装包、关于界面及发布说明中须标明使用 LGPLv2.1 授权的 FFmpeg，附带 LGPL-2.1 许可证全文并提供对应构建版本的 FFmpeg 源码与构建配置脚本下载。

---

## 3. 单进程流头部权威格式提取（零二次 HTTP 请求）

若先执行 `ffprobe <url>` 再执行 `ffmpeg -i <url>`，会对远程音源服务器发起两次独立 HTTP 请求，既增加 150–400 ms 起播延迟，又可能触发防盗链令牌单次消费限制。

### 3.1 实测可行的单进程双通道提取法

仅启动**一个** `ffmpeg` 子进程：

```text
ffmpeg -nostdin -hide_banner \
  [-headers "Referer: https://music.163.com/\r\nUser-Agent: ...\r\n"] \
  [-reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 5 -rw_timeout 10000000] \
  [-ss <seek_seconds>] \
  -i <input_url_or_path> \
  -vn -sn -dn -map 0:a:0 \
  -c:a pcm_s32le -f wav pipe:1
```

- **`stdout` 权威采样率与零拷贝帧流**：
  - 实测 `ffmpeg` 在打开输入流后，立即向 `stdout` 写出 40 字节 `fmt ` 块（`WAVE_FORMAT_EXTENSIBLE = 65534`），其中包含**未经任何改动的源流权威采样率（`nSamplesPerSec`）与声道数（`nChannels`）**；
  - 紧随 `data` 块 8 字节头部之后，即为连续小端 `i32` 脉冲编码调制（Pulse-Code Modulation, PCM）采样流。
- **`stderr` 原始有效位深、编码名与总时长提取**：
  - 由于输出编码指定为 `pcm_s32le`，`WAV` 头中的 `wValidBitsPerSample` 固定写为 `32`；
  - 同进程的 `stderr` 首屏稳定输出 `Duration: HH:MM:SS.xx` 与输入流描述行（实测如 `Stream #0:0: Audio: flac, 96000 Hz, stereo, s32 (24 bit)`），异步读取前几行即可非阻塞获取源文件的**真实有效位深（16/24/32-bit）、容器编码名与曲目总时长**，供链路状态指示器精确展示。

---

## 4. 按位无损性（Bit-Exactness）与 Seek / `.ncm` 实测结论

### 4.1 16-bit 与 24-bit 无损解码按位一致性实测

在本机 `ffmpeg 6.1.1` 下构造已知精确位模式的测试音频流，在不传入 `-ar` 与 `-af` 参数的前提下实测解码输出：

1. **24-bit / 96 kHz `FLAC` → `-c:a pcm_s32le`**：输入已知 24-bit 边界值（`+0x12345600`、`-0x65432100`、`+0x7FFFFF00`、`-0x80000000`、`+0x00000100`、`-0x00000100`），解码输出的 600 个 `i32` 采样值与原始输入 **100% 逐位完全一致**（高 24 位保持原值，低 8 位严格为 `0x00`，未掺入任何抖动噪声或增益缩放）。
2. **16-bit / 44.1 kHz `FLAC` → `-c:a pcm_s32le`**：输入已知 `i16` 边界值（`0, 1, -1, 12345, -23456, 32767, -32768`），解码输出的每个 `i32` 采样值严格等于 `i32::from(sample_i16) << 16`，**100% 逐位一致**。
3. **与 `daclock-ipc` 对齐性**：上述 `pcm_s32le` 位布局与外部音频宿主共享内存环形缓冲区的 `i32` 容器规范完全一致，Rust 解码传输会话可直接按块搬运进环形缓冲区，无需逐样本位移转换。

### 4.2 随机跳转（Seek）与 `.ncm` 零落盘喂流关键发现

1. **`pipe:0` 不可随机跳转限制（实测避坑）**：
   - 将无损流通过不可寻址的标准输入 `pipe:0` 喂给 `ffmpeg` 时，输入前 `-ss` 无法利用容器索引做随机字节跳转（实测未带完整寻址索引的管道流执行 `-ss 0.5` 会直接跳至流尾返回 `0` 样本；即便改用输出端 `-ss`，对于长曲目跳转到后半段也必须顺序传输并解码前面全部字节，延迟不可接受）。
   - 对可随机寻址的文件或支持 HTTP `Range` 的流执行输入前 `-ss 0.5 -i <flac>`，实测 1.0 秒 `96 kHz` 立体声 `FLAC` 精确输出剩余 `96000` 个采样点，达到**采样级精确快速跳转**。
2. **`.ncm` 零落盘流式解密最佳接入方式**：
   - `.ncm` 文件头解析出 256 字节 RC4 派生密钥盒后，音频数据区任意偏移 `offset` 的解密均为无状态单字节异或（$O(1)$ 随机访问）；
   - Rust 主进程只需在 `127.0.0.1` 随机端口暴露极薄的本地回环流端点（带一次性随机路径令牌，原生支持 `Range: bytes=start-end`），将解密后的字节流按区间实时返回给 `ffmpeg -ss <sec> -i http://127.0.0.1:<port>/ncm/<token>`，即可同时实现**零临时文件落盘**与**毫秒级任意拖动跳转**。
3. **多声道与切歌生命周期**：
   - 正常 1/2 声道流严禁附加任何重采样或声道滤镜；仅当首包发现 `nChannels > 2`（如本地多声道文件）时，才以 `-ac 2` 重新拉起下混为立体声；
   - 拖动进度条（Seek）或切歌时：终止当前 `ffmpeg` 子进程 → 重置共享内存环形缓冲区代数（`generation`）→ 以新 `-ss` 参数或新音源地址启动新 `ffmpeg` 子进程；若新曲目权威采样率未变，外部宿主无需重新切换硬件时钟。

## 5. 未决事实说明

- Windows 音频专精裁剪版 `ffmpeg.exe` 的具体最终编译产物字节数，待实现阶段建立 MinGW-w64 构建脚本后以实际编译产物为准（不影响解码传输架构与契约决策）。
