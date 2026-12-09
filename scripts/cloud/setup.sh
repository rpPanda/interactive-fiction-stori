#!/usr/bin/env bash
# Creates what the Worker binds to (wrangler.jsonc): the plates bucket, the work queue and, once CLOUD_DATABASE_URL is set in
# ~/.config/ifstori/deploy.env, the Hyperdrive config. Safe to run again: whatever exists is left alone.
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/cloud/env.sh

BUCKET=ifstori-plates
QUEUE=ifstori-work
HYPERDRIVE=ifstori-db

if npx wrangler r2 bucket list 2>/dev/null | grep -Eq "^name: +$BUCKET\$"; then
  echo "R2 bucket $BUCKET exists."
else
  npx wrangler r2 bucket create "$BUCKET"
fi

if npx wrangler queues list 2>/dev/null | grep -Fqw "$QUEUE"; then
  echo "Queue $QUEUE exists."
else
  npx wrangler queues create "$QUEUE"
fi

if [ -z "${CLOUD_DATABASE_URL:-}" ]; then
  echo "CLOUD_DATABASE_URL is not set (add it to $CLOUD_ENV_FILE): Hyperdrive skipped."
  exit 0
fi

id="$(npx wrangler hyperdrive list 2>/dev/null | grep -F "$HYPERDRIVE" | grep -Eo '[0-9a-f]{32}' | head -n 1 || true)"
if [ -n "$id" ]; then
  echo "Hyperdrive config $HYPERDRIVE exists ($id)."
else
  # wrangler takes the connection string only as an argument, so it is visible to `ps` on this machine while the command runs.
  # Its output is read for the id and never printed, since a failure message may repeat the string.
  if ! out="$(npx wrangler hyperdrive create "$HYPERDRIVE" --caching-disabled --connection-string "$CLOUD_DATABASE_URL" 2>&1)"; then
    echo "Creating the Hyperdrive config failed (output withheld: it may contain the database URL)." >&2
    exit 1
  fi
  id="$(printf '%s\n' "$out" | grep -Eo '[0-9a-f]{32}' | head -n 1 || true)"
  if [ -z "$id" ]; then
    echo "Hyperdrive config created, but no id was found in wrangler's output; put it in wrangler.jsonc by hand." >&2
    exit 1
  fi
  echo "Created Hyperdrive config $HYPERDRIVE ($id)."
fi

ID="$id" perl -0pi -e 's/("binding": "HYPERDRIVE",(?:\s*\/\/[^\n]*)*\s*"id": ")[^"]*"/$1$ENV{ID}"/' wrangler.jsonc
grep -q "\"id\": \"$id\"" wrangler.jsonc || { echo "wrangler.jsonc was not updated with the Hyperdrive id." >&2; exit 1; }
echo "wrangler.jsonc now binds HYPERDRIVE to $id."
