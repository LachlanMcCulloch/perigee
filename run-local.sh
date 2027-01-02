#!/bin/bash
set -eu
cd "$(dirname "$0")"
umask 077
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" != 24 ]; then
  echo 'Install Node.js 24 from nodejs.org and reopen Terminal.'
  exit 1
fi
mode="${1:-}"
if [ "$mode" = --lan ]; then
  : "${PERIGEE_LAN_HOST:?Set PERIGEE_LAN_HOST to the Mac LAN address}"
  PUBLIC_ORIGIN=$(node --input-type=module -e '
    const input = process.env.PUBLIC_ORIGIN
    let url
    try { url = new URL(input) } catch {}
    if (url?.protocol !== "https:" || (input !== url.origin && input !== url.origin + "/")) {
      console.error("Set PUBLIC_ORIGIN to the HTTPS origin served by Caddy")
      process.exit(1)
    }
    console.log(url.origin)
  ')
  export PUBLIC_ORIGIN
fi
echo "Perigee source $(cat VERSION.local 2>/dev/null || git rev-parse --short HEAD)"
if [ ! -d node_modules ] || [ ! -f .local-installed ] || [ package-lock.json -nt .local-installed ]; then
  npm ci --no-audit --no-fund
  touch .local-installed
fi
if [ "$mode" != --dev ]; then npm run build -w apps/web; fi
data="$HOME/Library/Application Support/Perigee-UAT"
if [ "$mode" = --lan ]; then
  data="$HOME/Library/Application Support/Perigee-Kindle-Pilot"
fi
mkdir -p "$data"
export DATABASE_PATH="$data/perigee.sqlite" BACKUP_DIRECTORY="$data/backups"
export HOST=127.0.0.1 PORT=4317 WEB_ORIGIN=http://localhost:4317
if [ "$mode" = --lan ]; then
  export HOST="$PERIGEE_LAN_HOST" WEB_ORIGIN="$PUBLIC_ORIGIN"
  unset PERIGEE_API_ONLY
fi
unset BOOTSTRAP_TOKEN
if ! node --input-type=module -e '
import { DatabaseSync } from "node:sqlite"
import { existsSync } from "node:fs"
const path=process.env.DATABASE_PATH
if(!existsSync(path)) process.exit(1)
const db=new DatabaseSync(path,{readOnly:true})
process.exit(db.prepare("SELECT 1 FROM readers LIMIT 1").get()?0:1)
'; then
  BOOTSTRAP_TOKEN=$(node -p 'require("node:crypto").randomBytes(32).toString("base64url")')
  export BOOTSTRAP_TOKEN
  echo "Setup key: $BOOTSTRAP_TOKEN"
fi
if [ "$mode" = --dev ]; then
  export WEB_ORIGIN=http://localhost:5173 PORT=4318
  exec node apps/web/dev.mjs
fi
echo "Open $WEB_ORIGIN/sign-in in Chrome. Press Control-C to stop."
exec node apps/server/main.ts
