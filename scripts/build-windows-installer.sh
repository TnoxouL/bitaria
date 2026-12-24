#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_VERSION="${1:-0.6.0}"
DACLOCK_VERSION="${DACLOCK_VERSION:-0.2.1}"
INCLUDE_NCM_BRIDGE="${INCLUDE_NCM_BRIDGE:-1}"
DEFAULT_DACLOCK_SETUP="${ROOT_DIR}/../daclock/dist/release/DacLock-${DACLOCK_VERSION}-windows-x64-setup.exe"
DACLOCK_SETUP="${DACLOCK_SETUP_BIN:-${DEFAULT_DACLOCK_SETUP}}"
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

rm -rf "${STAGE_DIR}"
mkdir -p "${STAGE_DIR}/daclock" "${RELEASE_DIR}"

cp -f "${ROOT_DIR}/dist/BitAria-Portable/bitaria.exe" "${STAGE_DIR}/bitaria.exe"
if [[ "${INCLUDE_NCM_BRIDGE}" == "1" ]]; then
  mkdir -p "${STAGE_DIR}/bundled-providers/netease" "${STAGE_DIR}/bundled-providers/qqmusic"
  cp -f "${ROOT_DIR}/dist/BitAria-Portable/bundled-providers/netease/bitaria-ncm-bridge.exe" \
    "${STAGE_DIR}/bundled-providers/netease/bitaria-ncm-bridge.exe"
  cat > "${STAGE_DIR}/bundled-providers/netease/manifest.json" <<EOF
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
    "${STAGE_DIR}/bundled-providers/qqmusic/qqmusic-provider.js"
  cat > "${STAGE_DIR}/bundled-providers/qqmusic/manifest.json" <<EOF
{
  "id": "official.provider-qqmusic",
  "provider_id": "qqmusic",
  "name": "BitAria QQ Music Provider Script",
  "version": "${APP_VERSION}",
  "platform": "noarch",
  "entry": "qqmusic-provider.js"
}
EOF
fi
cp -f "${ROOT_DIR}/dist/BitAria-Portable/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt" "${STAGE_DIR}/"
cp -f "${ROOT_DIR}/LICENSE" "${STAGE_DIR}/LICENSE"
cp -f "${DACLOCK_SETUP}" "${STAGE_DIR}/daclock/DacLock-setup.exe"
if [[ -d "${ROOT_DIR}/plugins/skins" ]]; then
  mkdir -p "${STAGE_DIR}/bundled-skins"
  cp -rf "${ROOT_DIR}/plugins/skins/." "${STAGE_DIR}/bundled-skins/"
fi
if [[ -d "${ROOT_DIR}/plugins/features" ]]; then
  mkdir -p "${STAGE_DIR}/bundled-features"
  cp -rf "${ROOT_DIR}/plugins/features/." "${STAGE_DIR}/bundled-features/"
fi

makensis \
  -DAPP_VERSION="${APP_VERSION}" \
  -DDACLOCK_VERSION="${DACLOCK_VERSION:-0.2.1}" \
  -DINCLUDE_NCM_BRIDGE="${INCLUDE_NCM_BRIDGE}" \
  -DSTAGE_DIR="${STAGE_DIR}" \
  -DOUT_FILE="${OUT_EXE}" \
  -DICON_PATH="${ROOT_DIR}/apps/desktop/src-tauri/icons/icon.ico" \
  "${ROOT_DIR}/installer/windows/bitaria.nsi"

ls -lh "${OUT_EXE}"
