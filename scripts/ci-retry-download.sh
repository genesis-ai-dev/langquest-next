#!/bin/bash
# Run a build that downloads what it needs (Gradle: its plugins, the Android
# NDK), and run it again when a download failed. Four of the five red
# `android-native` runs of 2026-12-09 and 10 were such failures: a plugin
# that no repository answered for (48480291427, 48685754257), and an NDK
# archive that came broken (48421636808, 48573465273). Any other failure,
# a test that fails or code that does not compile, ends it at once.
#
#   scripts/ci-retry-download.sh ./gradlew :app:assembleRelease
#
# What was downloaded and built stays, so each attempt has less to do. Waits
# 20 and 40 s between the three attempts (CI_RETRY_WAIT is the first wait).
set -uo pipefail
[ "$#" -gt 0 ] || { echo "usage: ci-retry-download.sh <command...>" >&2; exit 2; }
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
wait="${CI_RETRY_WAIT:-20}"
for attempt in 1 2 3; do
  "$@" 2>&1 | tee "$log"
  status="${PIPESTATUS[0]}"
  [ "$status" -eq 0 ] && exit 0
  if [ "$attempt" -lt 3 ] && grep -qE "Failed to install the following SDK components|could not resolve plugin artifact|Could not (GET|HEAD) '|Received status code (429|5[0-9][0-9]) from server|Could not download |Archive is not a ZIP archive" "$log"; then
    echo "::warning::a download failed (attempt $attempt of 3); trying again in ${wait}s: $*"
    sleep "$wait"
    wait=$((wait * 2))
    continue
  fi
  exit "$status"
done
