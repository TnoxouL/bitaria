#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_VERSION="${1:-0.5.0}"
SKINS_SRC="${ROOT_DIR}/plugins/skins"
OUT_DIR="${ROOT_DIR}/dist/release/skins"

mkdir -p "${OUT_DIR}"

for dir in "${SKINS_SRC}"/*/; do
  [[ -d "${dir}" ]] || continue
  skin_id="$(basename "${dir}")"
  zip_out="${OUT_DIR}/bitaria-skin-${skin_id}-${APP_VERSION}.zip"
  rm -f "${zip_out}"
  (
    cd "${dir}"
    zip -9 -q "${zip_out}" ./*
  )
done

ls -lh "${OUT_DIR}"
