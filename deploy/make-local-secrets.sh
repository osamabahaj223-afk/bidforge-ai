#!/bin/sh
# Writes this install's own random secrets into .env next to compose.yaml, once.
# Existing values are kept unless they are missing, too short, or one of the values that were
# published in this repository. On Windows, windows/START-BIDFORGE.bat does the same for you.
set -eu
cd "$(dirname "$0")/.."
ENV_FILE=.env
touch "$ENV_FILE"
chmod 600 "$ENV_FILE" 2>/dev/null || true

published='local-only-session-secret-not-for-production-0001 local-only-file-token-secret-not-for-production-01 dev-only-session-secret-do-not-use-in-production-32bytes dev-only-file-token-secret-do-not-use-in-production-32b'

current() { grep -E "^[[:space:]]*$1[[:space:]]*=" "$ENV_FILE" | tail -n 1 | sed -E "s/^[^=]*=//; s/^\"//; s/\"$//" || true; }

for name in SESSION_SECRET FILE_TOKEN_SECRET AI_KEY_ENCRYPTION_SECRET; do
  value="$(current "$name")"
  keep=yes
  [ "${#value}" -ge 32 ] || keep=no
  for p in $published; do [ "$value" = "$p" ] && keep=no; done
  if [ "$keep" = no ]; then
    fresh="$(od -An -N48 -tx1 /dev/urandom | tr -d ' \n')"
    grep -vE "^[[:space:]]*$name[[:space:]]*=" "$ENV_FILE" > "$ENV_FILE.tmp" || true
    printf '%s=%s\n' "$name" "$fresh" >> "$ENV_FILE.tmp"
    mv "$ENV_FILE.tmp" "$ENV_FILE"
    echo "Wrote a new $name to .env"
  fi
done
echo "Secrets are in .env. Keep that file private and out of git."
