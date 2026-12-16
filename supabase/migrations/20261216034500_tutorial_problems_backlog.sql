-- The problems of tutorial videos that waited before 2026-12-16 join their repeats and get a Linear issue each,
-- as the new ones do (docs/decisions/2026-12-16-one-card-and-one-issue-for-each-video-problem.md, amended
-- 2026-12-16: an admin said yes on the Tutorial videos thread, 01:14 UTC).

-- The repeats Claude found when it read the open problems on 2026-12-16: the same problem in the other
-- language's film, or seen again on a later night. A repeat joins only while it and its lead still wait.
update ops.tutorial_suggestions s set problem = g.lead
from (values
  ('5e9c103c-1ead-474e-8e40-35093e57d246'::uuid, 'bd23c490-1fb4-4e2b-9214-a29f638c28bc'::uuid),
  ('5e9c103c-1ead-474e-8e40-35093e57d246', '24ed17b8-0ae6-46d8-b26c-875f1324d9fa'),
  ('5e9c103c-1ead-474e-8e40-35093e57d246', '54c6f99f-c9b7-4b12-b5e6-a1d748efefa4'),
  ('83caa76b-b771-48bc-b816-6093c8bc9baa', '951f4b62-af44-4127-978c-1656a75bbb04'),
  ('83caa76b-b771-48bc-b816-6093c8bc9baa', 'b77426f1-313b-4705-8cef-ffc8410b1566'),
  ('83caa76b-b771-48bc-b816-6093c8bc9baa', 'f4ab3ec7-17fa-4562-a9d7-b0cbfaf11485'),
  ('83caa76b-b771-48bc-b816-6093c8bc9baa', '6066f565-89ac-4f0c-a63a-256c3b0f66cd'),
  ('115ae511-3e8e-4eb7-979f-8a6c8f2f024f', 'b22f2eb3-bf0f-46b3-aa68-d84a95d427fa'),
  ('4f49e68b-fc08-4913-aef5-e1a9e1e9b257', '638b3557-9ad1-4add-bcf0-33a9473b9f3d'),
  ('2780de56-a5a4-4ab5-be4f-608b4ae38b48', '05e3254e-1f03-47b2-b5d9-14a46b8ccdeb')) g (lead, member)
where s.id = g.member and s.problem is null and s.issue is null and s.decision is null
  and exists (select 1 from ops.tutorial_suggestions l
              where l.id = g.lead and l.tutorial = s.tutorial and l.decision is null and l.problem is null);

-- Each problem that waits on a person is filed, whenever it was found, while the dashboard still lists it
-- (a change Claude could not make stays listed 90 days: 20261216011500_tutorial_problems.sql).
create or replace function ops.tutorial_problem_waits(s ops.tutorial_suggestions) returns boolean
language sql stable set search_path = '' as $$
  select s.problem is null and s.tutorial is not null and s.kind in ('script', 'screen', 'voice', 'code')
    and not coalesce(s.clear, false) and s.app_asked_at is null
    and (s.decision is null or (s.decision = 'accepted' and s.fix_state = 'failed' and s.fixed_at is null))
    and coalesce(s.fix_at, s.made_at) > now() - interval '90 days'
$$;
revoke all on function ops.tutorial_problem_waits from public;
