#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_VERSION="${1:-0.6.1}"
OFFICIAL_PLUGINS_VERSION="${OFFICIAL_PLUGINS_VERSION:-0.6.1}"
RAW_ARCH="${MACOS_ARCH:-$(uname -m)}"
ARCH="arm64"
RUST_TARGET="aarch64-apple-darwin"
if [[ "${RAW_ARCH}" == "x86_64" ]]; then
  ARCH="x86_64"
  RUST_TARGET="x86_64-apple-darwin"
fi

STAGE_DIR="${ROOT_DIR}/dist/macos-stage"
APP_BUNDLE="${STAGE_DIR}/BitAria.app"
RELEASE_DIR="${ROOT_DIR}/dist/release"
DMG_OUT="${RELEASE_DIR}/BitAria-${APP_VERSION}-macos-${ARCH}.dmg"

mkdir -p "${STAGE_DIR}" "${RELEASE_DIR}"

if [[ "${SKIP_FRONTEND_BUILD:-0}" != "1" ]]; then
  echo "[1/3] Building desktop frontend bundle..."
  (
    cd "${ROOT_DIR}/apps/desktop"
    pnpm build
  )
else
  echo "[1/3] Reusing existing desktop frontend bundle..."
fi

echo "[2/3] Building macOS Tauri release binary (${RUST_TARGET})..."
(
  cd "${ROOT_DIR}"
  cargo build \
    --manifest-path "${ROOT_DIR}/apps/desktop/src-tauri/Cargo.toml" \
    --release \
    --features custom-protocol \
    --target "${RUST_TARGET}"
)

BIN_PATH="${ROOT_DIR}/apps/desktop/src-tauri/target/${RUST_TARGET}/release/bitaria"

echo "[3/3] Assembling BitAria.app with official plugins (v${OFFICIAL_PLUGINS_VERSION}) and .dmg..."
rm -rf "${APP_BUNDLE}"
mkdir -p "${APP_BUNDLE}/Contents/MacOS" "${APP_BUNDLE}/Contents/Resources"

install -m 755 "${BIN_PATH}" "${APP_BUNDLE}/Contents/MacOS/bitaria"
"${ROOT_DIR}/scripts/fetch-official-plugins.sh" \
  "${OFFICIAL_PLUGINS_VERSION}" \
  "macos-${ARCH}" \
  "${APP_BUNDLE}/Contents/Resources"
install -m 644 "${ROOT_DIR}/apps/desktop/src-tauri/icons/128x128.png" "${APP_BUNDLE}/Contents/Resources/icon.png"
install -m 644 "${ROOT_DIR}/LICENSE" "${APP_BUNDLE}/Contents/Resources/LICENSE"

ICONSET_DIR="${STAGE_DIR}/AppIcon.iconset"
rm -rf "${ICONSET_DIR}"
mkdir -p "${ICONSET_DIR}"
SRC_ICON="${ROOT_DIR}/apps/desktop/src-tauri/icons/128x128.png"
for sz in 16 32 64 128 256 512; do
  sips -z "${sz}" "${sz}" "${SRC_ICON}" --out "${ICONSET_DIR}/icon_${sz}x${sz}.png" >/dev/null 2>&1 || true
  sz2=$((sz * 2))
  sips -z "${sz2}" "${sz2}" "${SRC_ICON}" --out "${ICONSET_DIR}/icon_${sz}x${sz}@2x.png" >/dev/null 2>&1 || true
done
iconutil -c icns "${ICONSET_DIR}" -o "${APP_BUNDLE}/Contents/Resources/AppIcon.icns" || true

cat > "${APP_BUNDLE}/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>BitAria</string>
  <key>CFBundleDisplayName</key><string>BitAria</string>
  <key>CFBundleIdentifier</key><string>io.bitaria.desktop</string>
  <key>CFBundleVersion</key><string>${APP_VERSION}</string>
  <key>CFBundleShortVersionString</key><string>${APP_VERSION}</string>
  <key>CFBundleExecutable</key><string>bitaria</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
EOF

if [[ -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  codesign --force --deep --options runtime --sign "${APPLE_SIGNING_IDENTITY}" "${APP_BUNDLE}"
fi

rm -f "${DMG_OUT}"
hdiutil create -volname "BitAria" -srcfolder "${APP_BUNDLE}" -ov -format UDZO "${DMG_OUT}"
ls -lh "${DMG_OUT}"
