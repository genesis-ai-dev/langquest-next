-- An organization's own website, app or API as the source of its content
-- (docs/own-content.md, docs/decisions/2026-12-28-an-organization-gives-the-address-of-its-content.md).
-- Its admin gives the address; the app reads it through the app Worker
-- (apps/web/worker/contentSources.ts), which adds the key, when one is
-- needed. The key is in Vault: the admin enters it, or the person who has it
-- does, on a page that a link opens once within 7 days. Nobody reads it back.

create table public.content_sources (
  id uuid primary key,
  org_id text not null,
  -- "https://hopebible.example/api": the key goes to this origin and to no other.
  address text not null check (length(address) between 10 and 500 and address ~ '^https?://[^[:space:]]+$'),
  -- What the admin chose to bring in (packages/own-content online.ts `SourceList`).
  lists jsonb not null default '[]' check (jsonb_typeof(lists) = 'array' and jsonb_array_length(lists) <= 60 and octet_length(lists::text) <= 65536),
  -- Look each day for new content, and tell the admin; nothing is published by itself.
  daily boolean not null default false,
  -- The rules that made content of it last (content_rules), once it was published.
  rules_id uuid,
  -- How the key is sent ("bearer", "header:x-api-key", "query:api_key"), when there is one; the key itself is in Vault.
  key_how text check (key_how ~ '^(bearer|basic|header:[a-z0-9-]{1,40}|query:[A-Za-z0-9_-]{1,40})$'),
  key_at timestamptz,
  -- The link for the person who has the key: its SHA-256, until it is used or old.
  link_hash text check (link_hash ~ '^[0-9a-f]{64}$'),
  link_until timestamptz,
  -- What the last look saw, and whether there was something new since the admin's last upload.
  seen text check (length(seen) <= 100),
  looked_at timestamptz,
  new_at timestamptz,
  created_by text not null,
  created_at timestamptz not null default clock_timestamp(),
  removed_at timestamptz
);
create index content_sources_org_idx on public.content_sources (org_id, created_at desc) where removed_at is null;
create unique index content_sources_link_idx on public.content_sources (link_hash) where link_hash is not null;
create index content_sources_daily_idx on public.content_sources (looked_at nulls first) where daily and removed_at is null;
alter table public.content_sources enable row level security;
revoke all on table public.content_sources from public, anon, authenticated;
grant all on table public.content_sources to service_role;

-- An address and what is chosen there are the organization's: Claude's read-only logins read when and how many
-- (docs/decisions/2026-12-16-claude-reads-no-work-of-people.md).
revoke select on public.content_sources from claude_reader, agent_reader;
grant select (id, org_id, daily, rules_id, key_at, link_until, looked_at, new_at, created_at, removed_at) on public.content_sources to claude_reader, agent_reader;

create function public._content_source_view(s public.content_sources)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'address', s.address, 'lists', s.lists, 'daily', s.daily, 'rulesId', s.rules_id, 'hasKey', s.key_at is not null,
    'linkUntil', case when s.link_hash is not null then s.link_until end, 'newAt', s.new_at, 'createdAt', s.created_at);
$$;
revoke all on function public._content_source_view(public.content_sources) from public, anon, authenticated;

-- One row under the bell for a source, for the person who gave its address: `content_key` or `content_new`; null takes it away.
create function public._content_source_bell(p_source public.content_sources, p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications n set active = false, seq = default, changed_at = now()
    where n.profile_id = p_source.created_by and n.org_id = p_source.org_id and n.kind in ('content_key', 'content_new') and n.active and n.task_id = p_source.id::text;
  if p_kind is not null then
    insert into public.notifications (id, profile_id, org_id, kind, title, task_id)
      values (jsonb_build_array(p_source.org_id, 'content_source', p_source.created_by, gen_random_uuid())::text, p_source.created_by, p_source.org_id, p_kind,
        case p_kind when 'content_key' then 'The key for your content is here' else 'There is new content' end || ': ' || substring(p_source.address from '^https?://([^/?#]+)'), p_source.id::text);
  end if;
end $$;
revoke all on function public._content_source_bell(public.content_sources, text) from public, anon, authenticated;

-- ---- the admin's app ---------------------------------------------------------------

create function public.content_sources_for(p_org text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public._may_import(p_org, public.caller_id()) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(public._content_source_view(s) order by s.created_at desc) from public.content_sources s where s.org_id = p_org and s.removed_at is null), '[]'::jsonb);
end $$;
revoke all on function public.content_sources_for(text) from public, anon;
grant execute on function public.content_sources_for(text) to authenticated;

-- Keep a source: a new one when the id is new. Another origin is another source, so a key never goes to an address it was not given for.
create function public.content_source_save(p_org text, p_id uuid, p_address text, p_lists jsonb, p_daily boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor text := public.caller_id(); v_row public.content_sources%rowtype;
begin
  if not public._may_import(p_org, v_actor) then raise exception 'not allowed' using errcode = '42501'; end if;
  if (select count(*) from public.content_sources c where c.org_id = p_org and c.removed_at is null and c.id <> p_id
      -- An address only tried, with nothing chosen and no key, takes no place.
      and (jsonb_array_length(c.lists) > 0 or c.key_at is not null)) >= 20 then
    raise exception 'an organization keeps at most 20 addresses' using errcode = '54000';
  end if;
  select * into v_row from public.content_sources c where c.id = p_id;
  if found and (v_row.org_id <> p_org or substring(v_row.address from '^https?://[^/?#]+') is distinct from substring(p_address from '^https?://[^/?#]+')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.content_sources as c (id, org_id, address, lists, daily, created_by) values (p_id, p_org, p_address, coalesce(p_lists, '[]'), coalesce(p_daily, false), v_actor)
    on conflict (id) do update set address = excluded.address, lists = excluded.lists, daily = excluded.daily,
      -- Another choice is looked at afresh: what was seen was another list.
      seen = case when c.lists = excluded.lists and c.address = excluded.address then c.seen end, removed_at = null
    returning * into v_row;
  return public._content_source_view(v_row);
end $$;
revoke all on function public.content_source_save(text, uuid, text, jsonb, boolean) from public, anon;
grant execute on function public.content_source_save(text, uuid, text, jsonb, boolean) to authenticated;

-- What it holds is published now, by these saved rules.
create function public.content_source_published(p_org text, p_id uuid, p_rules uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_row public.content_sources%rowtype;
begin
  if not public._may_import(p_org, public.caller_id()) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.content_sources set rules_id = p_rules, new_at = null where id = p_id and org_id = p_org and removed_at is null returning * into v_row;
  if not found then return false; end if;
  perform public._content_source_bell(v_row, null);
  return true;
end $$;
revoke all on function public.content_source_published(text, uuid, uuid) from public, anon;
grant execute on function public.content_source_published(text, uuid, uuid) to authenticated;

create function public._content_source_secret(p_id uuid)
returns text language sql immutable set search_path = '' as $$ select 'langquest_content_source.' || p_id::text $$;
revoke all on function public._content_source_secret(uuid) from public, anon, authenticated;

-- Remove a source: its key leaves Vault. What it published stays in the library.
create function public.content_source_remove(p_org text, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_row public.content_sources%rowtype;
begin
  if not public._may_import(p_org, public.caller_id()) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.content_sources set removed_at = now(), key_how = null, key_at = null, link_hash = null, link_until = null, daily = false
    where id = p_id and org_id = p_org and removed_at is null returning * into v_row;
  if not found then return false; end if;
  delete from vault.secrets where name = public._content_source_secret(p_id);
  perform public._content_source_bell(v_row, null);
  return true;
end $$;
revoke all on function public.content_source_remove(text, uuid) from public, anon;
grant execute on function public.content_source_remove(text, uuid) to authenticated;

-- ---- the app Worker ----------------------------------------------------------------

-- A source with its key, for one request to it by someone who may; null for anyone else.
create function public.content_source_open(p_org text, p_id uuid, p_by text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('address', s.address, 'how', s.key_how, 'key', (select d.decrypted_secret from vault.decrypted_secrets d where d.name = public._content_source_secret(s.id)))
    from public.content_sources s
   where public.caller_id() is null and s.id = p_id and s.org_id = p_org and s.removed_at is null and public._may_import(p_org, p_by);
$$;
revoke all on function public.content_source_open(text, uuid, text) from public, anon, authenticated;
grant execute on function public.content_source_open(text, uuid, text) to service_role;

-- A link for the person who has the key, in place of the one before; it works once, for 7 days.
create function public.content_source_link(p_org text, p_id uuid, p_by text, p_hash text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_until timestamptz;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if not public._may_import(p_org, p_by) then return null; end if;
  update public.content_sources set link_hash = p_hash, link_until = now() + interval '7 days' where id = p_id and org_id = p_org and removed_at is null returning link_until into v_until;
  return v_until;
end $$;
revoke all on function public.content_source_link(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.content_source_link(text, uuid, text, text) to service_role;

-- What a link is for: the address and the organization's name; null when it was used or is old.
create function public.content_source_by_link(p_hash text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('address', s.address, 'orgName', public.org_name(s.org_id)) from public.content_sources s
   where public.caller_id() is null and s.link_hash = p_hash and s.link_until > now() and s.removed_at is null;
$$;
revoke all on function public.content_source_by_link(text) from public, anon, authenticated;
grant execute on function public.content_source_by_link(text) to service_role;

-- Keep a key that the Worker has tried: given by an admin (p_org, p_id, p_by), or through a link (p_hash), which it ends;
-- the admin hears of the second. `p_address`: the one the link's page was given, when it is another.
create function public.content_source_key_put(p_org text, p_id uuid, p_by text, p_hash text, p_address text, p_how text, p_key text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_row public.content_sources%rowtype; v_secret uuid; v_name text;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if length(coalesce(p_key, '')) not between 1 and 4000 or p_how is null then return false; end if;
  if p_hash is not null then
    select * into v_row from public.content_sources s where s.link_hash = p_hash and s.link_until > now() and s.removed_at is null for update;
  else
    if not public._may_import(p_org, p_by) then return false; end if;
    select * into v_row from public.content_sources s where s.id = p_id and s.org_id = p_org and s.removed_at is null for update;
  end if;
  if not found then return false; end if;
  v_name := public._content_source_secret(v_row.id);
  select id into v_secret from vault.secrets where name = v_name;
  if v_secret is null then perform vault.create_secret(p_key, v_name, 'The key of an organization''s own website, app or API (docs/own-content.md)');
  else perform vault.update_secret(v_secret, p_key); end if;
  update public.content_sources set key_how = p_how, key_at = now(), address = coalesce(nullif(btrim(p_address), ''), address),
      -- What was chosen at another address is not there.
      lists = case when coalesce(nullif(btrim(p_address), ''), address) = address then lists else '[]'::jsonb end, link_hash = null, link_until = null
    where id = v_row.id returning * into v_row;
  if p_hash is not null then perform public._content_source_bell(v_row, 'content_key'); end if;
  return true;
end $$;
revoke all on function public.content_source_key_put(text, uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.content_source_key_put(text, uuid, text, text, text, text, text) to service_role;

-- The sources to look at today, each with its key: taken for a day at once, so one that fails waits for tomorrow.
create function public.content_sources_due(p_limit int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_out jsonb;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  with due as (
      select s.id from public.content_sources s where s.daily and s.removed_at is null and (s.looked_at is null or s.looked_at < now() - interval '22 hours')
       order by s.looked_at nulls first limit least(p_limit, 20) for update skip locked),
    taken as (update public.content_sources s set looked_at = now() from due where s.id = due.id returning s.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'address', t.address, 'lists', t.lists, 'how', t.key_how,
      'key', (select d.decrypted_secret from vault.decrypted_secrets d where d.name = public._content_source_secret(t.id)))), '[]'::jsonb) into v_out from taken t;
  return v_out;
end $$;
revoke all on function public.content_sources_due(int) from public, anon, authenticated;
grant execute on function public.content_sources_due(int) to service_role;

-- What a look saw. The first one is only kept; another than the last says there is new content, once until the admin publishes it.
create function public.content_source_seen(p_id uuid, p_seen text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_row public.content_sources%rowtype; v_new boolean;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  select * into v_row from public.content_sources s where s.id = p_id and s.daily and s.removed_at is null for update;
  if not found then return false; end if;
  v_new := v_row.seen is not null and v_row.seen <> p_seen and v_row.new_at is null;
  update public.content_sources set seen = p_seen, new_at = case when v_new then now() else new_at end where id = p_id returning * into v_row;
  if v_new then perform public._content_source_bell(v_row, 'content_new'); end if;
  return v_new;
end $$;
revoke all on function public.content_source_seen(uuid, text) from public, anon, authenticated;
grant execute on function public.content_source_seen(uuid, text) to service_role;

-- As 20261229001500_content_requests.sql, and it leaves the rows about a source alone too: they come from no record of the organization's.
create or replace function public.reconcile_notifications(p_org text, p_language text, p_rows jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  keep text[];
begin
  perform pg_advisory_xact_lock(hashtext('inbox-rows:' || p_org || ':' || coalesce(p_language, '')));
  select coalesce(array_agg(r->>'id'), '{}') into keep
    from jsonb_array_elements(p_rows) r where r->>'id' is not null;
  if p_language is null then
    update public.notifications n set active = false, seq = default, changed_at = now()
      where n.org_id = p_org and n.language_id is null and n.active and n.kind not in ('content_request', 'content_key', 'content_new')
        and not exists (select 1 from unnest(keep) k where k = n.id);
  else
    update public.notifications n set active = false, seq = default, changed_at = now()
      where n.org_id = p_org and n.language_id = p_language and n.active
        and not exists (select 1 from unnest(keep) k where k = n.id);
  end if;
  insert into public.notifications (id, profile_id, org_id, language_id, kind, title, task_id, unit_id)
    select r->>'id', r->>'profile_id', p_org, p_language, r->>'kind', r->>'title', r->>'task_id', r->>'unit_id'
    from jsonb_array_elements(p_rows) r
    where not exists (select 1 from public.notifications n
      where n.id = r->>'id' and n.active and n.title = r->>'title')
    on conflict (id) do update set active = true, title = excluded.title, seq = default, changed_at = now()
      where not notifications.active or notifications.title <> excluded.title;
end $$;
