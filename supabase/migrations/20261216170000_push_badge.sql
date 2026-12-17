-- The number on the app icon (docs/decisions/2026-12-16-the-app-icon-shows-the-bells-number.md).
--
-- The bell counts what is new since this person last looked at the Inbox,
-- and only the phone knows that (the seen ids stay on it). So each phone
-- tells the server the bell's number while the app is open, and each alert
-- to that phone carries that number plus one: an iPhone shows it on the
-- icon while the app is closed. When the app opens, the phone sets the icon
-- from its own bell again and tells the server.

alter table public.push_tokens add column if not exists badge integer not null default 0;

-- The phone's bell, from the app. Only the phone's own person may set it.
create or replace function public.set_push_badge(p_token text, p_count integer)
returns void language sql security definer set search_path = '' as $$
  update public.push_tokens set badge = greatest(0, least(coalesce(p_count, 0), 9999))
  where token = p_token and profile_id = public.caller_id();
$$;
revoke all on function public.set_push_badge(text, integer) from public, anon;
grant execute on function public.set_push_badge(text, integer) to authenticated, service_role;

-- The number an alert to this phone shows: one more than before (server/pushDelivery.ts). Null for a phone gone.
create or replace function public.next_push_badge(p_token text)
returns integer language sql security definer set search_path = '' as $$
  update public.push_tokens set badge = least(badge + 1, 9999) where token = p_token returning badge;
$$;
revoke all on function public.next_push_badge(text) from public, anon, authenticated;
grant execute on function public.next_push_badge(text) to service_role;

-- A shared phone handed to another person starts its number again.
create or replace function public.register_push_token(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.caller_id() is null then raise exception 'sign in required' using errcode='42501'; end if;
  if p_token !~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$' or length(p_token)>200 then
    raise exception 'invalid push token' using errcode='22023';
  end if;
  insert into public.push_tokens(token,profile_id) values(p_token,public.caller_id())
    on conflict(token) do update set profile_id=excluded.profile_id,updated_at=now(),
      -- A shared phone starts over for the person it is handed to; the same person saying so again does not.
      registered_at=case when push_tokens.profile_id=excluded.profile_id then push_tokens.registered_at else now() end,
      badge=case when push_tokens.profile_id=excluded.profile_id then push_tokens.badge else 0 end;
end $$;
