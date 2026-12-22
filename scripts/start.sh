#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="${ROOT_DIR}/logs"
mkdir -p "${LOG_DIR}"

if [[ -f "${LOG_DIR}/sidecar.pid" ]] && kill -0 "$(cat "${LOG_DIR}/sidecar.pid")" 2>/dev/null; then
  echo "sidecar already running (pid $(cat "${LOG_DIR}/sidecar.pid"))"
else
  (
    cd "${ROOT_DIR}/sidecars/bitaria-ncm-bridge"
    go run ./cmd/bitaria-ncm-bridge --debug-http 127.0.0.1:17654
  ) >"${LOG_DIR}/sidecar.log" 2>&1 &
  echo $! >"${LOG_DIR}/sidecar.pid"
  echo "started sidecar debug-http on 127.0.0.1:17654 (pid $(cat "${LOG_DIR}/sidecar.pid"))"
fi

if [[ -f "${LOG_DIR}/frontend.pid" ]] && kill -0 "$(cat "${LOG_DIR}/frontend.pid")" 2>/dev/null; then
  echo "frontend already running (pid $(cat "${LOG_DIR}/frontend.pid"))"
else
  (
    cd "${ROOT_DIR}/apps/desktop"
    pnpm dev
  ) >"${LOG_DIR}/frontend.log" 2>&1 &
  echo $! >"${LOG_DIR}/frontend.pid"
  echo "started frontend dev server on http://localhost:1420 (pid $(cat "${LOG_DIR}/frontend.pid"))"
fi
