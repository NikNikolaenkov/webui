#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
#
# SPDX-License-Identifier: AGPL-3.0-only
#
# Prints the newest commit of REF (first-parent) whose WebUI runs on SERVER_VERSION, i.e. whose package.json
# stalwart.minServerVersion is not newer. Fails if there is none within the last 500 commits.
# Usage: newest-compatible.sh REF SERVER_VERSION      (e.g. upstream/main 1.0.1)
set -euo pipefail
ref=$1
server=$2
[[ $server =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "bad server version: $server" >&2; exit 2; }
for c in $(git rev-list --first-parent --max-count=500 "$ref"); do
  min=$(git show "$c:package.json" | node -e '
    const m = JSON.parse(require("fs").readFileSync(0, "utf8")).stalwart?.minServerVersion;
    process.stdout.write(/^\d+\.\d+\.\d+$/.test(m) ? m : "none")')
  [ "$min" = none ] && continue # unknown requirement: not proven compatible
  if [ "$(printf '%s\n%s\n' "$min" "$server" | sort -V | tail -1)" = "$server" ]; then
    git rev-parse "$c"
    exit 0
  fi
done
echo "no commit of $ref runs on Stalwart $server" >&2
exit 1
