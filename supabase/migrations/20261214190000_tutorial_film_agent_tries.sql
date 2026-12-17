-- Film agents fix films alone (decisions.md 186, amended 2026-12-14; Caleb Koster: "give agents connected to the
-- filming process more autonomy to fix problems on their own").
--
-- 1. A fix is tried up to 3 times on its own. A fix whose test film failed, whose checks failed, that did not merge
--    in a day, or whose job broke goes back to Claude with the last try's note (and the last test film), until
--    `fix_tries` reaches 3; then it waits for a person, as before.
-- 2. The nightly look may accept a waiting suggestion itself (`accept`), when it is now clear by the rule of
--    2026-12-14: a change to one video's script, screens or voice that no admin edited and no comment asked for.
-- 3. A fix still open names its video, so a run can ask for its test film again.

alter table ops.tutorial_suggestions add column if not exists fix_tries int not null default 0;
alter table ops.tutorial_suggestions drop constraint if exists tutorial_suggestions_fix_tries_check;
alter table ops.tutorial_suggestions add constraint tutorial_suggestions_fix_tries_check check (fix_tries between 0 and 100);

-- A failed fix that Claude tries again by itself: one whose test film, checks, merge or job failed, never one that
-- needs a person (a choice, the app, new setup, access, a safety check), only 3 tries in all, and only a failure of
-- the last 3 days (one from before 2026-12-14 stays with a person, as it was).
create or replace function ops.tutorial_fix_retries(s ops.tutorial_suggestions) returns boolean
language sql stable set search_path = '' as $$
  select s.fix_state = 'failed' and s.fix_tries < 3 and s.app_asked_at is null and s.fix_at > now() - interval '3 days'
    and coalesce(s.fix_note, '') ~ '^why=(filmHeld|checksFailed|tooSlow|broke)\y'
$$;
revoke all on function ops.tutorial_fix_retries from public;

-- As in 20261121233000_tutorial_fixed_elsewhere.sql, and `tries`.
create or replace function ops.tutorial_suggestion_json(s ops.tutorial_suggestions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'kind', s.kind, 'tutorial', s.tutorial, 'language', s.language, 'title', s.title, 'detail', s.detail,
    'madeAt', s.made_at, 'editedAt', s.edited_at, 'decision', s.decision, 'decidedAt', s.decided_at, 'reason', s.reason, 'clear', s.clear,
    'issue', s.issue, 'issueUrl', s.issue_url,
    'fix', case when s.fix_state is null then null else jsonb_build_object('state', s.fix_state, 'pr', s.fix_pr, 'at', s.fix_at,
      'run', s.fix_run, 'note', s.fix_note, 'tries', s.fix_tries) end,
    'app', ops.tutorial_app_json(s),
    'fixedBy', ops.tutorial_fixed_json(s),
    'pictures', s.pictures, 'after', s.after_pictures,
    'inputs', coalesce((select jsonb_agg(ops.tutorial_input_json(i) order by i.at)
      from ops.tutorial_suggestion_inputs l join ops.tutorial_inputs i on i.id = l.input where l.suggestion = s.id), '[]'::jsonb))
$$;
revoke all on function ops.tutorial_suggestion_json from public;

-- As in 20261121233000_tutorial_fixed_elsewhere.sql: `toFix` also takes a failed fix Claude tries again
-- (ops.tutorial_fix_retries), 20 minutes after it failed; `open` names the video.
create or replace function public.ops_tutorial_fixes(p_limit int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'toFix', coalesce((select jsonb_agg(ops.tutorial_suggestion_json(x.s) order by (x.s).decided_at)
      from (select s from ops.tutorial_suggestions s
            where ops.tutorial_fixable(s) and s.app_asked_at is null
              and (s.fix_state is null or (s.fix_state = 'working' and s.fix_at < now() - interval '3 hours')
                or (ops.tutorial_fix_retries(s) and s.fix_at < now() - interval '20 minutes'))
            order by s.decided_at limit least(greatest(p_limit, 0), 10)) x), '[]'::jsonb),
    'open', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'pr', s.fix_pr, 'at', s.fix_at, 'tutorial', s.tutorial) order by s.fix_at)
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

-- As in 20261116210000_tutorial_clear_fixes.sql, and each start of a try counted (`working`).
create or replace function public.ops_tutorial_fixed(p_id uuid, p_state text, p_pr int, p_run text, p_note text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  s ops.tutorial_suggestions;
  v_moves boolean;
begin
  if p_state is null or p_state not in ('working', 'open', 'merged', 'closed', 'failed', 'unneeded') then raise exception 'not a fix state' using errcode = '22023'; end if;
  select * into s from ops.tutorial_suggestions where id = p_id for update;
  if not found then return 'not_found'; end if;
  if not ops.tutorial_fixable(s) then return 'refused'; end if;
  v_moves := case p_state
      when 'working' then s.fix_state is null or s.fix_state = 'failed' or (s.fix_state = 'working' and s.fix_at < now() - interval '3 hours')
      when 'open' then (s.fix_state = 'working' or s.fix_state = 'closed') and p_pr is not null
      when 'failed' then s.fix_state = 'working' or (s.fix_state = 'open' and p_pr = s.fix_pr)
      when 'unneeded' then s.fix_state = 'working'
      else s.fix_state = 'open' and p_pr = s.fix_pr
    end;
  if not coalesce(v_moves, false) then return 'refused'; end if;
  update ops.tutorial_suggestions set fix_state = p_state, fix_at = now(),
    fix_tries = case when p_state = 'working' then least(fix_tries + 1, 100) else fix_tries end,
    fix_pr = case when p_state in ('working', 'unneeded') then null else coalesce(p_pr, fix_pr) end,
    fix_run = case when p_state in ('working', 'open', 'failed', 'unneeded') then coalesce(p_run, fix_run) else fix_run end,
    fix_note = case when p_state in ('failed', 'unneeded') then left(nullif(p_note, ''), 1000) when p_state = 'working' then null else fix_note end
  where id = p_id;
  return 'ok';
end $$;

revoke all on function public.ops_tutorial_fixes, public.ops_tutorial_fixed from public, anon, authenticated;
grant execute on function public.ops_tutorial_fixes, public.ops_tutorial_fixed to service_role;

-- As in 20261117193000_tutorial_pictures.sql, and `accept`: waiting suggestions the look now finds clear.
create or replace function public.ops_tutorial_reviewed(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_review bigint;
  v_keys jsonb := '{}'::jsonb;
  v_id uuid;
  v_sug uuid;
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
    insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, review, clear, decision, decided_at, pictures)
    values (c->>'kind', c->>'tutorial', nullif(c->>'language', ''), c->>'title', c->>'detail', v_review, v_clear,
      case when v_clear then 'accepted' end, case when v_clear then now() end, v_pictures)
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
