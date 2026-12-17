-- The fix step of an issue's Steps says whether Claude proved that its fix works, and how (Caleb Koster, 2026-12-15, on
-- LAN-378: the steps said "started a try" and then only "wrote the fix"; nowhere that Claude proved the cause and the
-- fix). docs/decisions/2026-12-15-every-fix-card-says-what-changes-and-can-merge.md.
--
-- As in 20261124193000_user_issue_steps.sql, with three more fields in the step: `proven` (Claude's words for how it
-- knows the fix works, fix.json card.proven), `pictures` (the record holds the screen before and after the fix) and
-- `proved` (the manager wrote a proof: a test that fails without the fix and passes with it). The page reads them in
-- apps/admin/src/pageSteps.ts fixProofSaid. Older steps keep what they hold.
create or replace function ops.user_issue_fixes_step() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.at is distinct from old.at then
    perform ops.user_issue_step(new.issue, 'fix', jsonb_build_object('decision', new.decision, 'reason', new.reason, 'verdict', new.verdict,
      'model', new.model, 'effort', new.effort, 'cause', left(new.cause, 300), 'reviewed', new.review is not null,
      'proven', left(new.card->>'proven', 300), 'pictures', new.after_jpg is not null, 'proved', new.proof is not null), new.pr, new.run_url);
  end if;
  return new;
end $$;
