#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_VERSION="${1:-0.5.0}"
RAW_ARCH="${MACOS_ARCH:-$(uname -m)}"
ARCH="arm64"
GOARCH="arm64"
RUST_TARGET="aarch64-apple-darwin"
if [[ "${RAW_ARCH}" == "x86_64" ]]; then
  ARCH="x86_64"
  GOARCH="amd64"
  RUST_TARGET="x86_64-apple-darwin"
fi

STAGE_DIR="${ROOT_DIR}/dist/macos-stage"
APP_BUNDLE="${STAGE_DIR}/BitAria.app"
RELEASE_DIR="${ROOT_DIR}/dist/release"
DMG_OUT="${RELEASE_DIR}/BitAria-${APP_VERSION}-macos-${ARCH}.dmg"

mkdir -p "${STAGE_DIR}" "${RELEASE_DIR}"

echo "[1/4] Building macOS Go sidecar (${GOARCH})..."
(
  cd "${ROOT_DIR}/sidecars/bitaria-ncm-bridge"
  GOOS=darwin GOARCH="${GOARCH}" CGO_ENABLED=0 \
    go build -trimpath -ldflags="-s -w" \
    -o "${STAGE_DIR}/bitaria-ncm-bridge" \
    ./cmd/bitaria-ncm-bridge
)

if [[ "${SKIP_FRONTEND_BUILD:-0}" != "1" ]]; then
  echo "[2/4] Building desktop frontend bundle..."
  (
    cd "${ROOT_DIR}/apps/desktop"
    pnpm build
  )
else
  echo "[2/4] Reusing existing desktop frontend bundle..."
fi

echo "[3/4] Building macOS Tauri release binary (${RUST_TARGET})..."
(
  cd "${ROOT_DIR}"
  cargo build \
    --manifest-path "${ROOT_DIR}/apps/desktop/src-tauri/Cargo.toml" \
    --release \
    --features custom-protocol \
    --target "${RUST_TARGET}"
)

BIN_PATH="${ROOT_DIR}/apps/desktop/src-tauri/target/${RUST_TARGET}/release/bitaria"

echo "[4/4] Assembling BitAria.app and .dmg image..."
rm -rf "${APP_BUNDLE}"
mkdir -p \
  "${APP_BUNDLE}/Contents/MacOS" \
  "${APP_BUNDLE}/Contents/Resources/bundled-providers/netease" \
  "${APP_BUNDLE}/Contents/Resources/bundled-providers/qqmusic" \
  "${APP_BUNDLE}/Contents/Resources/bundled-skins" \
  "${APP_BUNDLE}/Contents/Resources/bundled-features"
cp -rf "${ROOT_DIR}/plugins/skins/." "${APP_BUNDLE}/Contents/Resources/bundled-skins/"
cp -rf "${ROOT_DIR}/plugins/features/." "${APP_BUNDLE}/Contents/Resources/bundled-features/"

install -m 755 "${BIN_PATH}" "${APP_BUNDLE}/Contents/MacOS/bitaria"
install -m 755 "${STAGE_DIR}/bitaria-ncm-bridge" \
  "${APP_BUNDLE}/Contents/Resources/bundled-providers/netease/bitaria-ncm-bridge"
cat > "${APP_BUNDLE}/Contents/Resources/bundled-providers/netease/manifest.json" <<EOF
{
  "id": "official.provider-netease",
  "provider_id": "netease",
  "name": "BitAria NetEase Provider Bridge",
  "version": "${APP_VERSION}",
  "platform": "macos-${ARCH}",
  "entry": "bitaria-ncm-bridge"
}
EOF
install -m 644 "${ROOT_DIR}/docs/examples/qqmusic-provider.js" \
  "${APP_BUNDLE}/Contents/Resources/bundled-providers/qqmusic/qqmusic-provider.js"
cat > "${APP_BUNDLE}/Contents/Resources/bundled-providers/qqmusic/manifest.json" <<EOF
{
  "id": "official.provider-qqmusic",
  "provider_id": "qqmusic",
  "name": "BitAria QQ Music Provider Script",
  "version": "${APP_VERSION}",
  "platform": "noarch",
  "entry": "qqmusic-provider.js"
}
EOF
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
  <key>CFBundleDocumentTypes</key>
  <array>
    <dict>
      <key>CFBundleTypeName</key><string>Audio File</string>
      <key>CFBundleTypeRole</key><string>Viewer</string>
      <key>LSHandlerRank</key><string>Alternate</string>
      <key>CFBundleTypeExtensions</key>
      <array>
        <string>flac</string><string>wav</string><string>alac</string>
        <string>m4a</string><string>mp3</string><string>ogg</string>
        <string>ape</string><string>dsf</string><string>ncm</string>
      </array>
    </dict>
  </array>
</dict>
</plist>
EOF

if [[ -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  codesign --force --deep --options runtime --sign "${APPLE_SIGNING_IDENTITY}" "${APP_BUNDLE}"
fi

rm -f "${DMG_OUT}"
hdiutil create -volname "BitAria" -srcfolder "${APP_BUNDLE}" -ov -format UDZO "${DMG_OUT}"
ls -lh "${DMG_OUT}"
