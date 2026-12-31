#!/usr/bin/env bash
# Give the database's webhook poke its secret in production
# (decisions.md 101, docs/environments.md), the infrastructure-as-code way:
# a new random value is encrypted into .env.production and committed by
# env-update.sh, then npm run secrets puts it on the app's Worker and in
# Vault, with the Worker's address.
#
#   scripts/webhook-poke-secret.sh                  set it when it has none
#   scripts/webhook-poke-secret.sh --rotate         replace a secret already set
#   scripts/webhook-poke-secret.sh --yes            apply without asking
#
# A key already there is kept unless --rotate; it is
# still applied, so a secret committed but never applied gets there. The
# value is never printed or passed as an argument.
set -euo pipefail
cd "$(dirname "$0")/.."

KEY=WEBHOOK_POKE_SECRET
rotate=false; apply_args=()
for arg in "$@"; do
  case "$arg" in
    --rotate) rotate=true ;;
    --yes) apply_args+=(--yes) ;;
    *) echo "usage: scripts/webhook-poke-secret.sh [--rotate] [--yes]" >&2; exit 2 ;;
  esac
done

# Key names are plain in the encrypted file; only values are encrypted.
if grep -q "^$KEY=" .env.production && [ "$rotate" = false ]; then
  echo "✓ .env.production already has $KEY; keeping it (--rotate to replace)"
else
  openssl rand -hex 32 | scripts/env-update.sh production "$KEY"
fi
npm run --silent secrets -- production ${apply_args[@]+"${apply_args[@]}"}

echo "Push the env commits to main, so a later npm run secrets from main keeps these values."
