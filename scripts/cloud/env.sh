#!/usr/bin/env bash
# Sourced by the other scripts in this folder. Loads ~/.config/ifstori/deploy.env (KEY=value lines, never committed) into the
# environment, without overriding a variable that is already set, and on first use writes BETTER_AUTH_SECRET, WORK_SECRET and KEY_ENCRYPTION_KEY into it.
# CLOUD_DATABASE_URL is added to that file by hand when the cloud database exists.

CLOUD_ENV_FILE="${CLOUD_ENV_FILE:-$HOME/.config/ifstori/deploy.env}"

cloud_env_has() {
  grep -q "^$1=" "$CLOUD_ENV_FILE"
}

cloud_env_init() {
  mkdir -p "$(dirname "$CLOUD_ENV_FILE")"
  chmod 700 "$(dirname "$CLOUD_ENV_FILE")"
  if [ ! -f "$CLOUD_ENV_FILE" ]; then
    (umask 077 && : >"$CLOUD_ENV_FILE")
  fi
  chmod 600 "$CLOUD_ENV_FILE"
  if [ -s "$CLOUD_ENV_FILE" ] && [ -n "$(tail -c 1 "$CLOUD_ENV_FILE")" ]; then
    echo >>"$CLOUD_ENV_FILE"
  fi
  if ! cloud_env_has BETTER_AUTH_SECRET; then
    echo "BETTER_AUTH_SECRET=$(openssl rand 48 | openssl base64 -A | tr '+/' '-_' | tr -d '=')" >>"$CLOUD_ENV_FILE"
    echo "Generated BETTER_AUTH_SECRET in $CLOUD_ENV_FILE" >&2
  fi
  if ! cloud_env_has WORK_SECRET; then
    echo "WORK_SECRET=$(openssl rand -hex 32)" >>"$CLOUD_ENV_FILE"
    echo "Generated WORK_SECRET in $CLOUD_ENV_FILE" >&2
  fi
  # Encrypts the readers' own API keys at rest (32 bytes, base64). Changing it makes every saved reader key unreadable: readers must enter theirs again.
  if ! cloud_env_has KEY_ENCRYPTION_KEY; then
    echo "KEY_ENCRYPTION_KEY=$(openssl rand -base64 32)" >>"$CLOUD_ENV_FILE"
    echo "Generated KEY_ENCRYPTION_KEY in $CLOUD_ENV_FILE" >&2
  fi
}

cloud_env_load() {
  local key value
  while IFS='=' read -r key value || [ -n "$key" ]; do
    case "$key" in "" | \#*) continue ;; esac
    value="${value%\"}"
    value="${value#\"}"
    value="${value%\'}"
    value="${value#\'}"
    if [ -z "${!key:-}" ]; then
      export "$key=$value"
    fi
  done <"$CLOUD_ENV_FILE"
}

cloud_env_init
cloud_env_load
