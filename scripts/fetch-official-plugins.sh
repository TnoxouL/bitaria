#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_VERSION="${1:-1.0.0}"
PLATFORM="${2:-windows-x64}"
DEST_DIR="${3:?dest dir required}"
PLUGINS_REPO="${BITARIA_OFFICIAL_PLUGINS_REPO:-TnoxouL/bitaria-official-plugins}"
LOCAL_DIST="${BITARIA_OFFICIAL_PLUGINS_DIST:-${ROOT_DIR}/../bitaria-official-plugins/dist/release}"
NETEASE_VER="${BITARIA_NETEASE_PLUGIN_VERSION:-1.1.0}"
QQ_VER="${BITARIA_QQ_PLUGIN_VERSION:-1.0.0}"
ENHANCER_VER="${BITARIA_ENHANCER_PLUGIN_VERSION:-1.0.0}"
CACHE_DIR="${ROOT_DIR}/dist/plugin-cache/independent"

mkdir -p "${CACHE_DIR}" \
  "${DEST_DIR}/bundled-providers/netease" \
  "${DEST_DIR}/bundled-providers/qqmusic" \
  "${DEST_DIR}/bundled-skins" \
  "${DEST_DIR}/bundled-features"

fetch_plugin_zip() {
  local tag="$1"
  local filename="$2"
  local cached="${CACHE_DIR}/${filename}"
  if [[ -f "${LOCAL_DIST}/${filename}" ]]; then
    cp -f "${LOCAL_DIST}/${filename}" "${cached}"
  elif [[ ! -f "${cached}" ]]; then
    local url="https://github.com/${PLUGINS_REPO}/releases/download/${tag}/${filename}"
    echo "Downloading ${url}..." >&2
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

NCM_TAG="official.provider-netease-v${NETEASE_VER}"
NCM_FILE="bitaria-provider-netease-${NETEASE_VER}-${PLATFORM}.zip"
NCM_ZIP="$(fetch_plugin_zip "${NCM_TAG}" "${NCM_FILE}")"
unzip_to "${NCM_ZIP}" "${DEST_DIR}/bundled-providers/netease"
if [[ -f "${DEST_DIR}/bundled-providers/netease/bitaria-ncm-bridge" ]]; then
  chmod +x "${DEST_DIR}/bundled-providers/netease/bitaria-ncm-bridge"
fi

QQ_TAG="official.provider-qqmusic-v${QQ_VER}"
QQ_ZIP="$(fetch_plugin_zip "${QQ_TAG}" "bitaria-provider-qqmusic-${QQ_VER}.zip")"
unzip_to "${QQ_ZIP}" "${DEST_DIR}/bundled-providers/qqmusic"

FEAT_TAG="official.playback-enhancer-v${ENHANCER_VER}"
FEAT_FILE="bitaria-feature-official.playback-enhancer-${ENHANCER_VER}.zip"
FEAT_ZIP="$(fetch_plugin_zip "${FEAT_TAG}" "${FEAT_FILE}")"
unzip_to "${FEAT_ZIP}" "${DEST_DIR}/bundled-features/official.playback-enhancer"
