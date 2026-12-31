-- Emails to the team: the roadmap checkmark also covers what people write about an item of the public roadmap
-- (docs/decisions/2026-12-29-each-address-chooses-which-emails-it-gets.md, amended 2026-12-30).
--
-- Until now it covered only suggestions of a new item. Now a note on an item goes too, with the item's title. An answer
-- that only says how important an item is sends nothing. The limit stays: at most 50 roadmap emails a day, of both.
--
-- Three functions change, each only in its roadmap lines: ops.forward_waiting() and ops.forward_item() of
-- 20261229213000_team_emails.sql, and ops.forward_title() of 20261230174500_team_email_history.sql.

-- As in 20261229213000_team_emails.sql, and: a note with words on an item.
create or replace function ops.forward_waiting(p_from text) returns table (kind text, ref text, at timestamptz)
language sql stable security definer set search_path = '' as $$
  select 'feedback', f.id::text, f.created_at from diag.feedback f
    where f.created_at > now() - interval '2 days' and not exists (select 1 from ops.watch_ignored w where w.profile_id = f.profile_id)
  union all
  select 'email', e.id::text, e.received_at from ops.contact_emails e
    where e.received_at > now() - interval '2 days' and e.sender_email is distinct from lower(coalesce(p_from, ''))
  union all
  -- By when we read it: the job that reads the comments runs once a day.
  select 'comment', i.id::text, i.added_at from ops.tutorial_inputs i
    where i.kind = 'comment' and i.added_at > now() - interval '2 days'
  union all
  select 'content', 'request:' || r.id::text, r.sent_at from public.content_requests r
    where r.sent_at > now() - interval '2 days' and r.ended_at is null
      and not exists (select 1 from ops.watch_ignored w where w.profile_id = r.asked_by)
  union all
  select 'content', 'message:' || m.id::text, m.at from public.content_request_messages m
    where m.at > now() - interval '2 days' and not m.from_team
      and not exists (select 1 from ops.watch_ignored w where w.profile_id = m.by_id)
  union all
  select 'bluecheck', v.id::text, v.email_confirmed_at from public.org_verification_requests v
    where v.status = 'waiting' and v.email_confirmed_at > now() - interval '2 days'
      and not exists (select 1 from ops.watch_ignored w where w.profile_id = v.requested_by::text)
  union all
  select 'language', l.id::text, l.created_at from public.languoid_requests l
    where l.status = 'waiting' and l.created_at > now() - interval '2 days'
      and not exists (select 1 from ops.watch_ignored w where w.profile_id = l.requested_by::text)
  union all
  -- A suggestion no admin answered yet, or the words a person wrote about an item. An answer without words never goes.
  select 'roadmap', n.id::text, n.at from ops.roadmap_notes n
    where n.words is not null and (n.state = 'new' or not n.suggestion) and n.at > now() - interval '2 days'
  union all
  -- A fault seen by two looks, so a check that failed once and passed 10 minutes later sends nothing; still there.
  select 'urgent', x.id::text, x.began_at from ops.forward_faults x
    where x.began_at > now() - interval '2 days' and x.seen_at - x.began_at >= interval '5 minutes' and x.seen_at > now() - interval '30 minutes'
$$;

-- As in 20261229213000_team_emails.sql, and: `about`, the title of the item a note is on; null for a suggestion.
create or replace function ops.forward_item(p_kind text, p_ref text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'feedback' then (select jsonb_build_object('at', c.created_at, 'type', c.kind, 'body', c.body,
        'name', c.shared_name, 'email', c.shared_email, 'context', c.context,
        'screenshot', replace(encode(c.screenshot, 'base64'), E'\n', ''),
        'picture', replace(encode(c.picture, 'base64'), E'\n', ''),
        'voice', replace(encode(c.voice, 'base64'), E'\n', ''), 'voiceFormat', c.voice_format, 'voiceMs', c.voice_ms)
      from diag.feedback c where c.id::text = p_ref)
    when 'email' then (select jsonb_build_object('at', c.received_at, 'mailbox', c.mailbox,
        'senderName', c.sender_name, 'senderEmail', c.sender_email, 'replyEmail', c.reply_email,
        'subject', c.subject, 'body', c.body, 'cut', c.cut, 'files', c.files)
      from ops.contact_emails c where c.id::text = p_ref)
    when 'comment' then (select jsonb_build_object('at', i.at, 'language', i.language, 'youtubeId', i.youtube_id, 'commentId', i.ref,
        'title', (select v.title from ops.tutorial_videos v where v.youtube_id = i.youtube_id limit 1))
      from ops.tutorial_inputs i where i.kind = 'comment' and i.id::text = p_ref)
    when 'content' then case split_part(p_ref, ':', 1)
      when 'request' then (select jsonb_build_object('at', r.sent_at, 'what', 'request', 'orgName', public.org_name(r.org_id), 'body', r.what,
          'files', jsonb_array_length(r.files), 'bytes', r.file_bytes, 'dueOn', r.due_on)
        from public.content_requests r where r.id::text = split_part(p_ref, ':', 2))
      else (select jsonb_build_object('at', m.at, 'what', 'message', 'orgName', public.org_name(r.org_id), 'body', m.body,
          'files', 0, 'bytes', 0, 'dueOn', null)
        from public.content_request_messages m join public.content_requests r on r.id = m.request_id where m.id::text = split_part(p_ref, ':', 2)) end
    when 'bluecheck' then (select jsonb_build_object('at', v.email_confirmed_at, 'orgName', public.org_name(v.org_id), 'domain', v.domain)
      from public.org_verification_requests v where v.id::text = p_ref)
    when 'language' then (select jsonb_build_object('at', l.created_at, 'name', l.name, 'otherNames', to_jsonb(l.other_names), 'place', l.place)
      from public.languoid_requests l where l.id::text = p_ref)
    when 'roadmap' then (select jsonb_build_object('at', n.at, 'body', n.words, 'email', n.email, 'importance', n.importance,
        'about', case when not n.suggestion then (select i.title from ops.roadmap_items i where i.id = n.item) end)
      from ops.roadmap_notes n where n.id::text = p_ref)
    when 'urgent' then (select jsonb_build_object('at', x.began_at, 'title', x.title, 'body', x.body, 'link', x.link)
      from ops.forward_faults x where x.id::text = p_ref)
  end
$$;

-- As in 20261230174500_team_email_history.sql, and: a note on an item starts with the item's title.
create or replace function ops.forward_title(p_kind text, p_ref text) returns text
language sql stable security definer set search_path = '' as $$
  select left(regexp_replace(btrim(case p_kind
    when 'feedback' then (select c.body from diag.feedback c where c.id::text = p_ref)
    when 'email' then (select c.subject from ops.contact_emails c where c.id::text = p_ref)
    when 'comment' then (select coalesce((select v.title from ops.tutorial_videos v where v.youtube_id = i.youtube_id limit 1), '')
      from ops.tutorial_inputs i where i.kind = 'comment' and i.id::text = p_ref)
    when 'content' then case split_part(p_ref, ':', 1)
      when 'request' then (select coalesce(public.org_name(r.org_id), '') from public.content_requests r where r.id::text = split_part(p_ref, ':', 2))
      when 'message' then (select coalesce(public.org_name(r.org_id), '') from public.content_request_messages m
        join public.content_requests r on r.id = m.request_id where m.id::text = split_part(p_ref, ':', 2)) end
    when 'bluecheck' then (select coalesce(public.org_name(v.org_id), v.domain) from public.org_verification_requests v where v.id::text = p_ref)
    when 'language' then (select l.name from public.languoid_requests l where l.id::text = p_ref)
    when 'roadmap' then (select concat_ws(': ', case when not n.suggestion then (select i.title from ops.roadmap_items i where i.id = n.item) end, n.words)
      from ops.roadmap_notes n where n.id::text = p_ref)
    when 'urgent' then (select x.title from ops.forward_faults x where x.id::text = p_ref)
  end), '\s+', ' ', 'g'), 160)
$$;
