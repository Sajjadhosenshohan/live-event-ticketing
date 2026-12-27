#!/usr/bin/env bash
# Starts the API (:5000), the worker and the frontend (:3000). Needs: docker compose up -d db redis. Ctrl+C stops all.
# Usage: bash dev.sh
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

# Both apps need Node 20.19 or newer. Use nvm's Node 22 (see .nvmrc) when nvm is available.
if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  set +eu
  . "${NVM_DIR:-$HOME/.nvm}/nvm.sh" --no-use
  nvm use --silent "$(cat Backend/.nvmrc)"
  set -eu
fi

if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>20||(a===20&&b>=19)?0:1)'; then
  echo "Node 20.19 or newer is required, found $(node -v). Run: nvm install 22" >&2
  exit 1
fi

for app in Backend Frontend; do
  [ -f "$app/.env" ] || { echo "$app/.env is missing. Copy $app/.env.example to $app/.env and fill it in." >&2; exit 1; }
  [ -d "$app/node_modules" ] || (cd "$app" && npm install)
done

trap 'trap - EXIT INT TERM; kill 0' EXIT INT TERM
(cd Backend && npm run dev) &
(cd Backend && npm run worker) &
(cd Frontend && npm run dev) &
# Stop all if one exits
wait -n
