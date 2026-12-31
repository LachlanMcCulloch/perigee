#!/bin/bash
set -eu
cd "$(dirname "$0")"
umask 077
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" != 24 ]; then
  echo 'Install Node.js 24 from nodejs.org and reopen Terminal.'
  exit 1
fi
echo "Perigee source $(cat VERSION.local 2>/dev/null || git rev-parse --short HEAD)"
if [ ! -d node_modules ] || [ ! -f .local-installed ] || [ package-lock.json -nt .local-installed ]; then
  npm ci --no-audit --no-fund
  touch .local-installed
fi
if [ "${1:-}" != --dev ]; then npm run build -w apps/web; fi
data="$HOME/Library/Application Support/Perigee-UAT"
mkdir -p "$data"
export DATABASE_PATH="$data/perigee.sqlite" BACKUP_DIRECTORY="$data/backups"
export HOST=127.0.0.1 PORT=4317 WEB_ORIGIN=http://localhost:4317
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
  echo "First-time setup token: $BOOTSTRAP_TOKEN"
fi
if [ "${1:-}" = --dev ]; then
  export WEB_ORIGIN=http://localhost:5173 PORT=4318
  exec node apps/web/dev.mjs
fi
echo "Open $WEB_ORIGIN/sign-in in Chrome. Press Control-C to stop."
exec node apps/server/main.ts
