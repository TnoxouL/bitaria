#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_VERSION="${1:-0.1.0-beta.2}"
DACLOCK_BIN="${DACLOCK_WIN_BIN:-${ROOT_DIR}/../daclock/target/x86_64-pc-windows-msvc/release/daclock.exe}"
STAGE_DIR="${ROOT_DIR}/dist/installer-stage"
RELEASE_DIR="${ROOT_DIR}/dist/release"
OUT_EXE="${RELEASE_DIR}/BitAria-${APP_VERSION}-windows-x64-setup.exe"

if [[ ! -f "${ROOT_DIR}/dist/BitAria-Portable/bitaria.exe" ]]; then
  "${ROOT_DIR}/scripts/build-windows.sh"
fi

if [[ ! -f "${DACLOCK_BIN}" ]]; then
  echo "ERROR: daclock.exe not found at ${DACLOCK_BIN}" >&2
  exit 1
fi

rm -rf "${STAGE_DIR}"
mkdir -p "${STAGE_DIR}/daclock" "${RELEASE_DIR}"

cp -f "${ROOT_DIR}/dist/BitAria-Portable/bitaria.exe" "${STAGE_DIR}/bitaria.exe"
cp -f "${ROOT_DIR}/dist/BitAria-Portable/bitaria-ncm-bridge.exe" "${STAGE_DIR}/bitaria-ncm-bridge.exe"
cp -f "${ROOT_DIR}/dist/BitAria-Portable/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt" "${STAGE_DIR}/"
cp -f "${ROOT_DIR}/LICENSE" "${STAGE_DIR}/LICENSE"
cp -f "${DACLOCK_BIN}" "${STAGE_DIR}/daclock/daclock.exe"

makensis \
  -DAPP_VERSION="${APP_VERSION}" \
  -DSTAGE_DIR="${STAGE_DIR}" \
  -DOUT_FILE="${OUT_EXE}" \
  -DICON_PATH="${ROOT_DIR}/apps/desktop/src-tauri/icons/icon.ico" \
  "${ROOT_DIR}/installer/windows/bitaria.nsi"

ls -lh "${OUT_EXE}"
