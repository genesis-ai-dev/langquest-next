-- Claude answers more problems of the tutorial videos alone, and closes the ones that are gone
-- (docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md).
--
-- - Each night the look answers every problem that waits: `accept` (Claude makes the change), `gone` (the fault is
--   no longer there) or `waits` (why a person must choose, shown on its card).
-- - A wrong word of the app in ONE language other than English is clear too: a `code` suggestion with that language,
--   whose fix may change only that language's words (scripts/tutorial-review-fix.mjs fixScope `words`).
-- - A problem that is gone ends as `unneeded` with `gone_at`, and its issue closes as done with why.
-- - Two fixes whose second and third try stopped at the closed first try's branch get those tries back.

alter table ops.tutorial_suggestions
  add column if not exists gone_at timestamptz,
  add column if not exists waits_at timestamptz,
  add column if not exists waits_why text;
alter table ops.tutorial_suggestions drop constraint if exists tutorial_suggestions_waits_check;
alter table ops.tutorial_suggestions add constraint tutorial_suggestions_waits_check check (
  (waits_at is null) = (waits_why is null) and (waits_why is null or length(waits_why) between 1 and 300));

-- What Claude may accept itself: a change to a video, or the app's words of one language other than English.
create or replace function ops.tutorial_clear_kind(p_kind text, p_language text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_kind in ('script', 'screen', 'voice') or (p_kind = 'code' and p_language <> 'en'), false)
$$;
revoke all on function ops.tutorial_clear_kind from public;

alter table ops.tutorial_suggestions drop constraint if exists tutorial_suggestions_clear_check;
alter table ops.tutorial_suggestions add constraint tutorial_suggestions_clear_check check (
  not clear or (decision = 'accepted' and tutorial is not null
    and (kind in ('script', 'screen', 'voice') or (kind = 'code' and language is not null and language <> 'en'))));
alter table ops.tutorial_suggestions drop constraint if exists tutorial_suggestions_decided_check;
alter table ops.tutorial_suggestions add constraint tutorial_suggestions_decided_check check (
  (decision is null) = (decided_at is null)
  and (decided_by is null or decided_at is not null)
  and (decided_at is null or decided_by is not null or clear or gone_at is not null));
alter table ops.tutorial_suggestions drop constraint if exists tutorial_suggestions_fix_check;
alter table ops.tutorial_suggestions add constraint tutorial_suggestions_fix_check check (
  (fix_state is null) = (fix_at is null)
  and (fix_state is null or (decision is not distinct from 'accepted'
    and (kind in ('script', 'screen', 'voice', 'instruction') or (kind = 'code' and (clear or gone_at is not null)))))
  and (fix_state not in ('open', 'merged', 'closed') or fix_pr is not null));
alter table ops.tutorial_suggestions drop constraint if exists tutorial_suggestions_gone_check;
alter table ops.tutorial_suggestions add constraint tutorial_suggestions_gone_check check (gone_at is null or fix_state = 'unneeded');

-- As in 20261114010000_tutorial_fixes.sql, and the app's words of one language, when Claude found them clear.
create or replace function ops.tutorial_fixable(s ops.tutorial_suggestions) returns boolean
language sql immutable set search_path = '' as $$
  select s.decision = 'accepted' and s.tutorial is not null
    and (s.kind in ('script', 'screen', 'voice', 'instruction') or (s.kind = 'code' and coalesce(s.clear, false)))
$$;
revoke all on function ops.tutorial_fixable from public;

-- An accepted change to the app that a person, or the agent team, makes: it needs an issue. Not the words Claude
-- mends itself, and not one that is gone.
create or replace function ops.tutorial_app_change(s ops.tutorial_suggestions) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(s.decision = 'accepted', false) and s.gone_at is null
    and (s.app_asked_at is not null or (s.kind = 'code' and not coalesce(s.clear, false)))
$$;
revoke all on function ops.tutorial_app_change from public;

-- Whether a comment on YouTube asked for it: anyone may write one, so a person answers it.
create or replace function ops.tutorial_from_comment(p_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from ops.tutorial_suggestion_inputs l join ops.tutorial_inputs i on i.id = l.input
    where l.suggestion = p_id and i.kind = 'comment')
$$;
revoke all on function ops.tutorial_from_comment from public;

-- As in 20261216011500_tutorial_problems.sql, and `gone` and `waits`.
create or replace function ops.tutorial_suggestion_json(s ops.tutorial_suggestions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'kind', s.kind, 'tutorial', s.tutorial, 'language', s.language, 'title', s.title, 'detail', s.detail,
    'madeAt', s.made_at, 'editedAt', s.edited_at, 'decision', s.decision, 'decidedAt', s.decided_at, 'reason', s.reason, 'clear', s.clear,
    'issue', s.issue, 'issueUrl', s.issue_url, 'problem', s.problem,
    'fix', case when s.fix_state is null then null else jsonb_build_object('state', s.fix_state, 'pr', s.fix_pr, 'at', s.fix_at,
      'run', s.fix_run, 'note', s.fix_note, 'tries', s.fix_tries) end,
    'gone', case when s.gone_at is null then null else jsonb_build_object('at', s.gone_at, 'why', s.fix_note) end,
    'waits', case when s.decision is not null or s.waits_why is null then null else jsonb_build_object('at', s.waits_at, 'why', s.waits_why) end,
    'app', ops.tutorial_app_json(s),
    'fixedBy', ops.tutorial_fixed_json(s),
    'pictures', s.pictures, 'after', s.after_pictures,
    'inputs', coalesce((select jsonb_agg(ops.tutorial_input_json(i) order by i.at)
      from ops.tutorial_suggestion_inputs l join ops.tutorial_inputs i on i.id = l.input where l.suggestion = s.id), '[]'::jsonb))
$$;
revoke all on function ops.tutorial_suggestion_json from public;

-- As in 20261216011500_tutorial_problems.sql, without the words Claude mends itself.
create or replace function public.ops_suggestions_to_file(p_limit int, p_id uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(ops.tutorial_suggestion_json(x.s) order by coalesce((x.s).decided_at, (x.s).made_at)), '[]'::jsonb)
  from (select s from ops.tutorial_suggestions s
        where s.issue is null and (p_id is null or s.id = p_id)
          and (ops.tutorial_app_change(s) or ops.tutorial_problem_waits(s))
        order by coalesce(s.decided_at, s.made_at) limit least(greatest(p_limit, 0), 100)) x
$$;

-- As in 20261216011500_tutorial_problems.sql, without the words Claude mends itself.
create or replace function public.ops_suggestion_filed(p_id uuid, p_issue text, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s ops.tutorial_suggestions;
begin
  update ops.tutorial_suggestions x set issue = p_issue, issue_url = p_url
  where x.id = p_id and x.issue is null
    and (ops.tutorial_app_change(x) or ops.tutorial_problem_waits(x))
  returning * into s;
  if not found then return; end if;
  update ops.tutorial_suggestions set issue = p_issue, issue_url = p_url where problem = p_id and issue is null;
  if s.app_asked_at is not null then
    insert into ops.user_issue_notes (issue, text, by, named, go) values (s.issue, ops.tutorial_app_note(s), s.app_asked_by, true, true);
  end if;
end $$;

-- As in 20261216011500_tutorial_problems.sql, without a problem that is gone (ops_problem_issues_gone).
create or replace function public.ops_problem_issues_to_close() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(distinct s.issue), '[]'::jsonb)
  from ops.tutorial_suggestions s
  where s.issue is not null and s.issue_closed_at is null and s.app_asked_at is null
    and (s.decision = 'rejected' or s.fix_state = 'unneeded')
    and not exists (select 1 from ops.tutorial_suggestions g where g.issue = s.issue and g.gone_at is not null)
    and not exists (select 1 from ops.tutorial_suggestions o where o.issue = s.issue
      and (o.decision is null or o.fix_state in ('working', 'open') or (o.fix_state = 'failed' and o.fixed_at is null)
        or o.app_asked_at is not null))
$$;

-- The issues of problems whose fault is gone, to close as done, each with why: every suggestion of the problem has
-- ended, none is on its way, and none went to the agent team (its pull request closes that issue).
create or replace function public.ops_problem_issues_gone() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('issue', x.issue, 'why', x.why) order by x.issue), '[]'::jsonb)
  from (select s.issue, jsonb_agg(distinct s.fix_note) as why
        from ops.tutorial_suggestions s
        where s.issue is not null and s.issue_closed_at is null and s.gone_at is not null
          and not exists (select 1 from ops.tutorial_suggestions o where o.issue = s.issue
            and (o.decision is null or o.app_asked_at is not null or o.fix_state in ('working', 'open')
              or (o.fix_state is null and o.decision = 'accepted') or (o.fix_state = 'failed' and o.fixed_at is null)))
        group by s.issue) x
$$;

-- As in 20261216011500_tutorial_problems.sql: `unfiled` without the words Claude mends itself.
create or replace function diag.ops_tutorial_feedback() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'suggestions', coalesce((select jsonb_agg(ops.tutorial_suggestion_json(x.s) order by (x.s).decision nulls first, (x.s).made_at desc)
      from (select s from ops.tutorial_suggestions s
            where s.decision is null or s.decided_at > now() - interval '30 days' or s.fix_state in ('working', 'open')
               or (ops.tutorial_fixable(s) and s.fix_state is null)
               or (s.fix_state = 'failed' and s.fixed_at is null and s.fix_at > now() - interval '90 days')
            order by s.decision nulls first, s.made_at desc limit 300) x), '[]'::jsonb),
    'inputs', coalesce((select jsonb_agg(ops.tutorial_input_json(x.i) order by (x.i).at desc)
      from (select i from ops.tutorial_inputs i
            where i.looked_at is null
               or (i.outcome is not null and i.looked_at > now() - interval '30 days'
                   and not exists (select 1 from ops.tutorial_suggestion_inputs l where l.input = i.id))
            order by i.at desc limit 300) x), '[]'::jsonb),
    'waiting', (select count(*) from ops.tutorial_inputs where looked_at is null),
    'open', (select count(*) from ops.tutorial_suggestions where decision is null),
    'unfiled', (select count(*) from ops.tutorial_suggestions s where ops.tutorial_app_change(s) and s.issue is null),
    'toFix', (select count(*) from ops.tutorial_suggestions s where ops.tutorial_fixable(s) and s.fix_state is null),
    'fixing', (select count(*) from ops.tutorial_suggestions where fix_state = 'working'),
    'toMerge', (select count(*) from ops.tutorial_suggestions where fix_state = 'open'),
    'last', (select jsonb_build_object('at', r.at, 'sha', r.sha, 'runUrl', r.run_url, 'looked', r.looked, 'suggested', r.suggested, 'code', r.code)
      from ops.tutorial_reviews r order by r.at desc, r.id desc limit 1),
    'videos', coalesce((select jsonb_agg(jsonb_build_object('tutorial', t.tutorial, 'title', t.title,
        'about', nullif(left(btrim(split_part(coalesce(t.description, ''), E'\n', 1)), 300), '')) order by t.title)
      from (select distinct on (tutorial) tutorial, title, description from ops.tutorial_videos where language = 'en' order by tutorial, made_at desc) t), '[]'::jsonb)
  )
$$;
revoke all on function diag.ops_tutorial_feedback from public;
grant execute on function diag.ops_tutorial_feedback to diag_reader;

-- As in 20261216011500_tutorial_problems.sql, and: `clear` and `accept` also take the app's words of one language;
-- `gone` ends a problem whose fault is no longer there; `waits` keeps why a person must choose.
create or replace function public.ops_tutorial_reviewed(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_review bigint;
  v_keys jsonb := '{}'::jsonb;
  v_id uuid;
  v_sug uuid;
  v_lead ops.tutorial_suggestions;
  v_ref text;
  v_clear boolean;
  v_pictures jsonb;
  v_title text;
  v_detail text;
  v_skipped int := 0;
  v_code int := 0;
  v_suggested int := 0;
  v_looked int := 0;
  v_pictured int := 0;
  v_accepted int := 0;
  v_gone int := 0;
  v_waits int := 0;
  c jsonb;
begin
  delete from ops.tutorial_reviews where at < now() - interval '1 year';
  delete from ops.tutorial_suggestions where decided_at < now() - interval '1 year';
  insert into ops.tutorial_reviews (sha, run_url) values (p->>'sha', p->>'runUrl') returning id into v_review;

  for c in select * from jsonb_array_elements(coalesce(p->'code', '[]'::jsonb)) loop
    insert into ops.tutorial_inputs (kind, ref, tutorial, pr, text, english, at, looked_at)
    values ('code', c->>'sha', c->>'tutorial', (c->>'pr')::int, c->>'title', c->>'english', (c->>'at')::timestamptz, now())
    on conflict (ref, tutorial) where kind = 'code' do update set english = excluded.english
    returning id into v_id;
    v_keys := v_keys || jsonb_build_object(c->>'key', v_id);
    v_code := v_code + 1;
  end loop;

  for c in select * from jsonb_array_elements(coalesce(p->'comments', '[]'::jsonb)) loop
    update ops.tutorial_inputs set english = c->>'english', reply = nullif(c->>'reply', ''), reply_english = nullif(c->>'replyEnglish', '')
    where id = (c->>'id')::uuid and kind = 'comment';
    if not found then v_skipped := v_skipped + 1; end if;
  end loop;

  for c in select * from jsonb_array_elements(coalesce(p->'looked', '[]'::jsonb)) loop
    update ops.tutorial_inputs set looked_at = now(), outcome = nullif(c->>'outcome', '')
    where id = coalesce((v_keys->>(c->>'input'))::uuid, case when c->>'input' ~ '^[0-9a-f-]{36}$' then (c->>'input')::uuid end);
    if found then v_looked := v_looked + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  for c in select * from jsonb_array_elements(coalesce(p->'suggestions', '[]'::jsonb)) loop
    v_clear := coalesce((c->>'clear')::boolean, false) and c->>'tutorial' is not null
      and ops.tutorial_clear_kind(c->>'kind', nullif(c->>'language', ''));
    v_pictures := coalesce(c->'pictures', '[]'::jsonb);
    if not ops.tutorial_pictures_ok(v_pictures) then
      v_pictures := '[]'::jsonb;
      v_skipped := v_skipped + 1;
    end if;
    -- `same`: an open suggestion this one repeats (the same problem in another language, or seen again): it joins
    -- that suggestion's problem, and its Linear issue, as one card.
    v_lead := null;
    if c->>'same' ~ '^[0-9a-f-]{36}$' then
      select l.* into v_lead from ops.tutorial_suggestions x join ops.tutorial_suggestions l on l.id = coalesce(x.problem, x.id)
      where x.id = (c->>'same')::uuid and l.tutorial = c->>'tutorial'
        -- A problem that ended, its issue closed, stays ended: the same fault seen again is a new problem.
        and l.issue_closed_at is null;
    end if;
    insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, review, clear, decision, decided_at, pictures, problem, issue, issue_url)
    values (c->>'kind', c->>'tutorial', nullif(c->>'language', ''), c->>'title', c->>'detail', v_review, v_clear,
      case when v_clear then 'accepted' end, case when v_clear then now() end, v_pictures, v_lead.id, v_lead.issue, v_lead.issue_url)
    returning id into v_sug;
    v_suggested := v_suggested + 1;
    for v_ref in select jsonb_array_elements_text(coalesce(c->'inputs', '[]'::jsonb)) loop
      v_id := coalesce((v_keys->>v_ref)::uuid, case when v_ref ~ '^[0-9a-f-]{36}$' then v_ref::uuid end);
      if v_id is not null and exists (select 1 from ops.tutorial_inputs where id = v_id) then
        insert into ops.tutorial_suggestion_inputs (suggestion, input) values (v_sug, v_id) on conflict do nothing;
        update ops.tutorial_inputs set looked_at = coalesce(looked_at, now()) where id = v_id;
      else
        v_skipped := v_skipped + 1;
      end if;
    end loop;
  end loop;

  for c in select * from jsonb_array_elements(coalesce(p->'attach', '[]'::jsonb)) loop
    if not exists (select 1 from ops.tutorial_suggestions where id = (c->>'suggestion')::uuid and decision is null) then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    for v_ref in select jsonb_array_elements_text(coalesce(c->'inputs', '[]'::jsonb)) loop
      v_id := coalesce((v_keys->>v_ref)::uuid, case when v_ref ~ '^[0-9a-f-]{36}$' then v_ref::uuid end);
      if v_id is not null and exists (select 1 from ops.tutorial_inputs where id = v_id) then
        insert into ops.tutorial_suggestion_inputs (suggestion, input) values ((c->>'suggestion')::uuid, v_id) on conflict do nothing;
        update ops.tutorial_inputs set looked_at = coalesce(looked_at, now()) where id = v_id;
      else
        v_skipped := v_skipped + 1;
      end if;
    end loop;
  end loop;

  for c in select * from jsonb_array_elements(coalesce(p->'pictures', '[]'::jsonb)) loop
    v_pictures := coalesce(c->'pictures', '[]'::jsonb);
    v_title := nullif(btrim(c->>'title'), '');
    v_detail := nullif(btrim(c->>'detail'), '');
    if coalesce(c->>'suggestion' !~ '^[0-9a-f-]{36}$', true) or not ops.tutorial_pictures_ok(v_pictures)
       or length(v_title) > 200 or length(v_detail) > 4000 then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    if jsonb_array_length(v_pictures) = 0 and (v_title is null and v_detail is null or coalesce(c->>'when', 'now') = 'after') then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    if coalesce(c->>'when', 'now') = 'after' then
      update ops.tutorial_suggestions set after_pictures = v_pictures where id = (c->>'suggestion')::uuid and fix_state = 'merged';
    else
      -- New words only while it waits for a person and no admin edited it; an admin's own words always stay.
      update ops.tutorial_suggestions set
        pictures = case when jsonb_array_length(v_pictures) > 0 and (decision is null or pictures = '[]'::jsonb) then v_pictures else pictures end,
        title = case when decision is null and edited_at is null then coalesce(v_title, title) else title end,
        detail = case when decision is null and edited_at is null then coalesce(v_detail, detail) else detail end
      where id = (c->>'suggestion')::uuid
        and ((jsonb_array_length(v_pictures) > 0 and (decision is null or pictures = '[]'::jsonb))
          or ((v_title is not null or v_detail is not null) and decision is null and edited_at is null));
    end if;
    if found then v_pictured := v_pictured + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  -- A waiting suggestion the look now finds clear: Claude accepts it itself, as it would a new one, only when it
  -- changes one video's script, screens or voice, or the app's words of one language other than English, no admin
  -- edited it, and no comment asked for it. A code suggestion with no language yet takes the one the look names.
  -- One change to a video for a problem at a time: its repeats wait for that one.
  for c in select * from jsonb_array_elements(coalesce(p->'accept', '[]'::jsonb)) loop
    update ops.tutorial_suggestions s set clear = true, decision = 'accepted', decided_at = now(),
      language = case when s.kind = 'code' then coalesce(s.language, nullif(c->>'language', '')) else s.language end,
      waits_at = null, waits_why = null,
      reason = 'Claude found it clear in its nightly look (decisions.md 186, amended 2026-12-14 and 2026-12-22).'
    where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
      and s.decision is null and s.edited_at is null and s.tutorial is not null
      and ops.tutorial_clear_kind(s.kind, coalesce(s.language, nullif(c->>'language', '')))
      and not ops.tutorial_from_comment(s.id)
      and (s.kind = 'code' or not exists (select 1 from ops.tutorial_suggestions o
        where coalesce(o.problem, o.id) = coalesce(s.problem, s.id) and o.id <> s.id and o.kind <> 'code'
          and ops.tutorial_fixable(o) and (o.fix_state is null or o.fix_state in ('working', 'open'))));
    if found then v_accepted := v_accepted + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  -- A problem whose fault the look no longer finds (the workflow checked that a newer film or a merged change shows
  -- it, scripts/tutorial-review.mjs goneRefusal): it ends with no change needed, and its issue closes as done.
  for c in select * from jsonb_array_elements(coalesce(p->'gone', '[]'::jsonb)) loop
    update ops.tutorial_suggestions s set gone_at = now(), waits_at = null, waits_why = null,
      decision = 'accepted', decided_at = coalesce(s.decided_at, now()),
      fix_state = 'unneeded', fix_at = now(), fix_note = left(btrim(c->>'why'), 1000)
    where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
      and nullif(btrim(c->>'why'), '') is not null
      and (s.decision is null or (s.decision = 'accepted' and s.fix_state = 'failed'))
      and s.kind in ('script', 'screen', 'voice', 'code') and s.tutorial is not null and s.app_asked_at is null
      and not ops.tutorial_from_comment(s.id);
    if found then v_gone := v_gone + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  -- Why each of the others waits on a person, for its card.
  for c in select * from jsonb_array_elements(coalesce(p->'waits', '[]'::jsonb)) loop
    update ops.tutorial_suggestions s set waits_at = now(), waits_why = left(btrim(c->>'why'), 300)
    where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
      and s.decision is null and nullif(btrim(c->>'why'), '') is not null;
    if found then v_waits := v_waits + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  update ops.tutorial_reviews set looked = v_looked, suggested = v_suggested, code = v_code where id = v_review;
  return jsonb_build_object('review', v_review, 'code', v_code, 'looked', v_looked, 'suggested', v_suggested, 'pictured', v_pictured, 'accepted', v_accepted, 'gone', v_gone, 'waits', v_waits, 'skipped', v_skipped);
end $$;

-- As in 20261214190000_tutorial_film_agent_tries.sql: `open` also says the fault, to look for it in the test film.
create or replace function public.ops_tutorial_fixes(p_limit int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'toFix', coalesce((select jsonb_agg(ops.tutorial_suggestion_json(x.s) order by (x.s).decided_at)
      from (select s from ops.tutorial_suggestions s
            where ops.tutorial_fixable(s) and s.app_asked_at is null
              and (s.fix_state is null or (s.fix_state = 'working' and s.fix_at < now() - interval '3 hours')
                or (ops.tutorial_fix_retries(s) and s.fix_at < now() - interval '20 minutes'))
            order by s.decided_at limit least(greatest(p_limit, 0), 10)) x), '[]'::jsonb),
    'open', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'pr', s.fix_pr, 'at', s.fix_at, 'tutorial', s.tutorial,
        'language', s.language, 'title', s.title, 'detail', s.detail) order by s.fix_at)
      from ops.tutorial_suggestions s where s.fix_state = 'open'), '[]'::jsonb),
    'refilm', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'tutorial', s.tutorial, 'language', s.language, 'pr', x.pr) order by s.app_asked_at)
      from ops.tutorial_suggestions s join ops.user_issue_fixes x on x.issue = s.issue and x.at >= s.app_asked_at and x.pr is not null
      where s.app_asked_at > now() - interval '30 days' and s.app_refilm_at is null), '[]'::jsonb),
    'failed', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'tutorial', s.tutorial, 'language', s.language,
        'fixAt', s.fix_at, 'note', s.fix_note, 'filmedAt', f.made_at) order by s.fix_at)
      from ops.tutorial_suggestions s
      cross join lateral (select max(v.made_at) as made_at from ops.tutorial_videos v
        where v.tutorial = s.tutorial and v.language = coalesce(s.language, 'en')) f
      where s.fix_state = 'failed' and s.fix_at > now() - interval '30 days' and s.app_asked_at is null and s.tutorial is not null
        and (s.fixed_at is null or s.fixed_merged_at <= s.fix_at) and f.made_at > s.fix_at), '[]'::jsonb)
  )
$$;
revoke all on function public.ops_tutorial_fixes from public, anon, authenticated;
grant execute on function public.ops_tutorial_fixes to service_role;

revoke all on function public.ops_suggestions_to_file, public.ops_suggestion_filed, public.ops_problem_issues_to_close,
  public.ops_problem_issues_gone, public.ops_tutorial_reviewed from public, anon, authenticated;
grant execute on function public.ops_suggestions_to_file, public.ops_suggestion_filed, public.ops_problem_issues_to_close,
  public.ops_problem_issues_gone, public.ops_tutorial_reviewed to service_role;

-- A second and third try that never ran: the closed first try's branch was still there, so each stopped at once.
-- They are given back: the fix run takes the change again.
update ops.tutorial_suggestions set fix_tries = 1, fix_at = now()
where fix_state = 'failed' and fix_tries >= 2 and app_asked_at is null and fixed_at is null
  and fix_note ~ '^why=broke' and fix_note like '%The branch tutorial-fix/% is there already.%'
  and fix_at > now() - interval '14 days';
