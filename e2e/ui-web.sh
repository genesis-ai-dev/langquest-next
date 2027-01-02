#!/bin/bash
# The UI suite's default server (decisions.md 102): the release export of the
# local stack, served by the app's Worker with its headers and /api, as
# production serves it. Same build as web-smoke.sh. Needs the local Supabase.
# The export bakes in the page's own origin for /api, so any port works.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
source "$ROOT/e2e/env.sh" || { echo "local Supabase is not running (npm run db:start)" >&2; exit 1; }
cd "$ROOT"
PORT="${1:-${UI_PORT:-8787}}"
# On GitHub the web app's size limit (apps/mobile/webBudget.json) is web-smoke's to hold (decision 150, docs/testing.md):
# the phone tests leave a fix's raise of it out (scripts/phone-change.mjs), and stopped here before the first flow
# (LAN-781). On any other machine this build holds it, so who writes the change sees that it needs a raise.
if [ "${GITHUB_ACTIONS:-}" = true ]; then export NO_WEB_BUDGET=1; fi
bash e2e/export-web.sh
# The port goes into the config copy: the job that opens an uploaded backup reads it from this Worker.
WEB_PORT="$PORT" npx tsx scripts/web-dev-vars.ts
# The projection pass runs in the job container, as on a hosted project, its
# tick fired every minute (decisions.md 148): the job bundles, Docker, and the
# local config copy, which reaches the database from the container and sends
# /__scheduled to the Worker.
node scripts/build-jobs.mjs
# The fix team's Claude has no Docker (scripts/agent-sandbox.mjs): its Worker runs without the job
# container, so a test that waits for the projection pass fails there, and only there.
containers=()
if [ -n "${AGENT_STACK:-}" ]; then containers=(--enable-containers=false); fi
# On Linux a container reaches the host by Docker's own network, where a Worker that listens on localhost
# alone does not answer; on a Mac, Docker passes it on to localhost.
listen=()
if [ "$(uname)" = Linux ] && [ -z "${AGENT_STACK:-}" ]; then listen=(--ip 0.0.0.0); fi
cd apps/web
# ${a[@]+"${a[@]}"}, not "${a[@]}": a Mac's /bin/bash 3.2 calls an empty array unbound under set -u,
# and the UI suite never started there (2026-12-16).
exec node ../../scripts/job-tick.mjs "$PORT" -- npx wrangler dev -c .wrangler.dev.jsonc --port "$PORT" --test-scheduled ${listen[@]+"${listen[@]}"} ${containers[@]+"${containers[@]}"}
