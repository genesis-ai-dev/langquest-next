# Sourced by web.sh, web-smoke.sh and test:web-smoke. The tests only ever talk
# to the local Supabase stack, so its URL and keys come from `supabase status`,
# never from the encrypted env files: no .env.keys is needed here or in CI.
# The app's files go through the local Worker (decisions.md 69), which
# the Playwright configs start (npm run web:dev) beside the app.
# Returns non-zero when the stack is not running.
# Turns `supabase status -o json` on stdin into exports of the app's variables.
_sb_exports() {
  node -e '
  let s = "";
  process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const j = JSON.parse(s);
    const vars = { EXPO_PUBLIC_SUPABASE_URL: j.API_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY: j.ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: j.SERVICE_ROLE_KEY,
      EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL || "http://localhost:8787" };
    for (const [k, v] of Object.entries(vars)) if (v) console.log(`export ${k}=${JSON.stringify(v)}`);
  });'
}
# The fix team's Claude works as a user with no Docker (scripts/agent-sandbox.mjs): the step that started
# the stack gives it these values, and `supabase status`, which asks Docker, is not needed. Claude Code
# keeps variables named like keys from its commands, so there they come from the status file
# (SUPABASE_STATUS_FILE) that step wrote.
# Only a local address counts: a hosted one in a developer's shell still asks `supabase status`.
if [ -n "${AGENT_STACK:-}" ]; then
  if [ -z "${SUPABASE_SERVICE_ROLE_KEY:-}" ] && [ -r "${SUPABASE_STATUS_FILE:-}" ]; then
    eval "$(_sb_exports < "$SUPABASE_STATUS_FILE")" || return 1
  fi
  if [[ "${EXPO_PUBLIC_SUPABASE_URL:-}" =~ ^http://(127\.0\.0\.1|localhost):[0-9]+/?$ ]] && [ -n "${EXPO_PUBLIC_SUPABASE_ANON_KEY:-}" ] && [ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ]; then
    export EXPO_PUBLIC_API_URL="${EXPO_PUBLIC_API_URL:-http://localhost:8787}"
    return 0
  fi
fi
_sb="$(npx supabase status -o json 2>/dev/null)" || return 1
eval "$(printf '%s' "$_sb" | _sb_exports)" || return 1
unset _sb
[ -n "${EXPO_PUBLIC_SUPABASE_URL:-}" ]
