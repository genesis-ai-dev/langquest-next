#!/usr/bin/env bash
# Schema drift check for the hosted Supabase project.
#
#   npm run db:check          migrations: uncommitted, unapplied, or applied-but-missing
#   npm run db:check -- --diff  also diff the live schema against the migrations (needs Docker)
#
# Exit 1 on anything that needs a human: an uncommitted migration file, a
# remote migration this branch does not have, or a live schema that differs
# from what the migrations say. Unapplied local migrations are reported but
# do not fail: `npm run db:apply` is the fix.
set -euo pipefail
cd "$(dirname "$0")/.."

fail=0
warn() { printf '\033[33m! %s\033[0m\n' "$*"; }
bad()  { printf '\033[31mx %s\033[0m\n' "$*"; fail=1; }
ok()   { printf '\033[32m✓ %s\033[0m\n' "$*"; }

if [ ! -f supabase/.temp/project-ref ]; then
  bad "not linked to a hosted project. Run: npx supabase link --project-ref <ref>"
  exit 1
fi
ref=$(cat supabase/.temp/project-ref)

# 1. Migration files not yet committed on this branch.
dirty=$(git status --porcelain -- supabase/migrations | sed 's/^...//')
if [ -n "$dirty" ]; then
  bad "uncommitted migration files:"
  printf '    %s\n' $dirty
else
  ok "every migration file is committed"
fi

# 2. Local migrations versus what the hosted project has applied.
#    Piped, the CLI prints JSON: {"migrations":[{"local","remote","time"}]}.
list=$(npx supabase migration list --remote 2>/dev/null | node -e '
  // Piped, the CLI prints JSON; some versions print a table with
  // backticked cells. Accept both. One line per row: "<local|-> <remote|->".
  let d = ""; process.stdin.on("data", (c) => (d += c)).on("end", () => {
    const start = d.indexOf("{\"migrations\"");
    if (start >= 0) {
      for (const r of JSON.parse(d.slice(start)).migrations ?? []) console.log(`${r.local || "-"} ${r.remote || "-"}`);
      return;
    }
    for (const line of d.split("\n")) {
      const cells = line.split("|").map((c) => c.replace(/`/g, "").trim());
      if (cells.length >= 2 && /^\d+$/.test(cells[0] + cells[1])) console.log(`${cells[0] || "-"} ${cells[1] || "-"}`);
    }
  });' || true)
if [ -z "$list" ]; then
  bad "could not read remote migrations for $ref (run: npx supabase login)"
else
  unapplied=$(echo "$list" | awk '$1 != "-" && $2 == "-" {print $1}')
  missing=$(echo "$list"   | awk '$1 == "-" && $2 != "-" {print $2}')
  if [ -n "$missing" ]; then
    bad "applied on $ref but not in this branch (drift, or you are behind main):"
    printf '    %s\n' $missing
  fi
  if [ -n "$unapplied" ]; then
    warn "in this branch, not yet applied to $ref (run: npm run db:apply):"
    printf '    %s\n' $unapplied
  fi
  if [ -z "$missing" ] && [ -z "$unapplied" ]; then ok "migrations match $ref"; fi
fi

# 3. Optional: the live schema against the migrations (shadow database, needs Docker).
if [ "${1:-}" = "--diff" ]; then
  diff=$(npx supabase db diff --remote 2>/dev/null || true)
  if [ -n "$diff" ]; then
    bad "live schema on $ref differs from the migrations:"
    echo "$diff"
  else
    ok "live schema matches the migrations"
  fi
fi

# Migration history can match while an applied file had different contents.
if contracts=$(npx supabase db query --file server/api-contracts.sql --remote --read-only 2>/dev/null); then
  if missing_contracts=$(echo "$contracts" | node -e '
    let raw = "";
    process.stdin.on("data", c => raw += c).on("end", () => {
      const result = JSON.parse(raw.slice(raw.indexOf("{")));
      if (!Array.isArray(result.rows)) throw new Error("No contract result");
      for (const row of result.rows) console.log(row.missing_contract);
    });'); then
  if [ -n "$missing_contracts" ]; then
    bad "mobile API contracts missing on the server:"
    echo "$missing_contracts"
  else
    ok "mobile API contracts are installed"
  fi
  else
    bad "could not parse deployed API contracts"
  fi
else
  bad "could not verify deployed API contracts"
fi

exit $fail
