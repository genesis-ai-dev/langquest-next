-- A failure of the nightly tests is a kind of the watch, so the fix team takes it as any other issue
-- (docs/decisions/2026-12-15-nightly-test-failures-go-to-the-fix-team.md, docs/agent-team.md "Issues other agents found").
--
-- The nightly reports file each failing flow or test in Linear (scripts/phone-tests.mjs, scripts/nightly-report.mjs),
-- and nothing more happened: the fix team takes only the issues the watch knows (ops_user_issue_order). The watch now
-- adds each such issue as a kind of its own, `nightly:<issue>`, filed under that issue, as prayer-robin's one issue
-- list takes every source as a signal of one issue. The same way, `found:<issue>` is an issue another agent of the
-- dashboard found and filed with the Linear label "Found by Claude" (Ask Claude's answers, scripts/card-questions.mjs).
-- Only the key's check changes: no table, no function.

alter table ops.user_issues drop constraint if exists user_issues_key_check;
alter table ops.user_issues add constraint user_issues_key_check
  check (length(key) <= 300 and key ~ '^(error|sync|transfer|auth|expected|audio|fill|device|slow|snapshot|job|worker|feedback|ops|nightly|found):[A-Za-z0-9 _.:()/#@-]+$');
