#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_VERSION="${1:-0.6.1}"
SRC_DIR="${ROOT_DIR}/plugins/features"
OUT_DIR="${ROOT_DIR}/dist/release/features"

mkdir -p "${OUT_DIR}"

for dir in "${SRC_DIR}"/*/; do
  [[ -d "${dir}" ]] || continue
  feat_id="$(basename "${dir}")"
  zip_out="${OUT_DIR}/bitaria-feature-${feat_id}-${APP_VERSION}.zip"
  rm -f "${zip_out}"
  (
    cd "${dir}"
    zip -9 -q "${zip_out}" ./*
  )
done

ls -lh "${OUT_DIR}"
