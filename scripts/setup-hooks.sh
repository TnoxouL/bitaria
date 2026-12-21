#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

git -C "$repo_root" config core.hooksPath .githooks
git -C "$repo_root" config user.name "TnoxouL"
git -C "$repo_root" config user.email "360702186+TnoxouL@users.noreply.github.com"

chmod +x "$repo_root/.githooks/pre-commit" "$repo_root/.githooks/pre-push"
printf 'Configured bitaria hooks and Git identity: TnoxouL <360702186+TnoxouL@users.noreply.github.com>\n'
