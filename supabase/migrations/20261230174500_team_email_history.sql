-- The history of the emails to the team: which address got which email, and when
-- (docs/decisions/2026-12-30-each-email-to-the-team-is-kept-for-its-history.md).
--
-- Caleb Koster, 2026-12-30: "A row heading can be clicked to see a history of emails sent to that address, and each
-- column heading can be clicked to see a history of that type of report."
--
-- ops.forward_copies (20261229213000_team_emails.sql) says that a copy went, not to whom, and keeps 30 days. So:
-- 1. ops.forward_sends has one row for each email to each address, for a year: sent, or refused with Cloudflare's code.
-- 2. ops_forward_done() writes them, from the `to` that the app Worker adds to each row. The Worker before this one
--    sends no `to`, and nothing else changes for it.
-- 3. What went before is written once here, where we know who got it.
-- 4. ops.forward_title() is what an email was about, read from the thing itself and never copied: when a report, an
--    email or a request is deleted, its words leave the history too.
-- 5. diag.ops_forward_history() is one address's emails, or one kind's, the newest first.

create table ops.forward_sends (
  kind text not null,
  -- The row it is a copy of, as in ops.forward_copies.
  ref text not null check (length(ref) between 1 and 200),
  email text not null check (length(email) between 3 and 254),
  at timestamptz not null default now(),
  -- Cloudflare's code when it refused the email; null when it took it.
  error text check (error is null or length(error) <= 200),
  primary key (kind, ref, email)
);
create index forward_sends_email on ops.forward_sends (email, at desc);
create index forward_sends_kind on ops.forward_sends (kind, at desc);
create index forward_sends_at on ops.forward_sends (at);
alter table ops.forward_sends enable row level security;
revoke all on ops.forward_sends from public, anon, authenticated;
-- As for the list itself, neither of Claude's logins reads an address.
revoke select on ops.forward_sends from claude_reader, agent_reader;
grant select (kind, ref, at, error) on ops.forward_sends to claude_reader, agent_reader;

-- ---- what went before this table ---------------------------------------------------
-- An email that missed no address went to every address on the list that wanted its kind. The list had one address in
-- all that time, added before the first email went (ops.actions).
insert into ops.forward_sends (kind, ref, email, at)
  select x.kind, x.ref, a.email, x.sent_at
    from (
      select c.kind, c.ref, c.sent_at from ops.forward_copies c where c.sent_at is not null and c.error is null
      union all
      select 'feedback', f.id::text, f.forwarded_at from diag.feedback f where f.forwarded_at is not null and f.forward_error is null
      union all
      select 'email', e.id::text, e.forwarded_at from ops.contact_emails e where e.forwarded_at is not null and e.forward_error is null
    ) x
    join ops.forward_addresses a on a.added_at <= x.sent_at and x.kind = any (a.kinds)
on conflict do nothing;

-- ---- each email from now on ---------------------------------------------------------
-- As in 20261229213000_team_emails.sql, and: `to`, when a row has it, is each address the Worker tried:
-- [{ email, error }], error null when the email went. A later try takes the place of the one before.
create or replace function public.ops_forward_done(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) > 100 then
    raise exception 'at most 100' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p) r where not coalesce(r->>'kind' = any (ops.forward_kinds()), false)) then
    raise exception 'no such kind' using errcode = '22023';
  end if;
  delete from ops.forward_sends where at < now() - interval '1 year';
  insert into ops.forward_sends as s (kind, ref, email, error)
    select distinct on (r->>'kind', r->>'id', lower(t->>'email')) r->>'kind', r->>'id', lower(t->>'email'), left(nullif(t->>'error', ''), 200)
      from jsonb_array_elements(p) r
      cross join lateral jsonb_array_elements(case when jsonb_typeof(r->'to') = 'array' then r->'to' else '[]'::jsonb end) t
     where length(t->>'email') between 3 and 254 and length(r->>'id') between 1 and 200
  on conflict (kind, ref, email) do update set at = now(), error = excluded.error where s.error is not null;
  update ops.forward_copies c set
      sent_at = case when coalesce((r->>'sent')::int, 0) > 0 then now() end, claim = null, error = left(nullif(r->>'error', ''), 200)
    from jsonb_array_elements(p) r
    where c.kind = r->>'kind' and c.ref = r->>'id' and c.sent_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- As in 20261229213000_team_emails.sql, but a fault stays a year, as its email does in the history.
create or replace function public.ops_forward_faults(p_lines jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  v_link text;
  v_new int := 0;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) > 50 then
    raise exception 'at most 50' using errcode = '22023';
  end if;
  -- The preview Worker and production share the database: one at a time, so a fault is never two rows.
  perform pg_advisory_xact_lock(hashtext('ops.forward_faults'));
  delete from ops.forward_faults where seen_at < now() - interval '1 year';
  for r in select value from jsonb_array_elements(p_lines) loop
    v_link := case when r->>'link' ~ '^https://' and length(r->>'link') <= 500 then r->>'link' end;
    update ops.forward_faults f set seen_at = now(), title = left(r->>'title', 200), body = left(r->>'text', 1000), link = v_link
      where f.id = (select x.id from ops.forward_faults x where x.line = left(r->>'line', 300) and x.seen_at > now() - interval '1 day'
                    order by x.seen_at desc limit 1);
    if not found then
      insert into ops.forward_faults (line, title, body, link) values (left(r->>'line', 300), left(r->>'title', 200), left(r->>'text', 1000), v_link);
      v_new := v_new + 1;
    end if;
  end loop;
  return v_new;
end $$;

-- ---- the history ----------------------------------------------------------------------

-- What an email was about, in a few words: a report's first words (empty for a voice note alone), an email's subject,
-- a comment's video, an organization, a language, a suggestion's first words, a fault. Null when the thing is gone.
create function ops.forward_title(p_kind text, p_ref text) returns text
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
    when 'roadmap' then (select n.words from ops.roadmap_notes n where n.id::text = p_ref)
    when 'urgent' then (select x.title from ops.forward_faults x where x.id::text = p_ref)
  end), '\s+', ' ', 'g'), 160)
$$;
revoke all on function ops.forward_title from public;

-- For the dashboard, when an admin opens it: the emails to one address (p_email) or of one kind (p_kind), the newest 200,
-- and how many there are in the year we keep.
create function diag.ops_forward_history(p_email text, p_kind text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select s.* from ops.forward_sends s
     where (p_email is not null or p_kind is not null)
       and (p_email is null or s.email = lower(btrim(p_email))) and (p_kind is null or s.kind = p_kind)
  ), newest as (select * from mine order by at desc, kind, ref, email limit 200)
  select jsonb_build_object(
    'total', (select count(*) from mine),
    'sends', coalesce((select jsonb_agg(jsonb_build_object('kind', n.kind, 'to', n.email, 'at', n.at, 'error', n.error, 'title', ops.forward_title(n.kind, n.ref))
      order by n.at desc, n.kind, n.ref, n.email) from newest n), '[]'::jsonb))
$$;
revoke all on function diag.ops_forward_history from public;
grant execute on function diag.ops_forward_history to diag_reader;
