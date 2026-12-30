-- Public defaults carry no selection, membership or subscription writes.
-- Like library_adopt, grant access to the published document and its files.
-- Only current, shared editions of the official publisher qualify. Callers
-- never choose a hash or publisher. Normal library privileges stay intact.
create function public.library_open_media(p_org text, p_languages text[])
returns table(item_id text, name text, doc_hash text)
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if not exists (
    select 1 from public.org_memberships m where m.org_id = p_org
      and m.profile_id = public.caller_id() and not m.removed
  ) then raise exception 'not a member' using errcode = '42501'; end if;
  if cardinality(p_languages) > 64 then
    raise exception 'too many languages' using errcode = '22023';
  end if;
  if (select (e.payload->>'offered')::boolean from public.events e
      where e.org_id = p_org and e.stream_id = '_org'
        and e.type = 'v1.OrgContentTypeOffered'
        and e.payload->>'type' = 'open-bible-media'
      order by e.hlc desc, e.id desc limit 1) is false then return; end if;
  for r in
    select i.item_id, coalesce(i.name, i.item_id) as name,
           public._library_available(i.org_id, i.item_id) as hash
    from public.library_items i
    where i.org_id = 'langquest' and i.kind = 'material'
      and i.shared and i.subscribable and not i.archived
      and i.item_id ~ '^open-media[.](pictures|words|read|speech|topics)[.][a-z]{3}(-[a-z0-9]{2,8})*$'
      and (split_part(i.item_id, '.', 3) = any(p_languages)
        or split_part(split_part(i.item_id, '.', 3), '-', 1) = any(p_languages))
      and not public._library_is_subscription(i.org_id, i.item_id)
    order by i.item_id
  loop
    continue when r.hash is null;
    if not exists (select 1 from public.library_document_access a
                   where a.org_id = p_org and a.hash = r.hash) then
      perform public._library_grant(p_org, r.hash);
    end if;
    item_id := r.item_id;
    name := r.name;
    doc_hash := r.hash;
    return next;
  end loop;
end $$;
revoke all on function public.library_open_media(text, text[]) from public, anon;
grant execute on function public.library_open_media(text, text[]) to authenticated;
