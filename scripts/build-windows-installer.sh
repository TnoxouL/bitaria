#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_VERSION="${1:-0.1.0-beta.3}"
DACLOCK_VERSION="${DACLOCK_VERSION:-0.2.0}"
DEFAULT_DACLOCK_SETUP="${ROOT_DIR}/../daclock/dist/release/DacLock-${DACLOCK_VERSION}-windows-x64-setup-lite.exe"
DACLOCK_SETUP="${DACLOCK_SETUP_BIN:-${DEFAULT_DACLOCK_SETUP}}"
VBCABLE_ZIP="${VBCABLE_ZIP_PATH:-${ROOT_DIR}/dist/vendor-cache/VBCABLE_Driver_Pack45.zip}"
STAGE_DIR="${ROOT_DIR}/dist/installer-stage"
RELEASE_DIR="${ROOT_DIR}/dist/release"
OUT_EXE="${RELEASE_DIR}/BitAria-${APP_VERSION}-windows-x64-setup.exe"

if [[ ! -f "${ROOT_DIR}/dist/BitAria-Portable/bitaria.exe" ]]; then
  "${ROOT_DIR}/scripts/build-windows.sh"
fi

if [[ ! -f "${DACLOCK_SETUP}" ]]; then
  echo "ERROR: DacLock installer not found at ${DACLOCK_SETUP}" >&2
  exit 1
fi

if [[ ! -f "${VBCABLE_ZIP}" ]]; then
  mkdir -p "$(dirname "${VBCABLE_ZIP}")"
  curl -fSL -C - --max-time 120 -o "${VBCABLE_ZIP}" \
    "https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack45.zip"
fi

rm -rf "${STAGE_DIR}"
mkdir -p "${STAGE_DIR}/daclock" "${STAGE_DIR}/drivers/vbcable" "${RELEASE_DIR}"

cp -f "${ROOT_DIR}/dist/BitAria-Portable/bitaria.exe" "${STAGE_DIR}/bitaria.exe"
cp -f "${ROOT_DIR}/dist/BitAria-Portable/bitaria-ncm-bridge.exe" "${STAGE_DIR}/bitaria-ncm-bridge.exe"
cp -f "${ROOT_DIR}/dist/BitAria-Portable/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt" "${STAGE_DIR}/"
cp -f "${ROOT_DIR}/LICENSE" "${STAGE_DIR}/LICENSE"
cp -f "${DACLOCK_SETUP}" "${STAGE_DIR}/daclock/DacLock-setup.exe"
unzip -oq "${VBCABLE_ZIP}" -d "${STAGE_DIR}/drivers/vbcable"

makensis \
  -DAPP_VERSION="${APP_VERSION}" \
  -DDACLOCK_VERSION="${DACLOCK_VERSION:-0.2.0}" \
  -DSTAGE_DIR="${STAGE_DIR}" \
  -DOUT_FILE="${OUT_EXE}" \
  -DICON_PATH="${ROOT_DIR}/apps/desktop/src-tauri/icons/icon.ico" \
  "${ROOT_DIR}/installer/windows/bitaria.nsi"

ls -lh "${OUT_EXE}"
