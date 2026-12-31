-- An organization brings in its own content (docs/own-content.md,
-- docs/decisions/2026-12-28-an-organization-brings-in-its-own-content.md).
-- Its admin's app reads the files and makes library documents from them by
-- saved rules (packages/own-content `contentRules@1`). The rules stay here,
-- so the next files with the same structure need no new ones, and make new
-- versions of the same library items.

create table public.content_rules (
  id uuid primary key default gen_random_uuid(),
  org_id text not null,
  name text not null check (length(btrim(name)) between 1 and 120),
  -- `contentRules@1`: which files make what, which column holds what, what an admin placed by hand.
  rules jsonb not null check (jsonb_typeof(rules) = 'object' and rules->>'format' = 'contentRules@1' and octet_length(rules::text) <= 2097152),
  -- The library items it publishes, by what they hold: {"guides": "hope-guides.1a2b3c4d", ...}.
  items jsonb not null default '{}' check (jsonb_typeof(items) = 'object' and octet_length(items::text) <= 4096),
  -- The last count: {"files": 337, "in": 3266, "changed": 112, "out": 22, "leftOut": 0}.
  last_count jsonb not null default '{}' check (jsonb_typeof(last_count) = 'object' and octet_length(last_count::text) <= 4096),
  created_by text not null,
  created_at timestamptz not null default clock_timestamp(),
  updated_by text not null,
  updated_at timestamptz not null default clock_timestamp(),
  published_at timestamptz,
  -- Set aside by an admin: what it published stays in the library.
  removed_at timestamptz
);
create index content_rules_org_idx on public.content_rules (org_id, updated_at desc) where removed_at is null;
alter table public.content_rules enable row level security;
revoke all on table public.content_rules from public, anon, authenticated;
grant all on table public.content_rules to service_role;

-- The rules name an organization's files and hold what its admin typed, so
-- Claude's read-only logins read when and how much, never the rules
-- (docs/decisions/2026-12-16-claude-reads-no-work-of-people.md).
revoke select on public.content_rules from claude_reader, agent_reader;
grant select (id, org_id, last_count, created_at, updated_at, published_at, removed_at) on public.content_rules to claude_reader, agent_reader;

-- The organization's saved rules, the newest first.
create function public.content_rules_for(p_org text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public._may_import(p_org, public.caller_id()) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'rules', r.rules, 'items', r.items, 'lastCount', r.last_count,
      'updatedAt', r.updated_at, 'publishedAt', r.published_at) order by r.updated_at desc)
    from (select * from public.content_rules c where c.org_id = p_org and c.removed_at is null order by c.updated_at desc limit 50) r), '[]'::jsonb);
end $$;
revoke all on function public.content_rules_for(text) from public, anon;
grant execute on function public.content_rules_for(text) to authenticated;

-- Keep rules, new ones when the id is new; `p_published`: what they made was published now. The id, or an error.
create function public.content_rules_save(p_org text, p_id uuid, p_name text, p_rules jsonb, p_items jsonb, p_count jsonb, p_published boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_actor text := public.caller_id(); v_id uuid;
begin
  if not public._may_import(p_org, v_actor) then raise exception 'not allowed' using errcode = '42501'; end if;
  if (select count(*) from public.content_rules c where c.org_id = p_org and c.removed_at is null and c.id <> p_id) >= 50 then
    raise exception 'an organization keeps at most 50 sets of rules' using errcode = '54000';
  end if;
  insert into public.content_rules as c (id, org_id, name, rules, items, last_count, created_by, updated_by, published_at)
  values (p_id, p_org, p_name, p_rules, coalesce(p_items, '{}'), coalesce(p_count, '{}'), v_actor, v_actor, case when p_published then now() end)
  on conflict (id) do update set name = excluded.name, rules = excluded.rules, items = excluded.items, last_count = excluded.last_count, updated_by = v_actor,
    updated_at = clock_timestamp(), published_at = coalesce(excluded.published_at, c.published_at), removed_at = null
    where c.org_id = p_org
  returning c.id into v_id;
  if v_id is null then raise exception 'not allowed' using errcode = '42501'; end if;
  return v_id;
end $$;
revoke all on function public.content_rules_save(text, uuid, text, jsonb, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.content_rules_save(text, uuid, text, jsonb, jsonb, jsonb, boolean) to authenticated;

create function public.content_rules_remove(p_org text, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public._may_import(p_org, public.caller_id()) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.content_rules set removed_at = now() where id = p_id and org_id = p_org and removed_at is null;
  return found;
end $$;
revoke all on function public.content_rules_remove(text, uuid) from public, anon;
grant execute on function public.content_rules_remove(text, uuid) to authenticated;

-- Many documents in one request, in the order given, as the API takes them
-- (library_put_documents_for_token): a set of 1,500 guides sent one by one
-- kept an admin waiting for minutes.
create function public.library_put_documents(p_org text, p_bodies text[])
returns text[] language plpgsql security definer set search_path = '' as $$
declare v_actor text := public.caller_id(); v_out text[] := '{}'; b text;
begin
  if v_actor is null then raise exception 'sign in required' using errcode = '42501'; end if;
  if not (public.org_privileges(p_org, v_actor, null) && array['manage_templates', 'manage_flows', 'manage_reference']) then
    raise exception 'not allowed to publish to this library' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_bodies), 0) > 200 then raise exception 'at most 200 documents in one request' using errcode = '54000'; end if;
  foreach b in array coalesce(p_bodies, '{}') loop
    v_out := v_out || public._library_store(p_org, b);
  end loop;
  return v_out;
end $$;
revoke all on function public.library_put_documents(text, text[]) from public, anon;
grant execute on function public.library_put_documents(text, text[]) to authenticated;
