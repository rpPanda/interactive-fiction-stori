#!/usr/bin/env bash
# Sets the Worker's secrets. OPENAI_API_KEY and ANTHROPIC_API_KEY come from the caller's environment; BETTER_AUTH_SECRET,
# WORK_SECRET and KEY_ENCRYPTION_KEY from ~/.config/ifstori/deploy.env. The values go to wrangler on stdin and are never printed.
# Changing KEY_ENCRYPTION_KEY makes every saved reader key unreadable (readers must enter theirs again).
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/cloud/env.sh

for name in OPENAI_API_KEY ANTHROPIC_API_KEY BETTER_AUTH_SECRET WORK_SECRET KEY_ENCRYPTION_KEY; do
  if [ -z "${!name:-}" ]; then
    echo "$name is not set (OPENAI_API_KEY and ANTHROPIC_API_KEY: export them first; the others live in $CLOUD_ENV_FILE)." >&2
    exit 1
  fi
done

node -e 'const keys = ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "BETTER_AUTH_SECRET", "WORK_SECRET", "KEY_ENCRYPTION_KEY"];
console.log(JSON.stringify(Object.fromEntries(keys.map((key) => [key, process.env[key]]))));' |
  npx wrangler secret bulk
