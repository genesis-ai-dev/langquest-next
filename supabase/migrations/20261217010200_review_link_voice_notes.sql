-- A review link takes at most as many voice notes in its whole life as the answers it takes (LINK_MAX_VOICE_NOTES in
-- apps/web/worker/agent/reviewLinks.ts). Anyone who holds the link may upload one, signed out, and each upload is a
-- stored file and one entry in the language's log that every phone pulls. The hourly budget lives in the
-- organization object's memory; this count lives with the link, so it holds for the 90 days a link may last.

alter table public.review_links add column if not exists voice_notes integer not null default 0 check (voice_notes >= 0);

-- Count one voice note, or say false when the link has taken p_max. One update, so two uploads at once cannot both
-- take the last one.
create or replace function public.spend_review_link_voice_note(p_link uuid, p_max integer) returns boolean
language sql volatile security invoker set search_path = '' as $$
  with spent as (
    update public.review_links set voice_notes = voice_notes + 1
    where id = p_link and voice_notes < p_max
    returning 1
  )
  select exists (select 1 from spent)
$$;
revoke all on function public.spend_review_link_voice_note(uuid, integer) from public, anon, authenticated;
grant execute on function public.spend_review_link_voice_note(uuid, integer) to service_role;
