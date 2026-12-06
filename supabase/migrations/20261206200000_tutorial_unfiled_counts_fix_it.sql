-- The ops dashboard counts every suggestion that waits for Linear (LAN-331). Since
-- 20261121223000_tutorial_fix_in_app.sql, Fix it on any suggestion about the app (an instruction, a
-- screen, a script) is filed in Linear as an accepted code change is (ops_suggestions_to_file), but the
-- dashboard's `unfiled` still counted only accepted code changes. On 2026-11-24 admins tapped Fix it on
-- four code changes and one instruction; the comments job counted five waiting each night, and the
-- dashboard said four. `unfiled` now uses the job's own filter.
--
-- As in 20261114010000_tutorial_fixes.sql, and `unfiled` as ops_suggestions_to_file selects.
create or replace function diag.ops_tutorial_feedback() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'suggestions', coalesce((select jsonb_agg(ops.tutorial_suggestion_json(x.s) order by (x.s).decision nulls first, (x.s).made_at desc)
      from (select s from ops.tutorial_suggestions s
            where s.decision is null or s.decided_at > now() - interval '30 days' or s.fix_state in ('working', 'open')
               or (ops.tutorial_fixable(s) and s.fix_state is null)
            order by s.decision nulls first, s.made_at desc limit 300) x), '[]'::jsonb),
    'inputs', coalesce((select jsonb_agg(ops.tutorial_input_json(x.i) order by (x.i).at desc)
      from (select i from ops.tutorial_inputs i
            where i.looked_at is null
               or (i.outcome is not null and i.looked_at > now() - interval '30 days'
                   and not exists (select 1 from ops.tutorial_suggestion_inputs l where l.input = i.id))
            order by i.at desc limit 300) x), '[]'::jsonb),
    'waiting', (select count(*) from ops.tutorial_inputs where looked_at is null),
    'open', (select count(*) from ops.tutorial_suggestions where decision is null),
    'unfiled', (select count(*) from ops.tutorial_suggestions s
      where (s.kind = 'code' or s.app_asked_at is not null) and s.decision = 'accepted' and s.issue is null),
    'toFix', (select count(*) from ops.tutorial_suggestions s where ops.tutorial_fixable(s) and s.fix_state is null),
    'fixing', (select count(*) from ops.tutorial_suggestions where fix_state = 'working'),
    'toMerge', (select count(*) from ops.tutorial_suggestions where fix_state = 'open'),
    'last', (select jsonb_build_object('at', r.at, 'sha', r.sha, 'runUrl', r.run_url, 'looked', r.looked, 'suggested', r.suggested, 'code', r.code)
      from ops.tutorial_reviews r order by r.at desc, r.id desc limit 1),
    'videos', coalesce((select jsonb_agg(jsonb_build_object('tutorial', t.tutorial, 'title', t.title) order by t.title)
      from (select distinct on (tutorial) tutorial, title from ops.tutorial_videos where language = 'en' order by tutorial, made_at desc) t), '[]'::jsonb)
  )
$$;
revoke all on function diag.ops_tutorial_feedback from public;
grant execute on function diag.ops_tutorial_feedback to diag_reader;
