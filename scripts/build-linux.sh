#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_VERSION="${1:-0.1.0-beta.3}"
STAGE_DIR="${ROOT_DIR}/dist/linux-stage"
DEB_DIR="${STAGE_DIR}/deb"
APPDIR="${STAGE_DIR}/BitAria.AppDir"
RELEASE_DIR="${ROOT_DIR}/dist/release"

mkdir -p "${RELEASE_DIR}"

echo "[1/4] Building Linux Go sidecar (bitaria-ncm-bridge)..."
(
  cd "${ROOT_DIR}/sidecars/bitaria-ncm-bridge"
  GOOS=linux GOARCH=amd64 CGO_ENABLED=0 \
    go build -trimpath -ldflags="-s -w" \
    -o "${STAGE_DIR}/bitaria-ncm-bridge" \
    ./cmd/bitaria-ncm-bridge
)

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
  "${DEB_DIR}/usr/share/doc/bitaria"

install -m 755 "${BIN_PATH}" "${DEB_DIR}/usr/bin/bitaria"
install -m 755 "${STAGE_DIR}/bitaria-ncm-bridge" "${DEB_DIR}/usr/bin/bitaria-ncm-bridge"
install -m 644 "${ICON_PNG}" "${DEB_DIR}/usr/share/icons/hicolor/128x128/apps/bitaria.png"
install -m 644 "${ROOT_DIR}/LICENSE" "${DEB_DIR}/usr/share/doc/bitaria/LICENSE"
install -m 644 \
  "${ROOT_DIR}/docs/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt" \
  "${DEB_DIR}/usr/share/doc/bitaria/THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt"

cat > "${DEB_DIR}/usr/share/applications/bitaria.desktop" <<'EOF'
[Desktop Entry]
Name=BitAria
Comment=Hi-Res Lossless Desktop Music Workstation
Exec=/usr/bin/bitaria
Icon=bitaria
Terminal=false
Type=Application
Categories=AudioVideo;Audio;Player;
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
  "${APPDIR}/usr/share/icons/hicolor/128x128/apps"

install -m 755 "${BIN_PATH}" "${APPDIR}/usr/bin/bitaria"
install -m 755 "${STAGE_DIR}/bitaria-ncm-bridge" "${APPDIR}/usr/bin/bitaria-ncm-bridge"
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

if command -v appimagetool >/dev/null 2>&1; then
  APPIMAGE_OUT="${RELEASE_DIR}/BitAria-${APP_VERSION}-x86_64.AppImage"
  ARCH=x86_64 appimagetool "${APPDIR}" "${APPIMAGE_OUT}"
  ls -lh "${DEB_OUT}" "${APPIMAGE_OUT}"
else
  echo "INFO: appimagetool not found; AppDir prepared at ${APPDIR}"
  ls -lh "${DEB_OUT}"
fi
