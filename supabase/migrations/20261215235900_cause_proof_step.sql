-- The fix step of an issue's Steps says that Claude proved the cause only when the manager wrote how it proved it
-- (Caleb Koster, 2026-12-15, on LAN-322: the history said Claude proved the cause, under a cause that began "Not
-- proven", and Claude on the same card said it was not proven). docs/decisions/2026-12-15-a-cause-is-proven-only-with-its-proof.md.
--
-- As in 20261215223000_fix_step_proof.sql, with two more fields in the step: `causeProof` (the manager's proof of the
-- cause, fix.json card.causeProof) and `notProven` (what the fix's test does not prove, card.notProven: on LAN-378 a
-- test of one rule, while nobody tapped twice in the app). The page reads them in apps/admin/src/pageSteps.ts
-- causeSaid and fixProofSaid. Older steps hold neither, so they show their cause as not proven: nothing in them
-- recorded a proof.
create or replace function ops.user_issue_fixes_step() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.at is distinct from old.at then
    perform ops.user_issue_step(new.issue, 'fix', jsonb_build_object('decision', new.decision, 'reason', new.reason, 'verdict', new.verdict,
      'model', new.model, 'effort', new.effort, 'cause', left(new.cause, 300), 'reviewed', new.review is not null,
      'proven', left(new.card->>'proven', 300), 'pictures', new.after_jpg is not null, 'proved', new.proof is not null,
      'causeProof', case when new.verdict = 'unconfirmed' then null else left(new.card->>'causeProof', 300) end,
      'notProven', left(new.card->>'notProven', 300)), new.pr, new.run_url);
  end if;
  return new;
end $$;
