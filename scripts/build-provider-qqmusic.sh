#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_VERSION="${1:-0.5.0}"
OUT_DIR="${ROOT_DIR}/dist/release/providers"
STAGE_DIR="${ROOT_DIR}/dist/provider-stage/qqmusic"
ZIP_OUT="${OUT_DIR}/bitaria-provider-qqmusic-${APP_VERSION}.zip"

rm -rf "${STAGE_DIR}"
mkdir -p "${STAGE_DIR}" "${OUT_DIR}"

cp -f "${ROOT_DIR}/docs/examples/qqmusic-provider.js" "${STAGE_DIR}/qqmusic-provider.js"
cat > "${STAGE_DIR}/manifest.json" <<EOF
{
  "id": "official.provider-qqmusic",
  "provider_id": "qqmusic",
  "name": "BitAria QQ Music Provider Script",
  "version": "${APP_VERSION}",
  "platform": "noarch",
  "entry": "qqmusic-provider.js"
}
EOF

rm -f "${ZIP_OUT}"
(
  cd "${STAGE_DIR}"
  zip -9 -q "${ZIP_OUT}" manifest.json qqmusic-provider.js
)

ls -lh "${ZIP_OUT}"
