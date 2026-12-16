-- One card for each problem of a tutorial video, with its own Linear issue (decisions.md 186, amended 2026-12-16;
-- docs/decisions/2026-12-16-one-card-and-one-issue-for-each-video-problem.md).
--
-- A problem is a suggestion (its lead) and the suggestions that repeat it (`problem` names the lead): the same
-- problem in another language's film, or the same problem seen again on a later night. The nightly look names the
-- one it repeats (`same`), the dashboard draws them as one card, and an answer on the card answers them all.
-- Each problem that waits on a person is filed in Linear, once: its issue is the lead's, and each repeat keeps it
-- too, so a fix's pull request names it. A problem rejected, or kept as it is, closes its issue as canceled.

alter table ops.tutorial_suggestions add column if not exists problem uuid references ops.tutorial_suggestions (id) on delete set null;
alter table ops.tutorial_suggestions add column if not exists issue_closed_at timestamptz;
create index if not exists tutorial_suggestions_problem on ops.tutorial_suggestions (problem) where problem is not null;

-- An issue was only for an accepted change to the app (20261121223000_tutorial_fix_in_app.sql); now each problem of
-- a video has one from the night it waits on a person, and keeps it once answered.
alter table ops.tutorial_suggestions drop constraint if exists tutorial_suggestions_issue_kind_check;
alter table ops.tutorial_suggestions add constraint tutorial_suggestions_issue_kind_check
  check (issue is null or kind in ('script', 'screen', 'voice', 'code') or app_asked_at is not null);

-- A problem filed in Linear when it waits on a person: a suggestion to answer, or a change Claude could not make.
-- Only problems from now on: those that waited before are filed only after an admin says so (a later migration
-- moves the date).
create or replace function ops.tutorial_problem_waits(s ops.tutorial_suggestions) returns boolean
language sql stable set search_path = '' as $$
  select s.problem is null and s.tutorial is not null and s.kind in ('script', 'screen', 'voice', 'code')
    and not coalesce(s.clear, false) and s.app_asked_at is null
    and (s.decision is null or (s.decision = 'accepted' and s.fix_state = 'failed' and s.fixed_at is null))
    and coalesce(s.fix_at, s.made_at) >= timestamptz '2026-12-16 00:00:00+00'
$$;
revoke all on function ops.tutorial_problem_waits from public;

-- As in 20261214190000_tutorial_film_agent_tries.sql, and the problem: its lead, and the lead's issue.
create or replace function ops.tutorial_suggestion_json(s ops.tutorial_suggestions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'kind', s.kind, 'tutorial', s.tutorial, 'language', s.language, 'title', s.title, 'detail', s.detail,
    'madeAt', s.made_at, 'editedAt', s.edited_at, 'decision', s.decision, 'decidedAt', s.decided_at, 'reason', s.reason, 'clear', s.clear,
    'issue', s.issue, 'issueUrl', s.issue_url, 'problem', s.problem,
    'fix', case when s.fix_state is null then null else jsonb_build_object('state', s.fix_state, 'pr', s.fix_pr, 'at', s.fix_at,
      'run', s.fix_run, 'note', s.fix_note, 'tries', s.fix_tries) end,
    'app', ops.tutorial_app_json(s),
    'fixedBy', ops.tutorial_fixed_json(s),
    'pictures', s.pictures, 'after', s.after_pictures,
    'inputs', coalesce((select jsonb_agg(ops.tutorial_input_json(i) order by i.at)
      from ops.tutorial_suggestion_inputs l join ops.tutorial_inputs i on i.id = l.input where l.suggestion = s.id), '[]'::jsonb))
$$;
revoke all on function ops.tutorial_suggestion_json from public;

-- As in 20261121223000_tutorial_fix_in_app.sql, and each problem that waits on a person.
create or replace function public.ops_suggestions_to_file(p_limit int, p_id uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(ops.tutorial_suggestion_json(x.s) order by coalesce((x.s).decided_at, (x.s).made_at)), '[]'::jsonb)
  from (select s from ops.tutorial_suggestions s
        where s.issue is null and (p_id is null or s.id = p_id)
          and (((s.kind = 'code' or s.app_asked_at is not null) and s.decision = 'accepted') or ops.tutorial_problem_waits(s))
        order by coalesce(s.decided_at, s.made_at) limit least(greatest(p_limit, 0), 100)) x
$$;

-- As in 20261121223000_tutorial_fix_in_app.sql, for each problem that waits on a person too; the repeats of a
-- problem keep its issue.
create or replace function public.ops_suggestion_filed(p_id uuid, p_issue text, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s ops.tutorial_suggestions;
begin
  update ops.tutorial_suggestions x set issue = p_issue, issue_url = p_url
  where x.id = p_id and x.issue is null
    and (((x.kind = 'code' or x.app_asked_at is not null) and x.decision = 'accepted') or ops.tutorial_problem_waits(x))
  returning * into s;
  if not found then return; end if;
  update ops.tutorial_suggestions set issue = p_issue, issue_url = p_url where problem = p_id and issue is null;
  if s.app_asked_at is not null then
    insert into ops.user_issue_notes (issue, text, by, named, go) values (s.issue, ops.tutorial_app_note(s), s.app_asked_by, true, true);
  end if;
end $$;

-- As in 20261029120000_tutorial_feedback.sql, and: an answer on a problem's card answers its repeats that wait
-- too; the answer says the problem's issue (filed already, or null).
create or replace function public.ops_suggestion_decide(p_id uuid, p_decision text, p_detail text, p_reason text, p_by uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s ops.tutorial_suggestions;
  v_edit boolean;
begin
  if p_decision not in ('accepted', 'rejected', 'edited') then raise exception 'not a decision' using errcode = '22023'; end if;
  select * into s from ops.tutorial_suggestions where id = p_id for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  if s.decision is not null then return jsonb_build_object('result', 'decided', 'kind', s.kind); end if;
  v_edit := p_detail is not null and p_detail <> s.detail;
  if p_decision = 'edited' and p_detail is null then raise exception 'no detail' using errcode = '22023'; end if;
  update ops.tutorial_suggestions set
    detail = coalesce(p_detail, detail),
    edited_at = case when v_edit then now() else edited_at end,
    edited_by = case when v_edit then p_by else edited_by end,
    decision = case when p_decision = 'edited' then null else p_decision end,
    decided_at = case when p_decision = 'edited' then null else now() end,
    decided_by = case when p_decision = 'edited' then null else p_by end,
    reason = case when p_decision = 'edited' then reason else nullif(p_reason, '') end
  where id = p_id;
  if p_decision <> 'edited' then
    update ops.tutorial_suggestions set decision = p_decision, decided_at = now(), decided_by = p_by, reason = nullif(p_reason, '')
    where problem = p_id and decision is null;
  end if;
  return jsonb_build_object('result', p_decision, 'kind', s.kind, 'issue', s.issue);
end $$;

-- The issues of problems that ended with no change (rejected, or kept as it is: no change needed), to close as
-- canceled once, by the comments job; an issue a fix's pull request names closes when it merges.
create or replace function public.ops_problem_issues_to_close() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(distinct s.issue), '[]'::jsonb)
  from ops.tutorial_suggestions s
  where s.issue is not null and s.issue_closed_at is null and s.app_asked_at is null
    and (s.decision = 'rejected' or s.fix_state = 'unneeded')
    and not exists (select 1 from ops.tutorial_suggestions o where o.issue = s.issue
      and (o.decision is null or o.fix_state in ('working', 'open') or (o.fix_state = 'failed' and o.fixed_at is null)
        or o.app_asked_at is not null))
$$;

create or replace function public.ops_problem_issue_closed(p_issue text) returns void
language sql security definer set search_path = '' as $$
  update ops.tutorial_suggestions set issue_closed_at = now() where issue = p_issue and issue_closed_at is null
$$;

revoke all on function public.ops_suggestions_to_file, public.ops_suggestion_filed, public.ops_suggestion_decide,
  public.ops_problem_issues_to_close, public.ops_problem_issue_closed from public, anon, authenticated;
grant execute on function public.ops_suggestions_to_file, public.ops_suggestion_filed, public.ops_suggestion_decide,
  public.ops_problem_issues_to_close, public.ops_problem_issue_closed to service_role;

-- As in 20261114010000_tutorial_fixes.sql, and: a change Claude could not make stays listed for 90 days, until an
-- admin answers it (it left the list 30 days after it was accepted, still waiting); each video says what it
-- teaches, from the first line of its English description.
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
    'unfiled', (select count(*) from ops.tutorial_suggestions where kind = 'code' and decision = 'accepted' and issue is null),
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

-- As in 20261214190000_tutorial_film_agent_tries.sql, and `same`: a new suggestion that repeats an open one joins its problem.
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
    v_clear := coalesce((c->>'clear')::boolean, false) and c->>'kind' in ('script', 'screen', 'voice') and c->>'tutorial' is not null;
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
      where x.id = (c->>'same')::uuid and l.tutorial = c->>'tutorial';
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

  -- A waiting suggestion the look now finds clear (decisions.md 186, amended 2026-12-14): Claude accepts it itself,
  -- as it would a new one, only when it changes one video's script, screens or voice, no admin edited it, and no
  -- comment asked for it.
  for c in select * from jsonb_array_elements(coalesce(p->'accept', '[]'::jsonb)) loop
    update ops.tutorial_suggestions s set clear = true, decision = 'accepted', decided_at = now(),
      reason = 'Claude found it clear in its nightly look (decisions.md 186, amended 2026-12-14).'
    where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
      and s.decision is null and s.edited_at is null and s.kind in ('script', 'screen', 'voice') and s.tutorial is not null
      and not exists (select 1 from ops.tutorial_suggestion_inputs l join ops.tutorial_inputs i on i.id = l.input
        where l.suggestion = s.id and i.kind = 'comment');
    if found then v_accepted := v_accepted + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  update ops.tutorial_reviews set looked = v_looked, suggested = v_suggested, code = v_code where id = v_review;
  return jsonb_build_object('review', v_review, 'code', v_code, 'looked', v_looked, 'suggested', v_suggested, 'pictured', v_pictured, 'accepted', v_accepted, 'skipped', v_skipped);
end $$;

revoke all on function public.ops_tutorial_reviewed from public, anon, authenticated;
grant execute on function public.ops_tutorial_reviewed to service_role;

-- Caleb's instruction of 2026-12-15 23:47 UTC on "Choose the app's language" ("Keep as is - I don't care about a cut
-- off letter g."): Claude made no change, as he asked, but the fix run kept it as "did not understand". It is the
-- end of the problem of the cut-off G (suggestion c25cbc70, 2026-11-13): no change needed.
update ops.tutorial_suggestions set problem = 'c25cbc70-0416-4d18-96f1-40efe67dbb1f'
where id = 'dba30bff-2729-4af6-a2fb-8cc301386acd' and exists (select 1 from ops.tutorial_suggestions where id = 'c25cbc70-0416-4d18-96f1-40efe67dbb1f');
update ops.tutorial_suggestions set fix_state = 'unneeded', fix_at = now(),
  fix_note = 'An admin said to keep the video as it is: the cut-off bottom of the G is accepted. No change.'
where id in ('dba30bff-2729-4af6-a2fb-8cc301386acd') and fix_state = 'failed';
-- The suggestion stays accepted (a fix state needs an accepted suggestion: tutorial_suggestions_fix_check); its
-- change ends as not needed.
update ops.tutorial_suggestions set fix_state = 'unneeded', fix_at = now(),
  fix_note = 'An admin said to keep the video as it is (2026-12-15): the cut-off bottom of the G is accepted. No change.'
where id = 'c25cbc70-0416-4d18-96f1-40efe67dbb1f' and fix_state = 'failed';
