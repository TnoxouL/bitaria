#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_VERSION="${1:-0.5.0}"
STAGE_DIR="${ROOT_DIR}/dist/linux-stage"
DEB_DIR="${STAGE_DIR}/deb"
APPDIR="${STAGE_DIR}/BitAria.AppDir"
BUNDLED_DIR="${STAGE_DIR}/bundled-providers"
RELEASE_DIR="${ROOT_DIR}/dist/release"

mkdir -p "${RELEASE_DIR}" "${BUNDLED_DIR}/netease" "${BUNDLED_DIR}/qqmusic"

echo "[1/4] Building Linux bundled external providers (netease, qqmusic)..."
(
  cd "${ROOT_DIR}/sidecars/bitaria-ncm-bridge"
  GOOS=linux GOARCH=amd64 CGO_ENABLED=0 \
    go build -trimpath -ldflags="-s -w" \
    -o "${BUNDLED_DIR}/netease/bitaria-ncm-bridge" \
    ./cmd/bitaria-ncm-bridge
)
cat > "${BUNDLED_DIR}/netease/manifest.json" <<EOF
{
  "id": "official.provider-netease",
  "provider_id": "netease",
  "name": "BitAria NetEase Provider Bridge",
  "version": "${APP_VERSION}",
  "platform": "linux-x64",
  "entry": "bitaria-ncm-bridge"
}
EOF
cp -f "${ROOT_DIR}/docs/examples/qqmusic-provider.js" \
  "${BUNDLED_DIR}/qqmusic/qqmusic-provider.js"
cat > "${BUNDLED_DIR}/qqmusic/manifest.json" <<EOF
{
  "id": "official.provider-qqmusic",
  "provider_id": "qqmusic",
  "name": "BitAria QQ Music Provider Script",
  "version": "${APP_VERSION}",
  "platform": "noarch",
  "entry": "qqmusic-provider.js"
}
EOF

echo "[2/4] Building desktop frontend bundle..."
(
  cd "${ROOT_DIR}/apps/desktop"
  pnpm build
)

echo "[3/4] Building Linux Tauri release binary (bitaria)..."
(
  cd "${ROOT_DIR}"
  cargo build \
    --manifest-path "${ROOT_DIR}/apps/desktop/src-tauri/Cargo.toml" \
    --release \
    --features custom-protocol
)

BIN_PATH="${ROOT_DIR}/apps/desktop/src-tauri/target/release/bitaria"
ICON_PNG="${ROOT_DIR}/apps/desktop/src-tauri/icons/128x128.png"

echo "[4/4] Packaging .deb and AppDir/AppImage (excluding host libasound & libpipewire)..."
rm -rf "${DEB_DIR}" "${APPDIR}"
mkdir -p \
  "${DEB_DIR}/DEBIAN" \
  "${DEB_DIR}/usr/bin" \
  "${DEB_DIR}/usr/share/applications" \
  "${DEB_DIR}/usr/share/icons/hicolor/128x128/apps" \
  "${DEB_DIR}/usr/share/doc/bitaria" \
  "${DEB_DIR}/usr/share/bitaria/bundled-providers/netease" \
  "${DEB_DIR}/usr/share/bitaria/bundled-providers/qqmusic" \
  "${DEB_DIR}/usr/share/bitaria/bundled-skins" \
  "${DEB_DIR}/usr/share/bitaria/bundled-features"

install -m 755 "${BIN_PATH}" "${DEB_DIR}/usr/bin/bitaria"
install -m 755 "${BUNDLED_DIR}/netease/bitaria-ncm-bridge" \
  "${DEB_DIR}/usr/share/bitaria/bundled-providers/netease/bitaria-ncm-bridge"
install -m 644 "${BUNDLED_DIR}/netease/manifest.json" \
  "${DEB_DIR}/usr/share/bitaria/bundled-providers/netease/manifest.json"
install -m 644 "${BUNDLED_DIR}/qqmusic/qqmusic-provider.js" \
  "${DEB_DIR}/usr/share/bitaria/bundled-providers/qqmusic/qqmusic-provider.js"
install -m 644 "${BUNDLED_DIR}/qqmusic/manifest.json" \
  "${DEB_DIR}/usr/share/bitaria/bundled-providers/qqmusic/manifest.json"
cp -rf "${ROOT_DIR}/plugins/skins/." "${DEB_DIR}/usr/share/bitaria/bundled-skins/"
cp -rf "${ROOT_DIR}/plugins/features/." "${DEB_DIR}/usr/share/bitaria/bundled-features/"
install -m 644 "${ICON_PNG}" "${DEB_DIR}/usr/share/icons/hicolor/128x128/apps/bitaria.png"
install -m 644 "${ROOT_DIR}/LICENSE" "${DEB_DIR}/usr/share/doc/bitaria/LICENSE"
install -m 644 \
  "${ROOT_DIR}/docs/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt" \
  "${DEB_DIR}/usr/share/doc/bitaria/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt"

cat > "${DEB_DIR}/usr/share/applications/bitaria.desktop" <<'EOF'
[Desktop Entry]
Name=BitAria
Comment=Hi-Res Lossless Desktop Music Workstation
Exec=/usr/bin/bitaria %U
Icon=bitaria
Terminal=false
Type=Application
Categories=AudioVideo;Audio;Player;
MimeType=audio/flac;audio/mpeg;audio/wav;audio/x-wav;audio/mp4;audio/ogg;audio/x-ape;
StartupWMClass=bitaria
EOF

cat > "${DEB_DIR}/DEBIAN/control" <<EOF
Package: bitaria
Version: ${APP_VERSION}
Section: sound
Priority: optional
Architecture: amd64
Depends: libasound2 | libasound2t64, libwebkit2gtk-4.1-0, libgtk-3-0
Maintainer: BitAria Contributors <maintainers@bitaria.dev>
Description: Hi-Res Lossless Desktop Music Workstation
 Native Rust lossless audio player with PipeWire/ALSA passthrough,
 MPRIS2 media control, and L1/L2/L3 plugin ecosystem.
EOF

DEB_OUT="${RELEASE_DIR}/bitaria_${APP_VERSION}_amd64.deb"
dpkg-deb --build --root-owner-group "${DEB_DIR}" "${DEB_OUT}"

mkdir -p \
  "${APPDIR}/usr/bin" \
  "${APPDIR}/usr/share/applications" \
  "${APPDIR}/usr/share/icons/hicolor/128x128/apps" \
  "${APPDIR}/usr/share/bitaria/bundled-providers/netease" \
  "${APPDIR}/usr/share/bitaria/bundled-providers/qqmusic" \
  "${APPDIR}/usr/share/bitaria/bundled-skins" \
  "${APPDIR}/usr/share/bitaria/bundled-features"

install -m 755 "${BIN_PATH}" "${APPDIR}/usr/bin/bitaria"
install -m 755 "${BUNDLED_DIR}/netease/bitaria-ncm-bridge" \
  "${APPDIR}/usr/share/bitaria/bundled-providers/netease/bitaria-ncm-bridge"
install -m 644 "${BUNDLED_DIR}/netease/manifest.json" \
  "${APPDIR}/usr/share/bitaria/bundled-providers/netease/manifest.json"
install -m 644 "${BUNDLED_DIR}/qqmusic/qqmusic-provider.js" \
  "${APPDIR}/usr/share/bitaria/bundled-providers/qqmusic/qqmusic-provider.js"
install -m 644 "${BUNDLED_DIR}/qqmusic/manifest.json" \
  "${APPDIR}/usr/share/bitaria/bundled-providers/qqmusic/manifest.json"
cp -rf "${ROOT_DIR}/plugins/skins/." "${APPDIR}/usr/share/bitaria/bundled-skins/"
cp -rf "${ROOT_DIR}/plugins/features/." "${APPDIR}/usr/share/bitaria/bundled-features/"
install -m 644 "${ICON_PNG}" "${APPDIR}/bitaria.png"
install -m 644 "${ICON_PNG}" "${APPDIR}/usr/share/icons/hicolor/128x128/apps/bitaria.png"
install -m 644 "${DEB_DIR}/usr/share/applications/bitaria.desktop" "${APPDIR}/bitaria.desktop"

cat > "${APPDIR}/AppRun" <<'EOF'
#!/usr/bin/env bash
HERE="$(dirname "$(readlink -f "${0}")")"
export PATH="${HERE}/usr/bin:${PATH}"
exec "${HERE}/usr/bin/bitaria" "$@"
EOF
chmod +x "${APPDIR}/AppRun"

if command -v nfpm >/dev/null 2>&1; then
  PKG_VER="${APP_VERSION//-/_}"
  NFPM_CFG="${STAGE_DIR}/nfpm.yaml"
  cat > "${NFPM_CFG}" <<EOF
name: bitaria
arch: amd64
platform: linux
version: "${PKG_VER}"
release: "1"
section: sound
priority: optional
maintainer: BitAria Contributors <maintainers@bitaria.dev>
description: Hi-Res Lossless Desktop Music Workstation
homepage: https://github.com/TnoxouL/bitaria
license: MIT
contents:
  - src: ${BIN_PATH}
    dst: /usr/bin/bitaria
    file_info:
      mode: 0755
  - src: ${BUNDLED_DIR}/netease/bitaria-ncm-bridge
    dst: /usr/share/bitaria/bundled-providers/netease/bitaria-ncm-bridge
    file_info:
      mode: 0755
  - src: ${BUNDLED_DIR}/netease/manifest.json
    dst: /usr/share/bitaria/bundled-providers/netease/manifest.json
    file_info:
      mode: 0644
  - src: ${BUNDLED_DIR}/qqmusic/qqmusic-provider.js
    dst: /usr/share/bitaria/bundled-providers/qqmusic/qqmusic-provider.js
    file_info:
      mode: 0644
  - src: ${BUNDLED_DIR}/qqmusic/manifest.json
    dst: /usr/share/bitaria/bundled-providers/qqmusic/manifest.json
    file_info:
      mode: 0644
  - src: ${ROOT_DIR}/plugins/skins
    dst: /usr/share/bitaria/bundled-skins
    type: tree
    file_info:
      mode: 0644
  - src: ${ROOT_DIR}/plugins/features
    dst: /usr/share/bitaria/bundled-features
    type: tree
    file_info:
      mode: 0644
  - src: ${ICON_PNG}
    dst: /usr/share/icons/hicolor/128x128/apps/bitaria.png
    file_info:
      mode: 0644
  - src: ${DEB_DIR}/usr/share/applications/bitaria.desktop
    dst: /usr/share/applications/bitaria.desktop
    file_info:
      mode: 0644
  - src: ${ROOT_DIR}/LICENSE
    dst: /usr/share/doc/bitaria/LICENSE
    file_info:
      mode: 0644
  - src: ${ROOT_DIR}/docs/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt
    dst: /usr/share/doc/bitaria/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt
    file_info:
      mode: 0644
overrides:
  rpm:
    depends:
      - alsa-lib
      - webkit2gtk4.1
      - gtk3
  archlinux:
    depends:
      - alsa-lib
      - webkit2gtk-4.1
      - gtk3
EOF
  RPM_OUT="${RELEASE_DIR}/bitaria-${APP_VERSION}-x86_64.rpm"
  ARCH_OUT="${RELEASE_DIR}/bitaria-${APP_VERSION}-x86_64.pkg.tar.zst"
  nfpm pkg --config "${NFPM_CFG}" --packager rpm --target "${RPM_OUT}"
  nfpm pkg --config "${NFPM_CFG}" --packager archlinux --target "${ARCH_OUT}"
else
  echo "INFO: nfpm not found; skipping .rpm and Arch .pkg.tar.zst packaging"
fi

if command -v appimagetool >/dev/null 2>&1; then
  APPIMAGE_OUT="${RELEASE_DIR}/BitAria-${APP_VERSION}-x86_64.AppImage"
  APPIMAGE_EXTRACT_AND_RUN=1 ARCH=x86_64 appimagetool "${APPDIR}" "${APPIMAGE_OUT}"
else
  echo "INFO: appimagetool not found; AppDir prepared at ${APPDIR}"
fi

ls -lh "${RELEASE_DIR}"
