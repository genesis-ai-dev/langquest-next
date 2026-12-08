-- Asking LangQuest to add a language the language list does not have
-- (docs/languoids.md, docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md).
--
-- A language added unlinked (typed in New language, because the list had no
-- match) can be sent to LangQuest from its page: its name, its other names
-- and where people speak it. Staff look at it on the ops dashboard (Support,
-- Language requests) or with scripts/language-requests.ts, and either add it
-- to the list as a new languoid, say which languoid it already is, or decline
-- it. The app then links the language to that languoid (v1.LanguageCodeSet,
-- written by a phone of someone who may link it), as a person would.
--
-- The languoid tables stay the service role's to write (docs/languoids.md): staff
-- write through these functions. A languoid added here has no glottocode
-- and a creator_id, so a Glottolog release leaves it alone; its code is a
-- `langquest` source row, "x-" and its name in Latin letters, the way a
-- typed language's code is made for shared key words
-- (docs/decisions/2026-12-03-shared-words-in-any-language.md).
--
-- Nothing is written to any organization's log here.

create table public.languoid_requests (
  id uuid primary key default gen_random_uuid(),
  org_id text not null check (length(org_id) between 1 and 200),
  -- The organization's language it is for, which the app links once it is in the list.
  language_id text not null check (length(language_id) between 1 and 200),
  -- Deleting the account (decision 46) deletes its requests.
  requested_by uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  other_names text[] not null default '{}' check (cardinality(other_names) <= 20),
  -- Where people speak it, in the asker's words ("Rasuwa district, Nepal").
  place text not null default '' check (length(place) <= 500),
  -- The country the language has in the app (v1.LanguageCountrySet), when it has one.
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  -- waiting: staff have not looked. added: staff added it to the list. found: it was in the
  -- list already, under another name. declined. withdrawn: the organization took it back.
  status text not null default 'waiting' check (status in ('waiting', 'added', 'found', 'declined', 'withdrawn')),
  languoid_id uuid references public.languoid (id) on delete set null,
  decided_at timestamptz,
  -- A staff member's profile id (the ops dashboard) or name (the script); the asker's id when withdrawn.
  decided_by text check (decided_by is null or length(decided_by) between 1 and 200),
  created_at timestamptz not null default now(),
  check ((status in ('added', 'found')) <= (languoid_id is not null or decided_at is not null))
);
create index languoid_requests_org on public.languoid_requests (org_id, created_at desc);
create index languoid_requests_waiting on public.languoid_requests (created_at) where status = 'waiting';
-- One open request at a time for a language.
create unique index languoid_requests_open on public.languoid_requests (org_id, language_id) where status = 'waiting';
alter table public.languoid_requests enable row level security;
revoke all on table public.languoid_requests from public, anon, authenticated;
grant all on table public.languoid_requests to service_role;

-- Someone who may link the language: manage_structure there or for the
-- organization, as the app's mayRenameLanguage.
create or replace function public._may_link_language(p_org text, p_language text, p_profile text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_profile is not null and 'manage_structure' = any (public.org_privileges(p_org, p_profile, p_language));
$$;
revoke all on function public._may_link_language from public, anon, authenticated;

-- ---- asking -----------------------------------------------------------------------

-- The language sent to LangQuest. One waiting request a language; twenty
-- requests an organization a day.
create or replace function public.languoid_request_send(p_org text, p_language text, p_name text,
  p_other_names text[] default '{}', p_place text default '', p_country text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor text := public.caller_id();
  v_name text := btrim(coalesce(p_name, ''));
  v_place text := btrim(coalesce(p_place, ''));
  v_others text[];
  v_id uuid;
begin
  if not public._may_link_language(p_org, p_language, v_actor) then
    raise exception 'may not link this language' using errcode = '42501';
  end if;
  if length(v_name) not between 1 and 200 then return jsonb_build_object('ok', false, 'reason', 'bad_name'); end if;
  if length(v_place) > 500 then return jsonb_build_object('ok', false, 'reason', 'bad_place'); end if;
  if p_country is not null and p_country !~ '^[A-Z]{2}$' then return jsonb_build_object('ok', false, 'reason', 'bad_country'); end if;
  select coalesce(array_agg(distinct o), '{}') into v_others
    from (select btrim(x) o from unnest(coalesce(p_other_names, '{}')) x) s
   where length(o) between 1 and 200 and lower(o) <> lower(v_name);
  if cardinality(v_others) > 20 then return jsonb_build_object('ok', false, 'reason', 'too_many_names'); end if;
  perform pg_advisory_xact_lock(hashtext('languoid_request:' || p_org));
  if exists (select 1 from public.languoid_requests r where r.org_id = p_org and r.language_id = p_language and r.status = 'waiting') then
    return jsonb_build_object('ok', false, 'reason', 'waiting');
  end if;
  if (select count(*) from public.languoid_requests r where r.org_id = p_org and r.created_at > now() - interval '1 day') >= 20 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  insert into public.languoid_requests (org_id, language_id, requested_by, name, other_names, place, country)
  values (p_org, p_language, v_actor::uuid, v_name, v_others, v_place, p_country) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.languoid_request_send from public, anon;
grant execute on function public.languoid_request_send to authenticated;

-- The language's waiting request, taken back.
create or replace function public.languoid_request_withdraw(p_org text, p_language text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_actor text := public.caller_id();
begin
  if not public._may_link_language(p_org, p_language, v_actor) then
    raise exception 'may not link this language' using errcode = '42501';
  end if;
  update public.languoid_requests set status = 'withdrawn', decided_at = now(), decided_by = v_actor
   where org_id = p_org and language_id = p_language and status = 'waiting';
  return case when found then 'withdrawn' else 'none' end;
end $$;
revoke all on function public.languoid_request_withdraw from public, anon;
grant execute on function public.languoid_request_withdraw to authenticated;

-- Each language's latest request in the organization, for its members: what
-- was sent, where it stands and, once it is in the list, the languoid to link
-- with its code and name. Never who asked.
create or replace function public.languoid_requests_of(p_org text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := public.caller_id();
begin
  if v_actor is null or not exists (select 1 from public.org_memberships m where m.org_id = p_org and m.profile_id = v_actor and not m.removed) then
    raise exception 'not a member of this organization' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', r.id, 'languageId', r.language_id, 'name', r.name, 'otherNames', to_jsonb(r.other_names), 'place', r.place,
        'country', r.country, 'status', r.status, 'createdAt', r.created_at, 'decidedAt', r.decided_at,
        'languoid', case when r.status in ('added', 'found') and l.id is not null then jsonb_build_object(
          'id', l.id, 'name', l.name, 'code', public.languoid_code(l.id)) end)
      order by r.created_at desc)
    from (select distinct on (q.language_id) q.* from public.languoid_requests q
           where q.org_id = p_org order by q.language_id, q.created_at desc) r
    left join public.languoid l on l.id = r.languoid_id), '[]'::jsonb);
end $$;
revoke all on function public.languoid_requests_of from public, anon;
grant execute on function public.languoid_requests_of to authenticated;

-- ---- a languoid's code --------------------------------------------------------------

-- What a language linked to the languoid goes by (the app's LanguoidHit.code):
-- its ISO 639-3 code, else its glottocode, else the code LangQuest gave it.
create or replace function public.languoid_code(p_languoid uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select lower(ls.unique_identifier) from public.languoid_source ls
   where ls.languoid_id = p_languoid and ls.active and ls.name in ('iso639-3', 'glottolog', 'langquest')
   order by case ls.name when 'iso639-3' then 0 when 'glottolog' then 1 else 2 end
   limit 1;
$$;
grant execute on function public.languoid_code to anon, authenticated, service_role;

-- The code LangQuest gives a languoid it adds: "x-" and its name in Latin
-- letters ("x-rasuwa-tamang"), else "x-" and a number from the name, with
-- "-2", "-3" after it when another languoid has it already.
create or replace function public._langquest_languoid_code(p_name text)
returns text language plpgsql stable set search_path = '' as $$
declare
  v_slug text := btrim(regexp_replace(extensions.unaccent(lower(btrim(p_name))), '[^a-z0-9]+', '-', 'g'), '-');
  v_code text;
  n int := 1;
begin
  v_slug := rtrim(left(v_slug, 35), '-');
  v_code := case when length(v_slug) >= 2 then 'x-' || v_slug else 'x-' || left(md5(lower(btrim(p_name))), 8) end;
  while exists (select 1 from public.languoid_source ls where ls.name = 'langquest' and ls.unique_identifier = v_code
                || case when n > 1 then '-' || n else '' end) loop
    n := n + 1;
  end loop;
  return v_code || case when n > 1 then '-' || n else '' end;
end $$;
revoke all on function public._langquest_languoid_code from public, anon, authenticated;

-- ---- staff ------------------------------------------------------------------------

-- A waiting request added to the list as a new language: its name, its other
-- names (in no stated language, as Glottolog's untagged names are not), where
-- it is spoken (the country as a region link, the words as a property), and
-- a code. The asker's profile is its creator. Under p_parent when staff know
-- the family or language it belongs to. The ops dashboard (through the app
-- Worker's OpsActions) and scripts/language-requests.ts call it.
create or replace function public.languoid_request_add(p_request uuid, p_by text, p_parent uuid default null, p_level text default 'language')
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_row public.languoid_requests%rowtype;
  v_id uuid;
  v_region uuid;
  v_name text;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if coalesce(btrim(p_by), '') = '' then return 'say_who'; end if;
  if p_level not in ('language', 'dialect') then return 'bad_level'; end if;
  if p_parent is not null and not exists (select 1 from public.languoid l where l.id = p_parent) then return 'no_parent'; end if;
  select * into v_row from public.languoid_requests r where r.id = p_request for update;
  if not found then return 'not_found'; end if;
  if v_row.status <> 'waiting' then return 'not_waiting'; end if;
  insert into public.languoid (name, level, parent_id, creator_id)
  values (v_row.name, p_level::public.languoid_level, p_parent, v_row.requested_by::text) returning id into v_id;
  foreach v_name in array v_row.other_names loop
    insert into public.languoid_alias (subject_languoid_id, name, source_names, creator_id)
    values (v_id, v_name, array['langquest'], v_row.requested_by::text)
    on conflict on constraint uq_languoid_alias do nothing;
  end loop;
  insert into public.languoid_source (name, languoid_id, unique_identifier, creator_id)
  values ('langquest', v_id, public._langquest_languoid_code(v_row.name), v_row.requested_by::text);
  if v_row.place <> '' then
    insert into public.languoid_property (languoid_id, key, value, creator_id)
    values (v_id, 'spoken_in', v_row.place, v_row.requested_by::text);
  end if;
  if v_row.country is not null then
    select rs.region_id into v_region from public.region_source rs
     where rs.name = 'iso3166-1' and rs.unique_identifier = v_row.country and rs.active limit 1;
    if v_region is not null then
      insert into public.languoid_region (languoid_id, region_id, creator_id) values (v_id, v_region, v_row.requested_by::text)
      on conflict on constraint uq_languoid_region do nothing;
    end if;
  end if;
  update public.languoid_requests set status = 'added', languoid_id = v_id, decided_at = now(), decided_by = btrim(p_by)
   where id = v_row.id;
  return 'added';
end $$;
revoke all on function public.languoid_request_add from public, anon, authenticated;
grant execute on function public.languoid_request_add to service_role;

-- A waiting request that is a language the list has already, under another
-- name (staff searched for it): the language is linked to that one.
create or replace function public.languoid_request_found(p_request uuid, p_languoid uuid, p_by text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_row public.languoid_requests%rowtype;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if coalesce(btrim(p_by), '') = '' then return 'say_who'; end if;
  if not exists (select 1 from public.languoid l where l.id = p_languoid and l.active and l.level <> 'family') then return 'no_languoid'; end if;
  select * into v_row from public.languoid_requests r where r.id = p_request for update;
  if not found then return 'not_found'; end if;
  if v_row.status <> 'waiting' then return 'not_waiting'; end if;
  update public.languoid_requests set status = 'found', languoid_id = p_languoid, decided_at = now(), decided_by = btrim(p_by)
   where id = v_row.id;
  return 'found';
end $$;
revoke all on function public.languoid_request_found from public, anon, authenticated;
grant execute on function public.languoid_request_found to service_role;

create or replace function public.languoid_request_decline(p_request uuid, p_by text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if coalesce(btrim(p_by), '') = '' then return 'say_who'; end if;
  update public.languoid_requests set status = 'declined', decided_at = now(), decided_by = btrim(p_by)
   where id = p_request and status = 'waiting';
  if found then return 'declined'; end if;
  return case when exists (select 1 from public.languoid_requests r where r.id = p_request) then 'not_waiting' else 'not_found' end;
end $$;
revoke all on function public.languoid_request_decline from public, anon, authenticated;
grant execute on function public.languoid_request_decline to service_role;

-- Every request, for the script (service role): who asked, too.
create or replace function public.languoid_request_list(p_status text default null)
returns table (id uuid, org_id text, org_name text, language_id text, name text, other_names text[], place text, country text,
  requested_by text, status text, languoid_id uuid, languoid_code text, created_at timestamptz, decided_at timestamptz, decided_by text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.org_id, public.org_name(r.org_id), r.language_id, r.name, r.other_names, r.place, r.country,
         p.display_name, r.status, r.languoid_id, case when r.languoid_id is not null then public.languoid_code(r.languoid_id) end,
         r.created_at, r.decided_at, r.decided_by
    from public.languoid_requests r
    left join public.profiles p on p.id = r.requested_by::text
   where p_status is null or r.status = p_status
   order by (r.status = 'waiting') desc, r.created_at desc limit 200;
$$;
revoke all on function public.languoid_request_list from public, anon, authenticated;
grant execute on function public.languoid_request_list to service_role;

-- The ops dashboard's list (diag_reader): requests waiting for staff and the
-- last month's answers. The organization and the language, never who asked
-- (decision 39).
create or replace function diag.languoid_requests() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'orgId', r.org_id, 'orgName', public.org_name(r.org_id), 'name', r.name, 'otherNames', to_jsonb(r.other_names),
      'place', r.place, 'country', r.country, 'status', r.status, 'createdAt', r.created_at, 'decidedAt', r.decided_at,
      'languoidId', r.languoid_id, 'languoidCode', case when r.languoid_id is not null then public.languoid_code(r.languoid_id) end)
    order by (r.status = 'waiting') desc, r.created_at desc), '[]'::jsonb)
  from public.languoid_requests r
  where r.status = 'waiting' or (r.decided_at > now() - interval '30 days' and r.status in ('added', 'found', 'declined'));
$$;
revoke all on function diag.languoid_requests from public;
grant execute on function diag.languoid_requests to diag_reader;

-- ---- finding a language LangQuest added -------------------------------------------

-- search_languoids (20261009210000_search_own_name_first.sql), restated
-- whole: a languoid LangQuest added is found by its code too, and the
-- `glottocode` column carries that code when the languoid has no glottocode,
-- so every app build, older ones too, can link a language to it (the app
-- drops a match with no code). Nothing else changes.
create or replace function public.search_languoids(
  search_query text,
  result_limit integer default 50,
  levels public.languoid_level[] default null,
  region_id uuid default null
)
returns table (
  id uuid,
  name text,
  level text,
  parent_id uuid,
  parent_name text,
  matched_alias_name text,
  matched_alias_type text,
  iso_code text,
  glottocode text,
  search_rank integer
)
language plpgsql
security invoker
set search_path = ''
stable
as $$
declare
  q text;
begin
  if search_query is null or length(trim(search_query)) < 2 then
    return;
  end if;
  q := extensions.unaccent(lower(trim(search_query)));

  return query
  with
  scope as (
    select l.id, l.name, l.level, l.parent_id
    from public.languoid l
    where l.active
      and (levels is null or l.level = any (levels))
      and (search_languoids.region_id is null or exists (
        select 1 from public.languoid_region lr
        where lr.languoid_id = l.id and lr.region_id = search_languoids.region_id and lr.active))
  ),
  candidates as (
    -- codes
    select s.id, ls.unique_identifier as hit, ls.name as hit_type, 0 as rank, 1.0::real as sim
    from public.languoid_source ls join scope s on s.id = ls.languoid_id
    where ls.name in ('iso639-3', 'glottolog', 'langquest') and ls.active and lower(ls.unique_identifier) = q
    union all
    -- names
    select s.id, null, null,
      case when n = q then 1 when n like q || '%' then 2 when n like '% ' || q || '%' or n like '%-' || q || '%' then 3 else 4 end,
      1.0::real
    from scope s, extensions.unaccent(lower(s.name)) n
    where n like '%' || q || '%'
    union all
    -- other names
    select s.id, la.name, la.alias_type::text,
      case when n = q then 1 when n like q || '%' then 2 when n like '% ' || q || '%' or n like '%-' || q || '%' then 3 else 4 end,
      1.0::real
    from public.languoid_alias la join scope s on s.id = la.subject_languoid_id,
      extensions.unaccent(lower(la.name)) n
    where la.active and la.alias_type is distinct from 'description' and n like '%' || q || '%'
    union all
    -- near spellings, only when the text is long enough to mean something
    select s.id, null, null, 5, extensions.similarity(lower(s.name), q)
    from scope s
    where length(q) >= 4 and lower(s.name) operator(extensions.%) q
    union all
    select s.id, la.name, la.alias_type::text, 5, extensions.similarity(lower(la.name), q)
    from public.languoid_alias la join scope s on s.id = la.subject_languoid_id
    where length(q) >= 4 and la.active and la.alias_type is distinct from 'description' and lower(la.name) operator(extensions.%) q
  ),
  best as (
    select distinct on (c.id) c.id, c.hit, c.hit_type, c.rank, c.sim
    from candidates c
    order by c.id, c.rank, c.sim desc, (c.hit is null) desc, (c.hit_type = 'endonym') desc nulls last, c.hit
  )
  select s.id, s.name, s.level::text, s.parent_id, p.name, b.hit, b.hit_type,
    (select ls.unique_identifier from public.languoid_source ls
      where ls.languoid_id = s.id and ls.name = 'iso639-3' and ls.active limit 1),
    coalesce(
      (select ls.unique_identifier from public.languoid_source ls
        where ls.languoid_id = s.id and ls.name = 'glottolog' and ls.active limit 1),
      (select ls.unique_identifier from public.languoid_source ls
        where ls.languoid_id = s.id and ls.name = 'langquest' and ls.active limit 1)),
    b.rank
  from best b
  join scope s on s.id = b.id
  left join public.languoid p on p.id = s.parent_id
  order by b.rank, (s.level = 'language') desc, b.sim desc, (b.hit is null) desc, s.name
  limit greatest(1, least(coalesce(result_limit, 50), 200));
end;
$$;

-- ---- the ops dashboard's record --------------------------------------------------
-- Other branches change this list too, so this adds the names to the list that is there
-- (as 20261204180000_agent_lessons.sql does).
do $$
declare
  v_def text;
  v_names text[];
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c where c.conrelid = 'ops.actions'::regclass and c.conname = 'actions_action_check';
  if v_def is null then raise exception 'ops.actions has no actions_action_check to add to'; end if;
  if v_def ~ '''\{' then
    v_names := string_to_array(substring(v_def from '''\{([^}]*)\}'''), ',');
  else
    select array_agg(m[1]) into v_names from regexp_matches(v_def, '''([a-z_]+)''', 'g') m;
  end if;
  if coalesce(array_length(v_names, 1), 0) < 10 then raise exception 'read only % names from %', coalesce(array_length(v_names, 1), 0), v_def; end if;
  v_names := array(select distinct x from unnest(v_names || array['language_request_add', 'language_request_decline']) x order by x);
  alter table ops.actions drop constraint if exists actions_action_check;
  execute format('alter table ops.actions add constraint actions_action_check check (action = any (%L::text[]))', v_names);
end $$;
