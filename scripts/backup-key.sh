#!/usr/bin/env bash
# Make the server's backup key (docs/backups.md, docs/environments.md), the
# infrastructure-as-code way. A person runs it: it writes a secret, and the
# app's half goes on to EAS.
#
#   scripts/backup-key.sh production            make one, if .env.production has none
#   scripts/backup-key.sh preview
#   scripts/backup-key.sh production --rotate   one more key; the old ones stay, so old backups still open
#
# A key is X25519 and ML-KEM-768 (the hybrid nearby sessions use), so a card
# kept in a drawer for years stays sealed against later quantum attacks. The
# private halves, `kid:base64url,...`, go straight from node into
# env-update.sh, which encrypts them into .env.<env> as BACKUP_SERVER_KEYS and
# commits that file. They are never printed, passed as an argument or written
# down in plain text: a rotation reads the old list through a pipe. The public
# half is appended to EXPO_PUBLIC_BACKUP_KEYS in apps/mobile/.env.<env>
# (committed by env-update.sh, which then offers to push the app's file to EAS).
# A rotation appends both lists, and phones seal new backups to the newest key.
#
# After it: npm run secrets -- <env> puts the keys on the app Worker, which
# passes them only to the job that opens an uploaded backup; npm run env:eas --
# push <env> if the EAS push was declined here. Until a build or update carries
# the app's list, phones offer no backup.
set -euo pipefail
cd "$(dirname "$0")/.."

KEY=BACKUP_SERVER_KEYS
usage() { echo "usage: scripts/backup-key.sh <preview|production> [--rotate]" >&2; exit 2; }
env=""; rotate=false
for arg in "$@"; do
  case "$arg" in
    preview|production) env="$arg" ;;
    --rotate) rotate=true ;;
    *) usage ;;
  esac
done
[ -n "$env" ] || usage
[ -f ".env.$env" ] || { echo "x no .env.$env (docs/environments.md)" >&2; exit 1; }

# Key names are plain in the encrypted file; only values are encrypted.
has=false
grep -q "^$KEY=" ".env.$env" && has=true
if [ "$has" = true ] && [ "$rotate" = false ]; then
  echo "✓ .env.$env already has $KEY; keeping it (--rotate to add a new one)"
  exit 0
fi
[ -z "$(git status --porcelain -- "apps/mobile/.env.$env")" ] || { echo "x apps/mobile/.env.$env has uncommitted changes; commit or discard them first" >&2; exit 1; }

umask 077
dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT

# Only the public half touches the disk.
if [ "$has" = true ]; then
  npx dotenvx get "$KEY" -f ".env.$env" --strict
else
  printf ''
fi | BACKUP_PUBLIC_OUT="$dir/public" node scripts/backup-keys.mjs make | scripts/env-update.sh "$env" "$KEY"

entry="$(cat "$dir/public")"
list="$(node scripts/backup-keys.mjs append "$env" "$entry")"
echo "✓ ${entry%%:*} made; its private half is in .env.$env as $KEY"
echo "  If the next step stops, finish it with: npm run env:update -- $env EXPO_PUBLIC_BACKUP_KEYS '<the list>' (node scripts/backup-keys.mjs append $env '$entry')"
scripts/env-update.sh "$env" EXPO_PUBLIC_BACKUP_KEYS "$list"

echo "Next: npm run secrets -- $env, so the job that opens uploaded backups has the key."
