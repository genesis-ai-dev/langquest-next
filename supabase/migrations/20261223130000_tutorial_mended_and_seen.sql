-- What Claude's nightly look finds that asks nothing of a person
-- (docs/decisions/2026-12-22-the-look-reads-every-waiting-problem-again.md, amended 2026-12-23). On its first night with
-- the last change, 7 of the 15 problems it left to a person had nothing to choose: another change had mended them and no
-- film showed it yet, or nothing was wrong. And one question about a video stood again for all its stopped films.
--
-- - `mended_at`, `mended_sha`: the change on main that already mended a waiting suggestion; the next film shows it.
-- - `seen_in`: the languages whose film a look saw the same fault in, each with when.
-- Both come in ops_tutorial_reviewed's `mended` and `sameFault`, and go out in ops.tutorial_suggestion_json.

alter table ops.tutorial_suggestions
  add column if not exists mended_at timestamptz,
  add column if not exists mended_sha text,
  add column if not exists seen_in jsonb not null default '{}'::jsonb;
alter table ops.tutorial_suggestions drop constraint if exists tutorial_suggestions_mended_check;
alter table ops.tutorial_suggestions add constraint tutorial_suggestions_mended_check check (
  (mended_at is null) = (mended_sha is null) and (mended_sha is null or mended_sha ~ '^[0-9a-f]{40}$') and jsonb_typeof(seen_in) = 'object');

-- As in 20261223033000_tutorial_changes_again.sql, and `mended` and `seenIn`.
create or replace function ops.tutorial_suggestion_json(s ops.tutorial_suggestions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'kind', s.kind, 'tutorial', s.tutorial, 'language', s.language, 'title', s.title, 'detail', s.detail,
    'madeAt', s.made_at, 'editedAt', s.edited_at, 'decision', s.decision, 'decidedAt', s.decided_at, 'reason', s.reason, 'clear', s.clear,
    'issue', s.issue, 'issueUrl', s.issue_url, 'problem', s.problem,
    'fix', case when s.fix_state is null then null else jsonb_build_object('state', s.fix_state, 'pr', s.fix_pr, 'at', s.fix_at,
      'run', s.fix_run, 'note', s.fix_note, 'tries', s.fix_tries, 'again', s.fix_again_at) end,
    'gone', case when s.gone_at is null then null else jsonb_build_object('at', s.gone_at, 'why', s.fix_note) end,
    'waits', case when s.waits_why is null or (s.decision is not null and s.fix_state is distinct from 'failed') then null else jsonb_build_object('at', s.waits_at, 'why', s.waits_why) end,
    'mended', case when s.decision is not null or s.mended_at is null then null else jsonb_build_object('at', s.mended_at, 'sha', s.mended_sha) end,
    'seenIn', s.seen_in,
    'app', ops.tutorial_app_json(s),
    'fixedBy', ops.tutorial_fixed_json(s),
    'pictures', s.pictures, 'after', s.after_pictures,
    'inputs', coalesce((select jsonb_agg(ops.tutorial_input_json(i) order by i.at)
      from ops.tutorial_suggestion_inputs l join ops.tutorial_inputs i on i.id = l.input where l.suggestion = s.id), '[]'::jsonb))
$$;
revoke all on function ops.tutorial_suggestion_json from public;

-- As in 20261223033000_tutorial_changes_again.sql, and `mended` and `sameFault`; any other answer takes `mended` back.
create or replace function public.ops_tutorial_reviewed(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_app_reason constant text := 'Claude found a fault of the app in its nightly look and handed it to the agent team (docs/decisions/2026-12-22-film-checks-hand-app-faults-to-the-fix-team.md).';
  v_review bigint;
  v_keys jsonb := '{}'::jsonb;
  v_id uuid;
  v_sug uuid;
  v_lead ops.tutorial_suggestions;
  v_ref text;
  v_clear boolean;
  v_app boolean;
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
  v_to_app int := 0;
  v_mended int := 0;
  v_handed ops.tutorial_suggestions;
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
    -- `app`: a fault of the app itself that Claude hands to the agent team; never what a comment asked for, and not a
    -- repeat (its problem's lead is handed over with `accept`).
    v_app := not v_clear and coalesce((c->>'app')::boolean, false) and c->>'tutorial' is not null and c->>'kind' = 'code'
      and nullif(c->>'same', '') is null
      and not exists (select 1 from jsonb_array_elements_text(coalesce(c->'inputs', '[]'::jsonb)) r
        join ops.tutorial_inputs i on i.id::text = r and i.kind = 'comment');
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
    insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, review, clear, decision, decided_at, pictures, problem, issue, issue_url,
      app_asked_at, app_by_claude, app_handed, reason)
    values (c->>'kind', c->>'tutorial', nullif(c->>'language', ''), c->>'title', c->>'detail', v_review, v_clear,
      case when v_clear or v_app then 'accepted' end, case when v_clear or v_app then now() end, v_pictures, v_lead.id, v_lead.issue, v_lead.issue_url,
      case when v_app then now() end, v_app, v_app, case when v_app then c_app_reason end)
    returning id into v_sug;
    v_suggested := v_suggested + 1;
    if v_app then v_to_app := v_to_app + 1; end if;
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
    -- `app`: the cause is in the app. The agent team gets it, as after an admin's Fix it, and its fix merges on the
    -- team's rule. Also a change Claude accepted itself that failed. One fix in the app for a problem at a time.
    if coalesce((c->>'app')::boolean, false) then
      v_handed := null;
      update ops.tutorial_suggestions s set decision = 'accepted', decided_at = coalesce(s.decided_at, now()),
        app_asked_at = now(), app_by_claude = true, app_handed = true, waits_at = null, waits_why = null, mended_at = null, mended_sha = null, reason = c_app_reason
      where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
        and s.kind in ('script', 'screen', 'voice', 'code') and s.tutorial is not null and s.edited_at is null
        and s.app_asked_at is null and s.issue_closed_at is null
        and (s.decision is null or (s.decision = 'accepted' and s.decided_by is null and s.fix_state = 'failed' and s.fixed_at is null))
        and not ops.tutorial_from_comment(s.id)
        and not exists (select 1 from ops.tutorial_suggestions o
          where coalesce(o.problem, o.id) = coalesce(s.problem, s.id) and o.id <> s.id
            and ((o.app_asked_at is not null and o.app_refilm_at is null) or o.fix_state in ('working', 'open')))
      returning s.* into v_handed;
      if v_handed.id is not null then
        perform ops.tutorial_hand_over(v_handed);
        v_to_app := v_to_app + 1;
      else
        v_skipped := v_skipped + 1;
      end if;
      continue;
    end if;
    update ops.tutorial_suggestions s set clear = true, decision = 'accepted', decided_at = now(),
      language = case when s.kind = 'code' then coalesce(s.language, nullif(c->>'language', '')) else s.language end,
      waits_at = null, waits_why = null, mended_at = null, mended_sha = null,
      reason = 'Claude found it clear in its nightly look (decisions.md 186, amended 2026-12-14 and 2026-12-22).'
    where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
      and s.decision is null and s.edited_at is null and s.tutorial is not null
      and ops.tutorial_clear_kind(s.kind, coalesce(s.language, nullif(c->>'language', '')))
      and not ops.tutorial_from_comment(s.id)
      and (s.kind = 'code' or not exists (select 1 from ops.tutorial_suggestions o
        where coalesce(o.problem, o.id) = coalesce(s.problem, s.id) and o.id <> s.id and o.kind <> 'code'
          and ops.tutorial_fixable(o) and (o.fix_state is null or o.fix_state in ('working', 'open') or ops.tutorial_fix_retries(o))));
    -- A change that stopped starts again, fewer than 3 tries in all; the yes it had, and who gave it, stay.
    if not found then
      update ops.tutorial_suggestions s set fix_again_at = now(), waits_at = null, waits_why = null, mended_at = null, mended_sha = null,
        fix_note = left(coalesce(s.fix_note, 'It stopped, with no reason given.'), 660) || E'\n\nWhat the next try does another way: ' || left(btrim(c->>'how'), 300)
      where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
        and nullif(btrim(c->>'how'), '') is not null
        and ops.tutorial_fixable(s) and s.kind <> 'instruction' and s.fix_state = 'failed' and s.fix_tries < 3 and s.fixed_at is null
        and s.app_asked_at is null and s.issue_closed_at is null and not ops.tutorial_from_comment(s.id)
        and (s.kind = 'code' or not exists (select 1 from ops.tutorial_suggestions o
          where coalesce(o.problem, o.id) = coalesce(s.problem, s.id) and o.id <> s.id and o.kind <> 'code'
            and ops.tutorial_fixable(o) and (o.fix_state is null or o.fix_state in ('working', 'open') or ops.tutorial_fix_retries(o))));
    end if;
    if found then v_accepted := v_accepted + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  -- A problem whose fault the look no longer finds (the workflow checked that a newer film or a merged change shows
  -- it, scripts/tutorial-review.mjs goneRefusal): it ends with no change needed, and its issue closes as done.
  for c in select * from jsonb_array_elements(coalesce(p->'gone', '[]'::jsonb)) loop
    update ops.tutorial_suggestions s set gone_at = now(), waits_at = null, waits_why = null, mended_at = null, mended_sha = null,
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
    update ops.tutorial_suggestions s set waits_at = now(), waits_why = left(btrim(c->>'why'), 300), mended_at = null, mended_sha = null
    where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
      and (s.decision is null or (s.decision = 'accepted' and s.fix_state = 'failed' and s.app_asked_at is null and s.fixed_at is null))
      and nullif(btrim(c->>'why'), '') is not null;
    if found then v_waits := v_waits + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  -- Those another change on main already mended, with no film yet that shows it: nobody has to answer.
  for c in select * from jsonb_array_elements(coalesce(p->'mended', '[]'::jsonb)) loop
    update ops.tutorial_suggestions s set mended_at = (c->>'at')::timestamptz, mended_sha = c->>'sha', waits_at = null, waits_why = null
    where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
      and s.decision is null and c->>'sha' ~ '^[0-9a-f]{40}$' and c->>'at' is not null;
    if found then v_mended := v_mended + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  -- The languages whose film shows an older suggestion's fault again.
  for c in select * from jsonb_array_elements(coalesce(p->'sameFault', '[]'::jsonb)) loop
    update ops.tutorial_suggestions s set seen_in = s.seen_in || jsonb_build_object(c->>'language', now())
    where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
      and c->>'language' ~ '^[a-z]{2,3}(-[A-Z][a-z]{3})?$';
    if not found then v_skipped := v_skipped + 1; end if;
  end loop;

  update ops.tutorial_reviews set looked = v_looked, suggested = v_suggested, code = v_code where id = v_review;
  return jsonb_build_object('review', v_review, 'code', v_code, 'looked', v_looked, 'suggested', v_suggested, 'pictured', v_pictured, 'accepted', v_accepted, 'toApp', v_to_app, 'gone', v_gone, 'waits', v_waits, 'mended', v_mended, 'skipped', v_skipped);
end $$;
revoke all on function public.ops_tutorial_reviewed from public, anon, authenticated;
grant execute on function public.ops_tutorial_reviewed to service_role;
