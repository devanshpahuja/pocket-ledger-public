#!/bin/bash
set -eu
cd -P -- "$(dirname "$0")"

case "$(uname -m)" in
  arm64) node_bin="./runtime/arm64/node" ;;
  x86_64) node_bin="./runtime/x64/node" ;;
  *) printf '%s\n' 'Pocket Ledger supports Apple silicon and Intel Macs.' >&2; exit 1 ;;
esac

if [ ! -x "$node_bin" ] || [ ! -f dist/server/index.js ]; then
  printf '%s\n' 'Extract the entire ZIP with Archive Utility before starting Pocket Ledger.' >&2
  exit 1
fi

export POCKET_LEDGER_PORT="${POCKET_LEDGER_PORT:-4173}"
export POCKET_LEDGER_DATA_DIR="$PWD/data"
printf '\nOpen http://127.0.0.1:%s after Pocket Ledger starts.\n' "$POCKET_LEDGER_PORT"
printf '%s\n\n' 'Keep this window open. Press Control+C to stop the app.'
exec "$node_bin" scripts/local-server.mjs
