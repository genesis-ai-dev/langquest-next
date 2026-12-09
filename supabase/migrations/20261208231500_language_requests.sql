-- Asking LangQuest to add a language the language list does not have
-- (docs/languoids.md, docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md).
--
-- Wherever the app searches the language list, "Not found? Ask to add it"
-- sends a name, its other names and where people speak it. The language goes
-- into the list at once as a pending languoid: everyone's search finds it,
-- marked pending, and anyone may link to it, so a team never waits. LangQuest
-- staff then look at it on the ops dashboard (Support, Language requests) or
-- with scripts/language-requests.ts and confirm it, say which languoid it
-- already is (it is merged into that one), or decline it. A phone of someone
-- who may link a language linked to a merged or declined languoid links it
-- again (to the one it was merged into) or unlinks it (v1.LanguageCodeSet).
--
-- The languoid tables stay the service role's to write (docs/languoids.md):
-- people and staff write through these functions. A languoid added here has
-- no glottocode, so a Glottolog release leaves it alone, and the asker as its
-- creator when the account has a profile; its
-- code is a `langquest` source row, "x-" and its name in Latin letters, the
-- way a typed language's code is made for shared key words
-- (docs/decisions/2026-12-03-shared-words-in-any-language.md). Whether it is
-- pending is where its request stands, never a column on the languoid.
--
-- Nothing is written to any organization's log here.

create table public.languoid_requests (
  id uuid primary key default gen_random_uuid(),
  -- Deleting the account (decision 46) deletes its requests; the languoid stays.
  requested_by uuid not null references auth.users (id) on delete cascade,
  -- The pending languoid the request added.
  languoid_id uuid references public.languoid (id) on delete set null,
  name text not null check (length(btrim(name)) between 1 and 200),
  other_names text[] not null default '{}' check (cardinality(other_names) <= 20),
  -- Where people speak it, in the asker's words ("Rasuwa district, Nepal").
  place text not null default '' check (length(place) <= 500),
  -- waiting: staff have not looked (its languoid is pending). added: staff confirmed it. found: the list had it
  -- already, under another name, and the languoid was merged into that one. declined: its languoid is gone.
  status text not null default 'waiting' check (status in ('waiting', 'added', 'found', 'declined')),
  found_languoid_id uuid references public.languoid (id) on delete set null,
  decided_at timestamptz,
  -- A staff member's profile id (the ops dashboard) or name (the script).
  decided_by text check (decided_by is null or length(decided_by) between 1 and 200),
  created_at timestamptz not null default now()
);
create index languoid_requests_by on public.languoid_requests (requested_by, created_at desc);
create index languoid_requests_languoid on public.languoid_requests (languoid_id);
create index languoid_requests_waiting on public.languoid_requests (created_at) where status = 'waiting';
alter table public.languoid_requests enable row level security;
revoke all on table public.languoid_requests from public, anon, authenticated;
grant all on table public.languoid_requests to service_role;
-- Whether a languoid is pending is shown to everyone who searches the list,
-- signed in or not (search_languoids, security invoker): those two columns
-- only, never who asked or what they wrote.
grant select (languoid_id, status) on table public.languoid_requests to anon, authenticated;
create policy languoid_requests_status on public.languoid_requests for select to anon, authenticated using (true);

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

-- Whether the languoid waits for staff: its request has not been decided.
create or replace function public.languoid_pending(p_languoid uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.languoid_requests r where r.languoid_id = p_languoid and r.status = 'waiting');
$$;
grant execute on function public.languoid_pending to anon, authenticated, service_role;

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

-- ---- asking -----------------------------------------------------------------------

-- A language sent to LangQuest, added to the list at once as pending: its
-- name, its other names (in no stated language, as Glottolog's untagged
-- names are not), where it is spoken (the words as the property `spoken_in`,
-- the country as a region link) and a code; the asker is its creator. A
-- pending language of the same name is answered instead of a second one.
-- Anyone signed in may ask, ten times a day.
create or replace function public.languoid_request_send(p_name text, p_other_names text[] default '{}', p_place text default '',
  p_country text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor text := public.caller_id();
  v_name text := btrim(coalesce(p_name, ''));
  v_place text := btrim(coalesce(p_place, ''));
  v_others text[];
  v_id uuid;
  v_region uuid;
  v_other text;
  v_creator text;
begin
  if v_actor is null then raise exception 'sign in to ask' using errcode = '42501'; end if;
  if length(v_name) not between 1 and 200 then return jsonb_build_object('ok', false, 'reason', 'bad_name'); end if;
  if length(v_place) > 500 then return jsonb_build_object('ok', false, 'reason', 'bad_place'); end if;
  if p_country is not null and p_country !~ '^[A-Z]{2}$' then return jsonb_build_object('ok', false, 'reason', 'bad_country'); end if;
  select coalesce(array_agg(distinct o), '{}') into v_others
    from (select btrim(x) o from unnest(coalesce(p_other_names, '{}')) x) s
   where length(o) between 1 and 200 and lower(o) <> lower(v_name);
  if cardinality(v_others) > 20 then return jsonb_build_object('ok', false, 'reason', 'too_many_names'); end if;
  perform pg_advisory_xact_lock(hashtext('languoid_request:' || lower(v_name)));
  -- Someone asked for it already: that pending language is the one.
  select r.languoid_id into v_id from public.languoid_requests r join public.languoid l on l.id = r.languoid_id and l.active
   where r.status = 'waiting' and lower(r.name) = lower(v_name) order by r.created_at limit 1;
  if v_id is not null then
    return jsonb_build_object('ok', true, 'existing', true, 'languoid',
      jsonb_build_object('id', v_id, 'name', (select name from public.languoid where id = v_id), 'code', public.languoid_code(v_id)));
  end if;
  if (select count(*) from public.languoid_requests r where r.requested_by = v_actor::uuid and r.created_at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  -- The creator columns name a profile; an account without one yet adds no creator.
  select p.id into v_creator from public.profiles p where p.id = v_actor;
  insert into public.languoid (name, level, creator_id) values (v_name, 'language', v_creator) returning id into v_id;
  foreach v_other in array v_others loop
    insert into public.languoid_alias (subject_languoid_id, name, source_names, creator_id)
    values (v_id, v_other, array['langquest'], v_creator)
    on conflict on constraint uq_languoid_alias do nothing;
  end loop;
  insert into public.languoid_source (name, languoid_id, unique_identifier, creator_id)
  values ('langquest', v_id, public._langquest_languoid_code(v_name), v_creator);
  if v_place <> '' then
    insert into public.languoid_property (languoid_id, key, value, creator_id) values (v_id, 'spoken_in', v_place, v_creator);
  end if;
  if p_country is not null then
    select rs.region_id into v_region from public.region_source rs
     where rs.name = 'iso3166-1' and rs.unique_identifier = p_country and rs.active limit 1;
    if v_region is not null then
      insert into public.languoid_region (languoid_id, region_id, creator_id) values (v_id, v_region, v_creator)
      on conflict on constraint uq_languoid_region do nothing;
    end if;
  end if;
  insert into public.languoid_requests (requested_by, languoid_id, name, other_names, place)
  values (v_actor::uuid, v_id, v_name, v_others, v_place);
  return jsonb_build_object('ok', true, 'existing', false, 'languoid',
    jsonb_build_object('id', v_id, 'name', v_name, 'code', public.languoid_code(v_id)));
end $$;
revoke all on function public.languoid_request_send from public, anon;
grant execute on function public.languoid_request_send to authenticated;

-- Where these languoids stand, for the app: listed, pending (its request
-- waits), merged (into another, with that one's code and name) or gone
-- (declined, or retired by a Glottolog release).
create or replace function public.languoid_states(p_ids uuid[])
returns table (id uuid, name text, code text, state text, merged_id uuid, merged_code text, merged_name text)
language sql stable security definer set search_path = '' as $$
  select l.id, l.name, public.languoid_code(l.id),
    case when r.status = 'found' and m.id is not null then 'merged'
         when not l.active then 'gone'
         when r.status = 'waiting' then 'pending'
         else 'listed' end,
    m.id, case when m.id is not null then public.languoid_code(m.id) end, m.name
  from public.languoid l
  left join lateral (select q.status, q.found_languoid_id from public.languoid_requests q
                      where q.languoid_id = l.id order by q.created_at desc limit 1) r on true
  left join public.languoid m on m.id = r.found_languoid_id and r.status = 'found'
  where l.id = any (p_ids[1:500]);
$$;
revoke all on function public.languoid_states from public, anon;
grant execute on function public.languoid_states to authenticated;

-- ---- staff ------------------------------------------------------------------------

-- A waiting request confirmed: its languoid stays, no longer pending, as a
-- language or a dialect, under p_parent when staff know the family or
-- language it belongs to. The ops dashboard (through the app Worker's
-- OpsActions) and scripts/language-requests.ts call it.
create or replace function public.languoid_request_add(p_request uuid, p_by text, p_parent uuid default null, p_level text default 'language')
returns text language plpgsql security definer set search_path = '' as $$
declare v_row public.languoid_requests%rowtype;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if coalesce(btrim(p_by), '') = '' then return 'say_who'; end if;
  if p_level not in ('language', 'dialect') then return 'bad_level'; end if;
  if p_parent is not null and not exists (select 1 from public.languoid l where l.id = p_parent) then return 'no_parent'; end if;
  select * into v_row from public.languoid_requests r where r.id = p_request for update;
  if not found then return 'not_found'; end if;
  if v_row.status <> 'waiting' or v_row.languoid_id is null then return 'not_waiting'; end if;
  update public.languoid set level = p_level::public.languoid_level, parent_id = coalesce(p_parent, parent_id), last_updated = now()
   where id = v_row.languoid_id;
  update public.languoid_requests set status = 'added', decided_at = now(), decided_by = btrim(p_by) where id = v_row.id;
  return 'added';
end $$;
revoke all on function public.languoid_request_add from public, anon, authenticated;
grant execute on function public.languoid_request_add to service_role;

-- A waiting request that is a language the list has already, under another
-- name (staff searched for it): the pending languoid is retired, with
-- `merged_into` naming that one, and its name becomes one of that one's
-- other names. Phones then link their languages to that one.
create or replace function public.languoid_request_found(p_request uuid, p_languoid uuid, p_by text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_row public.languoid_requests%rowtype;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if coalesce(btrim(p_by), '') = '' then return 'say_who'; end if;
  select * into v_row from public.languoid_requests r where r.id = p_request for update;
  if not found then return 'not_found'; end if;
  if v_row.status <> 'waiting' then return 'not_waiting'; end if;
  if p_languoid is null or p_languoid is not distinct from v_row.languoid_id
     or not exists (select 1 from public.languoid l where l.id = p_languoid and l.active and l.level <> 'family') then
    return 'no_languoid';
  end if;
  update public.languoid set active = false, last_updated = now() where id = v_row.languoid_id;
  if v_row.languoid_id is not null then
    insert into public.languoid_property (languoid_id, key, value) values (v_row.languoid_id, 'merged_into', p_languoid::text);
  end if;
  insert into public.languoid_alias (subject_languoid_id, name, source_names, creator_id)
  values (p_languoid, v_row.name, array['langquest'], (select p.id from public.profiles p where p.id = v_row.requested_by::text))
  on conflict on constraint uq_languoid_alias do nothing;
  update public.languoid_requests set status = 'found', found_languoid_id = p_languoid, decided_at = now(), decided_by = btrim(p_by)
   where id = v_row.id;
  return 'found';
end $$;
revoke all on function public.languoid_request_found from public, anon, authenticated;
grant execute on function public.languoid_request_found to service_role;

-- A waiting request declined: its languoid is retired. Phones unlink their
-- languages from it, which keep their name and code.
create or replace function public.languoid_request_decline(p_request uuid, p_by text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_row public.languoid_requests%rowtype;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if coalesce(btrim(p_by), '') = '' then return 'say_who'; end if;
  select * into v_row from public.languoid_requests r where r.id = p_request for update;
  if not found then return 'not_found'; end if;
  if v_row.status <> 'waiting' then return 'not_waiting'; end if;
  update public.languoid set active = false, last_updated = now() where id = v_row.languoid_id;
  update public.languoid_requests set status = 'declined', decided_at = now(), decided_by = btrim(p_by) where id = v_row.id;
  return 'declined';
end $$;
revoke all on function public.languoid_request_decline from public, anon, authenticated;
grant execute on function public.languoid_request_decline to service_role;

-- How many organization languages link to a languoid: what a staff decision changes.
create or replace function public._languoid_links(p_languoid uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.languages l where l.languoid_id = p_languoid;
$$;
revoke all on function public._languoid_links from public, anon, authenticated;

-- Every request, for the script (service role): who asked, too.
create or replace function public.languoid_request_list(p_status text default null)
returns table (id uuid, name text, other_names text[], place text, country text, requested_by text, status text,
  languoid_id uuid, languoid_code text, links int, found_code text, created_at timestamptz, decided_at timestamptz, decided_by text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.name, r.other_names, r.place,
         (select rs.unique_identifier from public.languoid_region lr join public.region_source rs on rs.region_id = lr.region_id and rs.name = 'iso3166-1'
           where lr.languoid_id = r.languoid_id limit 1),
         p.display_name, r.status, r.languoid_id, public.languoid_code(r.languoid_id), public._languoid_links(r.languoid_id),
         case when r.found_languoid_id is not null then public.languoid_code(r.found_languoid_id) end,
         r.created_at, r.decided_at, r.decided_by
    from public.languoid_requests r
    left join public.profiles p on p.id = r.requested_by::text
   where p_status is null or r.status = p_status
   order by (r.status = 'waiting') desc, r.created_at desc limit 200;
$$;
revoke all on function public.languoid_request_list from public, anon, authenticated;
grant execute on function public.languoid_request_list to service_role;

-- The ops dashboard's list (diag_reader): requests waiting for staff and the
-- last month's answers. The language and how many teams link to it, never
-- who asked (decision 39).
create or replace function diag.languoid_requests() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'otherNames', to_jsonb(r.other_names), 'place', r.place,
      'country', (select rs.unique_identifier from public.languoid_region lr join public.region_source rs on rs.region_id = lr.region_id and rs.name = 'iso3166-1'
                   where lr.languoid_id = r.languoid_id limit 1),
      'status', r.status, 'createdAt', r.created_at, 'decidedAt', r.decided_at, 'links', public._languoid_links(r.languoid_id),
      'languoidCode', public.languoid_code(r.languoid_id),
      'foundCode', case when r.found_languoid_id is not null then public.languoid_code(r.found_languoid_id) end)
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
-- drops a match with no code). A new last column, `pending`, says its
-- request waits for staff; older builds do not read it. A new column changes
-- the function's type, so it is dropped and made again, with its grant.
drop function if exists public.search_languoids(text, integer, public.languoid_level[], uuid);
create function public.search_languoids(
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
  search_rank integer,
  pending boolean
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
    b.rank,
    public.languoid_pending(s.id)
  from best b
  join scope s on s.id = b.id
  left join public.languoid p on p.id = s.parent_id
  order by b.rank, (s.level = 'language') desc, b.sim desc, (b.hit is null) desc, s.name
  limit greatest(1, least(coalesce(result_limit, 50), 200));
end;
$$;
grant execute on function public.search_languoids(text, integer, public.languoid_level[], uuid) to anon, authenticated;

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
