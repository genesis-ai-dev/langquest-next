-- The languages a person reads (Me -> Languages I read,
-- docs/decisions/2026-12-04-each-person-sees-their-languages-first.md). A
-- person's stream takes one event more, `v1.ReadingLanguagesSet` with
-- { languages: [codes] }, and get_user_state gives the latest list back as
-- `readingLanguages`, so a new phone brings it back. Builds before this one
-- never send the event and read only the fields they know (decisions.md
-- 151, 152).
--
-- Unlike the others, this event is a setting a person changes: each change
-- is kept (the latest server_seq wins), not once each (decision 169). A
-- change to the list the server already holds is answered as done, and an
-- account keeps at most 1000 of them, so the stream stays small.

-- Restated from 20261026200000_write_allowance_and_scoped_reads.sql with the new type.
create or replace function public.record_user_event(p_id text, p_type text, p_payload jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor text := public.caller_id();
begin
  if v_actor is null then raise exception 'sign in required' using errcode = '42501'; end if;
  if p_id is null or length(p_id) > 256 or p_id not like v_actor || ':%' then
    raise exception 'invalid event id' using errcode = '22023';
  end if;
  if p_type not in ('v1.TermsAccepted','v1.VisionSeen','v1.WalkthroughDone','v1.ReadingLanguagesSet')
    or p_type is null or jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception 'invalid user event' using errcode = '22023';
  end if;
  if p_type = 'v1.TermsAccepted' and (
    not public._is_str(p_payload->'version') or length(p_payload->>'version') > 100 or p_payload - 'version' <> '{}'::jsonb
  ) then raise exception 'terms version required' using errcode = '22023'; end if;
  if p_type = 'v1.ReadingLanguagesSet' then
    -- At most 20 codes, each an ISO 639 code or a glottocode, lower case (readingModel.ts).
    if not public._is_str_array(p_payload->'languages') or jsonb_array_length(p_payload->'languages') > 20
      or p_payload - 'languages' <> '{}'::jsonb
      or exists (select 1 from jsonb_array_elements_text(p_payload->'languages') c where c !~ '^[a-z0-9-]{2,16}$') then
      raise exception 'languages required' using errcode = '22023';
    end if;
    -- The same id again, or the list already held: done.
    if exists (select 1 from public.events e where e.id = p_id)
      or (select e.payload->'languages' from public.events e
          where e.org_id = '_person' and e.stream_id = v_actor and e.type = p_type
          order by e.server_seq desc limit 1) = p_payload->'languages' then
      return;
    end if;
    if (select count(*) from public.events e
         where e.org_id = '_person' and e.stream_id = v_actor and e.type = p_type) >= 1000 then
      raise exception 'too many language changes' using errcode = '22023';
    end if;
    perform public._append_event_as(p_id, '_person', v_actor, p_type, v_actor, 'server', p_payload);
    return;
  end if;
  if p_type <> 'v1.TermsAccepted' and p_payload <> '{}'::jsonb then
    raise exception 'invalid user event' using errcode = '22023';
  end if;
  -- Once each: a repeat is answered as done.
  if exists (select 1 from public.events e
             where e.org_id = '_person' and e.stream_id = v_actor and e.type = p_type
               and (p_type <> 'v1.TermsAccepted' or e.payload->>'version' = p_payload->>'version')) then
    return;
  end if;
  if p_type = 'v1.TermsAccepted' and (select count(*) from public.events e
       where e.org_id = '_person' and e.stream_id = v_actor and e.type = p_type) >= 100 then
    raise exception 'too many terms versions' using errcode = '22023';
  end if;
  perform public._append_event_as(p_id, '_person', v_actor, p_type, v_actor, 'server', p_payload);
end $$;

-- Restated from 20261112080000_nearby_revoked_seq.sql with one field more:
-- `readingLanguages`, the latest list, or null when the person never chose one.
create or replace function public.get_user_state()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'termsVersion', (select payload->>'version' from public.events
      where org_id = '_person' and stream_id = public.caller_id()
        and type = 'v1.TermsAccepted' order by server_seq desc limit 1),
    'visionSeen', exists(select 1 from public.events where org_id = '_person'
      and stream_id = public.caller_id() and type = 'v1.VisionSeen'),
    'walkthroughDone', exists(select 1 from public.events where org_id = '_person'
      and stream_id = public.caller_id() and type = 'v1.WalkthroughDone'),
    'readingLanguages', (select payload->'languages' from public.events
      where org_id = '_person' and stream_id = public.caller_id()
        and type = 'v1.ReadingLanguagesSet' order by server_seq desc limit 1),
    'globalViewer', public._gv_state(public.caller_id()),
    'orgFeatures', coalesce((
      select jsonb_object_agg(o.org_id, o.features) from (
        select f.org_id, jsonb_agg(f.feature order by f.feature) as features
        from public.org_features f
        where f.revoked_at is null
          and exists (select 1 from public.org_memberships m
                      where m.org_id = f.org_id and m.profile_id = public.caller_id() and not m.removed)
        group by f.org_id) o), '{}'::jsonb),
    'nearbyRevokedSeq', coalesce((
      select jsonb_object_agg(o.org_id, public._revoked_seq(o.org_id)) from (
        select s.org_id from public.install_key_revocation_seqs s
        union
        select k.org_id from public.install_key_revocations k) o
      where public._org_feature_on(o.org_id, 'nearby')
        and exists (select 1 from public.org_memberships m
                    where m.org_id = o.org_id and m.profile_id = public.caller_id() and not m.removed)), '{}'::jsonb));
$$;
