# Letting someone in offline is an organization feature of its own again, needing nearby too

Date: 2026-11-30 · By: Carl Sauder · Status: accepted

Reason: supersedes in part docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md,
whose first point made `nearby` the one organization feature, covering
sharing, letting someone in offline and the Share nearby switch. The day it
merged, Carl asked to set joining offline apart again, with `nearby` still
covering all sharing between phones (2026-11-30). He chose:

- **Joining needs both.** A pass is issued and redeemed only where both
  `nearby` and `nearby_join` are on (`_org_joins_on`), as decision 240 first
  had it. The phone's Let someone in always asked for both, so no build
  changes.
- **Set apart.** Staff grant and revoke `nearby_join` by name again
  (`npm run org-feature`). Granting `nearby` leaves joining off until
  `nearby_join` is granted too; `nearby_join` granted without `nearby` is
  kept and waits for it.
- **Revoked with `nearby`.** Revoking `nearby` still revokes `nearby_join`,
  so no row looks on where nothing can run.
- **Left on.** Every organization whose `nearby_join` the 2026-11-29
  migration turned on keeps it; staff revoke it where joining should be
  off.
- **Unchanged:** `nearby_open` stays refused by name, since sharing while
  LangQuest is open is part of `nearby`, and so does everything else the
  one-switch decision chose.

`supabase/migrations/20261130140000_nearby_join_apart.sql` holds it; the ops
dashboard says joining offline beside nearby again.

Reverse if: staff never turn joining off apart from nearby, so the second
switch only adds a step, or an organization is left unable to let people in
because nobody granted `nearby_join`.
