<div align="center">

<img src="apps/desktop/public/bitaria-logo.svg" width="120" height="120" alt="BitAria Logo" />

# BitAria

**A Native High-Resolution Desktop Music Workstation with Extensible Visual Architecture**

Built with **Rust + Tauri 2 + React 19 + TypeScript + Tailwind CSS 4**  
Zero WebView Audio Resampling · Native Hardware Sample-Rate Passthrough · Tiered Plugin & Theme Ecosystem

**English** | [简体中文](./README.zh-CN.md)

[![Release](https://img.shields.io/github/v/release/TnoxouL/bitaria?include_prereleases&style=flat-square&color=2563eb)](https://github.com/TnoxouL/bitaria/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981?style=flat-square)](./LICENSE)
[![Rust](https://img.shields.io/badge/Rust-2024%20Edition-ea580c?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Tauri 2](https://img.shields.io/badge/Tauri-2.x-0ea5e9?style=flat-square&logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![React 19](https://img.shields.io/badge/React-19-06b6d4?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20x64%20%7C%20Linux%20%7C%20macOS-64748b?style=flat-square)](#-multi-platform-matrix)

[Screenshots](#-screenshots) · [Quick Install](#-quick-install) · [Features](#-features) · [Architecture](#-architecture) · [Plugin Ecosystem](#-tiered-plugin-ecosystem) · [Roadmap & i18n](#-multi-platform-matrix) · [Build](#-build-from-source)

</div>

---

## 🖼️ Screenshots

<table>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/home-workbench.png" alt="BitAria Home Workbench" />
      <p align="center"><b>Home Workbench</b> — Curated cards, live track search &amp; synced bilingual lyrics</p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/immersive-nowplaying.png" alt="BitAria Immersive Vinyl Player" />
      <p align="center"><b>Immersive Vinyl Stage</b> — Editorial sleeve art, depth-blurred lyrics &amp; 96-band spectrum</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/dsp-equalizer.png" alt="BitAria 64-bit DSP Parametric EQ" />
      <p align="center"><b>64-bit DSP Console</b> — 10-band Parametric EQ, BS2B Crossfeed, ReplayGain 2.0 &amp; TPDF</p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/plugin-store.png" alt="BitAria Tiered Plugin Store" />
      <p align="center"><b>Tiered Plugin Ecosystem</b> — L1 Visual Skins, L2 Feature Plugins &amp; L3 Audio Providers</p>
    </td>
  </tr>
</table>

---

## ✨ Features

### 🎧 Native High-Resolution Audio Engine
- **Zero WebView Resampling**: All decoding and audio output run inside the Rust native backend (Symphonia / FFmpeg), preserving true source sample rates (44.1 kHz – 192 kHz) and bit depths (16 / 24 / 32-bit).
- **Platform-Native Exclusive Passthrough & Seamless Fallback**:
  - **Windows**: Integrates with the **DacLock** user-mode WASAPI Exclusive host over lock-free shared-memory IPC, delivering dynamic hardware sample-rate switching while keeping system audio audible via VB-CABLE; automatically falls back to shared output if unavailable.
  - **Linux**: Native PipeWire dynamic sample-rate negotiation (`default.clock.allowed-rates`) and ALSA `hw` bit-perfect passthrough.
  - **macOS**: Native CoreAudio HAL Hog Mode exclusive output with automatic shared fallback.
- **Async Disk Stream Cache & Instant Seek**: Streams lossless and Hi-Res audio while caching to disk, enabling instant seeking within buffered ranges with visual preload progress.
- **Transparent Quality Detection**: Inspects true track quality tiers and bit depths, distinguishing native lossless/Hi-Res masters from AI-upscaled streams.

### 🎵 Complete Online Library & Local Lossless Management
- **Full Online Experience**: QR login, Daily Recommendations, Personal Roaming (Default / Familiar / Explore / Mood scenes with infinite continuation), Personal Radar, Heartbeat Mode, Unified Search with suggestions, Playlists, Comments, Cloud Drive playback & upload, and Listen Together.
- **Local Lossless Library & Smart Downloads**:
  - Scans `FLAC / NCM / WAV / ALAC / M4A / MP3 / OGG / APE / DSF` folders (automatically including your download directory);
  - Customizable download path (with one-click migration), custom file naming templates, and automatic `lofty` metadata + embedded cover-art tagging.

### 🧩 Tiered Plugin & Theme Ecosystem
- **L1 Visual & Skin Plugins**: Non-invasive appearance and immersive player customization (e.g. official **Material You Monet** dynamic cover theming), cleanly separated from the built-in Vinyl Editorial default shell.
- **L2 Functional Plugins**: Non-invasive playback hooks and utilities (e.g. **Playback Enhancer** for keyword auto-skip & dynamic window title) with host-managed plugin settings.
- **L3 Multi-Provider Audio Plugins**: Independent audio source plugins (official **NetEase Cloud Music** and **QQ Music** providers) with per-provider login, VIP badges, catalog search, and lossless stream resolution.

### 🖥️ Desktop-Grade Polish
- Word-by-word synced lyrics with depth blur, drag-to-select copy, unified 4-state `译/音` toggle, customizable lyric typography, and transparent always-on-top desktop floating lyrics;
- Global customizable hotkeys, Windows SMTC / Linux MPRIS2 / macOS NowPlaying integration, full custom context menus, and stacked bottom toast notifications.

---

## 🏗️ Architecture

```mermaid
flowchart LR
  subgraph UI["Desktop Frontend (Tauri 2 WebView · React 19 + Tailwind CSS 4)"]
    Views["Home / Discover / Playlists / Downloads / Search / Immersive Player"]
    Plugins["Plugin Runtime (L1 Themes · L2 Player Skins · L3 Extensions)"]
    Views <--> Plugins
  end

  subgraph Core["Rust Core Workspace (crates/)"]
    BitAriaCore["bitaria-core (Library · Queue · Downloads · Settings · State)"]
    Session["bitaria-session (Playback Session · Async Disk Cache)"]
    Decoder["bitaria-decoder & bitaria-ncm (Lossless Decode · NCM Decrypt)"]
    Provider["bitaria-provider (JSON-RPC Host · System Keyring)"]
    Output["bitaria-output (Dual-Mode Output · Shared-Memory IPC & Native Backends)"]
  end

  subgraph External["External Services & OS Audio"]
    Sidecar["bitaria-ncm-bridge (Go Sidecar Catalog & Auth Bridge)"]
    Exclusive["Exclusive Passthrough (Windows DacLock / Linux PipeWire·ALSA / macOS CoreAudio)"]
    Shared["System Shared Output Fallback"]
  end

  UI <-->|"Tauri Commands & Events"| BitAriaCore
  BitAriaCore --> Session
  Session --> Decoder
  BitAriaCore <--> Provider
  Provider <-->|"Stdio JSON-RPC"| Sidecar
  Session --> Output
  Output -->|"Exclusive (Preferred)"| Exclusive
  Output -->|"Shared (Automatic Fallback)"| Shared
```

---

## 📦 Quick Install

### Windows x64 (One-Click Offline Installer)
1. Download the latest `BitAria-*-windows-x64-setup.exe` from [GitHub Releases](https://github.com/TnoxouL/bitaria/releases).
2. Run the setup wizard, which bundles:
   - **BitAria Desktop** and its catalog bridge service;
   - **DacLock** Windows dynamic sample-rate audio host (optional retention on uninstall);
   - **VB-CABLE** offline virtual audio driver (instant registry detection; skipped automatically if already installed).

---

## 🌐 Multi-Platform Matrix & Roadmap

Tracked via [Multi-Platform Map (#22)](https://github.com/TnoxouL/bitaria/issues/22) and [Architecture Spec (#25)](https://github.com/TnoxouL/bitaria/issues/25):

| Platform | Installer / Package | Exclusive Passthrough | Media Controls | Credential Vault | Milestone / Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Windows x64** | NSIS `.exe` Installer / Portable `.zip` | WASAPI Exclusive (via DacLock IPC) | Windows SMTC + Global Hotkeys | Windows DPAPI | ✅ Released |
| **Linux x64** | `.deb` / `.rpm` / `.pkg.tar.zst` / `AppImage` | Native PipeWire + ALSA `hw` | D-Bus MPRIS2 | Secret Service (with local fallback) | ✅ Released |
| **macOS** | Source build (`scripts/build-macos.sh`) | Native CoreAudio HAL Hog Mode | NowPlaying + Media Keys | macOS Keychain | ⚠️ No prebuilt binaries (no Mac hardware & CI macOS runner unavailable) |

### Upcoming Roadmap
- **UI Internationalization (i18n — English & 简体中文)**: Full bilingual WebView UI localization (easy to extend in React/TypeScript).
- **Hardware Compatibility Testing**: Expanded testing across spatial audio / Dolby Atmos, multi-channel HDMI/AVR outputs, and diverse USB DACs.

> [!NOTE]
> **Why are there no prebuilt macOS packages?**
>
> We do not own macOS hardware for testing, and GitHub Actions hosted macOS runners repeatedly fail to allocate capacity during automated release builds. Therefore, official GitHub Releases currently publish **Windows** and **Linux** binaries only. The macOS backend and packaging script (`scripts/build-macos.sh`) remain in the repository if you wish to build locally on your own Mac.

> [!IMPORTANT]
> **Limited Test Hardware — Community Testing & PRs Welcome!**
>
> We only have access to a limited set of stereo USB DACs and Windows/Linux test machines. Hardware such as **Dolby Atmos / spatial audio systems, multi-channel AVR/HDMI setups, macOS Apple Silicon DAC rigs, and specialized USB/I2S DACs** cannot all be verified by us alone. Real-world test reports and Pull Requests are warmly welcomed!

---

## 🧩 Tiered Plugin Ecosystem

- **Official Plugins Repository**: [TnoxouL/bitaria-official-plugins](https://github.com/TnoxouL/bitaria-official-plugins)
- **Official Plugin Registry**: [TnoxouL/bitaria-plugins-registry](https://github.com/TnoxouL/bitaria-plugins-registry)
- **Official Plugin Template**: [TnoxouL/bitaria-plugin-template](https://github.com/TnoxouL/bitaria-plugin-template)

---

## 🛠️ Build from Source

```bash
# Run Rust workspace unit & contract tests
cargo test --workspace

# Run Go sidecar tests
(cd sidecars/bitaria-ncm-bridge && go test ./...)

# Build desktop frontend
(cd apps/desktop && pnpm install && pnpm build)

# Cross-build Windows portable & NSIS installer from Linux
./scripts/build-windows.sh
./scripts/build-windows-installer.sh 0.6.2
```

---

## 📚 Documentation & License

- [Cross-Platform Roadmap](./docs/CROSS_PLATFORM_ROADMAP.md) · [Linux Audio Research](./docs/research/linux-audio-passthrough.md) · [macOS Research](./docs/research/macos-coreaudio-and-windowing.md)
- [Domain Glossary](./CONTEXT.md) · [ADRs](./docs/adr/) · [Open-Source Credits](./docs/CREDITS.md)

Released under the [MIT License](./LICENSE). See [docs/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt](./docs/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt) for bundled FFmpeg compliance notices.
