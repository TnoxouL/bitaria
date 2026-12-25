#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${BITARIA_PORTABLE_DIR:-${ROOT_DIR}/dist/BitAria-Portable}"
FFMPEG_WIN_BIN="${BITARIA_WINDOWS_FFMPEG:-}"
INCLUDE_NCM_BRIDGE="${INCLUDE_NCM_BRIDGE:-1}"
OFFICIAL_PLUGINS_VERSION="${OFFICIAL_PLUGINS_VERSION:-0.6.1}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --out-dir)
      OUT_DIR="$2"
      shift 2
      ;;
    --ffmpeg-bin)
      FFMPEG_WIN_BIN="$2"
      shift 2
      ;;
    *)
      echo "unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

mkdir -p "${OUT_DIR}"
rm -rf "${OUT_DIR}/bundled-providers" "${OUT_DIR}/bundled-skins" "${OUT_DIR}/bundled-features"
rm -f "${OUT_DIR}/bitaria-ncm-bridge.exe"

if [[ "${INCLUDE_NCM_BRIDGE}" == "1" ]]; then
  echo "[1/4] Fetching official L1/L2/L3 plugin bundles (v${OFFICIAL_PLUGINS_VERSION})..."
  "${ROOT_DIR}/scripts/fetch-official-plugins.sh" "${OFFICIAL_PLUGINS_VERSION}" "windows-x64" "${OUT_DIR}"
else
  echo "[1/4] Skipping bundled official plugins (pure local mode)..."
fi

echo "[2/4] Building desktop frontend bundle..."
(
  cd "${ROOT_DIR}/apps/desktop"
  pnpm build
)

echo "[3/4] Cross-compiling Windows Tauri release (bitaria.exe)..."
(
  cd "${ROOT_DIR}"
  cargo xwin build \
    --manifest-path "${ROOT_DIR}/apps/desktop/src-tauri/Cargo.toml" \
    --release \
    --features custom-protocol \
    --target x86_64-pc-windows-msvc
)

cp -f \
  "${ROOT_DIR}/apps/desktop/src-tauri/target/x86_64-pc-windows-msvc/release/bitaria.exe" \
  "${OUT_DIR}/bitaria.exe"

echo "[4/4] Staging LGPL compliance notice and optional ffmpeg.exe..."
cp -f \
  "${ROOT_DIR}/docs/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt" \
  "${OUT_DIR}/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt"

if [[ -n "${FFMPEG_WIN_BIN}" && -f "${FFMPEG_WIN_BIN}" ]]; then
  cp -f "${FFMPEG_WIN_BIN}" "${OUT_DIR}/ffmpeg.exe"
fi

ls -lh "${OUT_DIR}"
