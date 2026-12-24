#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${BITARIA_PORTABLE_DIR:-${ROOT_DIR}/dist/BitAria-Portable}"
FFMPEG_WIN_BIN="${BITARIA_WINDOWS_FFMPEG:-}"
INCLUDE_NCM_BRIDGE="${INCLUDE_NCM_BRIDGE:-1}"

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

APP_VERSION="${BITARIA_VERSION:-0.5.0}"
rm -rf "${OUT_DIR}/bundled-providers"
rm -f "${OUT_DIR}/bitaria-ncm-bridge.exe"

if [[ "${INCLUDE_NCM_BRIDGE}" == "1" ]]; then
  echo "[1/4] Building Windows bundled external providers (netease, qqmusic)..."
  mkdir -p "${OUT_DIR}/bundled-providers/netease" "${OUT_DIR}/bundled-providers/qqmusic"
  (
    cd "${ROOT_DIR}/sidecars/bitaria-ncm-bridge"
    GOOS=windows GOARCH=amd64 CGO_ENABLED=0 \
      go build -trimpath -ldflags="-s -w" \
      -o "${OUT_DIR}/bundled-providers/netease/bitaria-ncm-bridge.exe" \
      ./cmd/bitaria-ncm-bridge
  )
  cat > "${OUT_DIR}/bundled-providers/netease/manifest.json" <<EOF
{
  "id": "official.provider-netease",
  "provider_id": "netease",
  "name": "BitAria NetEase Provider Bridge",
  "version": "${APP_VERSION}",
  "platform": "windows-x64",
  "entry": "bitaria-ncm-bridge.exe"
}
EOF
  cp -f "${ROOT_DIR}/docs/examples/qqmusic-provider.js" \
    "${OUT_DIR}/bundled-providers/qqmusic/qqmusic-provider.js"
  cat > "${OUT_DIR}/bundled-providers/qqmusic/manifest.json" <<EOF
{
  "id": "official.provider-qqmusic",
  "provider_id": "qqmusic",
  "name": "BitAria QQ Music Provider Script",
  "version": "${APP_VERSION}",
  "platform": "noarch",
  "entry": "qqmusic-provider.js"
}
EOF
else
  echo "[1/4] Skipping bundled external providers (pure local mode)..."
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

echo "[4/4] Staging LGPL compliance notice, bundled L1 skins, and optional ffmpeg.exe..."
rm -rf "${OUT_DIR}/bundled-skins" "${OUT_DIR}/bundled-features"
if [[ -d "${ROOT_DIR}/plugins/skins" ]]; then
  mkdir -p "${OUT_DIR}/bundled-skins"
  cp -rf "${ROOT_DIR}/plugins/skins/." "${OUT_DIR}/bundled-skins/"
fi
if [[ -d "${ROOT_DIR}/plugins/features" ]]; then
  mkdir -p "${OUT_DIR}/bundled-features"
  cp -rf "${ROOT_DIR}/plugins/features/." "${OUT_DIR}/bundled-features/"
fi
cp -f \
  "${ROOT_DIR}/docs/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt" \
  "${OUT_DIR}/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt"

if [[ -n "${FFMPEG_WIN_BIN}" && -f "${FFMPEG_WIN_BIN}" ]]; then
  cp -f "${FFMPEG_WIN_BIN}" "${OUT_DIR}/ffmpeg.exe"
fi

ls -lh "${OUT_DIR}"
