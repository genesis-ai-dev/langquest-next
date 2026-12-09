# Scripts that change a hosted Supabase project give the CLI its yes; the person's `--hosted`, or the script's own question, is the consent

Date: 2026-12-09 · By: Carl Sauder · Status: accepted

Reason: Supabase CLI 3, taken by hand as decision 248 asks of a major,
targets the local stack unless told `--remote`, and asks before every change
to a hosted project. It cannot ask where its output is piped or read, or
when it detects an AI agent: it then refuses unless given `--yes` (or
`SUPABASE_YES` exported in the shell). Every script of ours that changes a
hosted project reads the CLI's output, so each would have stopped working.
They pass `--yes` themselves. The operator tools (`HOSTED` in
`scripts/global-viewer.ts`, which moderation, nearby-keys, org-feature,
org-verification and publisher-import share) pass it only with `--hosted`,
which a person types. `npm run secrets` passes it after its own `[y/N]`
question. The access scripts (`scripts/claude-read-access.sh`,
`diag-access.sh`, `v2-access.sh`) pass it because a person runs them by hand.
Reads take `--read-only` instead, which needs no yes (`db:check`, the v2
people lookup in `server/v2.ts`). `npm run db:apply` (`supabase db push
--remote`) runs in a terminal, where the CLI asks, and the
`infrastructure-as-code` skill says an agent adds `--yes` only on the user's
go-ahead. So the CLI's agent guard does not cover these scripts. An agent
that runs one with `--hosted` changes production as a person would, which
that skill's rule, "hosted changes need a go-ahead", already governs.
Reverse if: a script changes a hosted project when nobody meant to run it
against production. Then the operator tools ask on the terminal themselves
before passing `--yes`, or leave the yes to `SUPABASE_YES` exported by the
person.
