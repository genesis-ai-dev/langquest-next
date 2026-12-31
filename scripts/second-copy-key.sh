#!/usr/bin/env bash
# Set up the second copy of the recordings at Backblaze (docs/blobs.md, The
# second copy; docs/environments.md). A person runs it once, with the master
# application key of the Backblaze account:
#
#   npm run second-copy:key
#
# It asks for the master key (the key hidden), makes the private bucket when
# it is not there, and makes a key that may list, read and add files in that
# bucket alone and may delete none, then proves both with a small test file.
# The new key is encrypted into .env.production as SECOND_COPY_B2_KEY and
# committed; `npm run secrets` then puts it on the app's Worker, whose next
# run starts the copy. The master key is kept nowhere: it is never an
# argument, never printed and never written. Running it again makes a new key;
# remove the old one on Backblaze's Application Keys page.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -z "$(git status --porcelain -- .env.production)" ] || { echo "x .env.production has uncommitted changes; commit or discard them first." >&2; exit 1; }

read -r -p "Backblaze keyID: " id
read -r -s -p "Backblaze applicationKey (hidden): " key; echo
made="$(printf '%s:%s' "$id" "$key" | npx tsx scripts/second-copy-key.ts)"
unset key
printf '%s\n' "$made" | scripts/env-update.sh production SECOND_COPY_B2_KEY
unset made
npm run secrets -- production
