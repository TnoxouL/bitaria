#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="${1:-0.5.0}"
TARGET="${2:-windows-x64}"
OUT_DIR="${ROOT_DIR}/dist/release/providers"
STAGE_DIR="${ROOT_DIR}/dist/provider-netease-stage"

case "${TARGET}" in
  windows-x64)
    GOOS_VAL="windows"
    GOARCH_VAL="amd64"
    BIN_NAME="bitaria-ncm-bridge.exe"
    ;;
  linux-x64)
    GOOS_VAL="linux"
    GOARCH_VAL="amd64"
    BIN_NAME="bitaria-ncm-bridge"
    ;;
  macos-arm64)
    GOOS_VAL="darwin"
    GOARCH_VAL="arm64"
    BIN_NAME="bitaria-ncm-bridge"
    ;;
  *)
    echo "Unsupported target: ${TARGET} (use windows-x64 | linux-x64 | macos-arm64)" >&2
    exit 1
    ;;
esac

rm -rf "${STAGE_DIR}"
mkdir -p "${STAGE_DIR}" "${OUT_DIR}"

(
  cd "${ROOT_DIR}/sidecars/bitaria-ncm-bridge"
  CGO_ENABLED=0 GOOS="${GOOS_VAL}" GOARCH="${GOARCH_VAL}" \
    go build -trimpath -ldflags="-s -w" -o "${STAGE_DIR}/${BIN_NAME}" ./cmd/bitaria-ncm-bridge
)

cat > "${STAGE_DIR}/manifest.json" <<EOF
{
  "id": "official.provider-netease",
  "provider_id": "netease",
  "name": "网易云音乐",
  "version": "${VERSION}",
  "target": "${TARGET}",
  "entry": "${BIN_NAME}",
  "capabilities": {
    "daily_signin": true,
    "cloud_drive": true,
    "heartbeat_mode": true,
    "personal_roaming": true,
    "listen_together": true,
    "comments": true,
    "qr_login": true
  }
}
EOF

if [[ "${GOOS_VAL}" == "windows" ]]; then
  ARCHIVE="${OUT_DIR}/bitaria-provider-netease-${VERSION}-${TARGET}.zip"
  (cd "${STAGE_DIR}" && zip -q -r "${ARCHIVE}" "${BIN_NAME}" manifest.json)
else
  ARCHIVE="${OUT_DIR}/bitaria-provider-netease-${VERSION}-${TARGET}.tar.gz"
  tar -czf "${ARCHIVE}" -C "${STAGE_DIR}" "${BIN_NAME}" manifest.json
fi

ls -lh "${ARCHIVE}"
