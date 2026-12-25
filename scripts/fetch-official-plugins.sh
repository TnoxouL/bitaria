#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_VERSION="${1:-0.6.2}"
PLATFORM="${2:-windows-x64}"
DEST_DIR="${3:?dest dir required}"
PLUGINS_REPO="${BITARIA_OFFICIAL_PLUGINS_REPO:-TnoxouL/bitaria-official-plugins}"
LOCAL_DIST="${BITARIA_OFFICIAL_PLUGINS_DIST:-${ROOT_DIR}/../bitaria-official-plugins/dist/release}"
CACHE_DIR="${ROOT_DIR}/dist/plugin-cache/${PLUGIN_VERSION}"

mkdir -p "${CACHE_DIR}" \
  "${DEST_DIR}/bundled-providers/netease" \
  "${DEST_DIR}/bundled-providers/qqmusic" \
  "${DEST_DIR}/bundled-skins" \
  "${DEST_DIR}/bundled-features"

fetch_zip() {
  local filename="$1"
  local cached="${CACHE_DIR}/${filename}"
  if [[ -f "${LOCAL_DIST}/${filename}" ]]; then
    cp -f "${LOCAL_DIST}/${filename}" "${cached}"
  elif [[ ! -f "${cached}" ]]; then
    local url="https://github.com/${PLUGINS_REPO}/releases/download/v${PLUGIN_VERSION}/${filename}"
    echo "Downloading ${url}..."
    curl -fsSL -o "${cached}" "${url}"
  fi
  echo "${cached}"
}

unzip_to() {
  local zip_path="$1"
  local target_dir="$2"
  rm -rf "${target_dir}"
  mkdir -p "${target_dir}"
  if command -v unzip >/dev/null 2>&1; then
    unzip -qo "${zip_path}" -d "${target_dir}"
  else
    python3 -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" \
      "${zip_path}" "${target_dir}"
  fi
}

NCM_ZIP="$(fetch_zip "bitaria-provider-netease-${PLUGIN_VERSION}-${PLATFORM}.zip")"
unzip_to "${NCM_ZIP}" "${DEST_DIR}/bundled-providers/netease"
if [[ -f "${DEST_DIR}/bundled-providers/netease/bitaria-ncm-bridge" ]]; then
  chmod +x "${DEST_DIR}/bundled-providers/netease/bitaria-ncm-bridge"
fi

QQ_ZIP="$(fetch_zip "bitaria-provider-qqmusic-${PLUGIN_VERSION}.zip")"
unzip_to "${QQ_ZIP}" "${DEST_DIR}/bundled-providers/qqmusic"

for skin in official.abyss-aurora official.kyoto-crimson official.editorial-cream; do
  SKIN_ZIP="$(fetch_zip "bitaria-skin-${skin}-${PLUGIN_VERSION}.zip")"
  unzip_to "${SKIN_ZIP}" "${DEST_DIR}/bundled-skins/${skin}"
done

FEAT_ZIP="$(fetch_zip "bitaria-feature-official.playback-enhancer-${PLUGIN_VERSION}.zip")"
unzip_to "${FEAT_ZIP}" "${DEST_DIR}/bundled-features/official.playback-enhancer"
