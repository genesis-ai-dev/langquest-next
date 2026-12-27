-- The app's language on each phone, for the words of its alerts
-- (docs/decisions/2026-12-23-an-alert-comes-in-the-language-the-app-shows.md).
--
-- Every alert was in English: the app's language is chosen on the phone, and
-- the server never heard it. Now the phone says it beside its push token,
-- and it goes when the token does: notifications turned off, signing out, or
-- a deleted account. Null, and a code with no words
-- (server/pushWords.ts), send English.

alter table public.push_tokens add column if not exists ui_language text;

-- The app's language on this phone, from the app. Only the phone's own person may set it. Anything not shaped like a
-- language's code is kept as none.
create or replace function public.set_push_language(p_token text, p_language text)
returns void language sql security definer set search_path = '' as $$
  update public.push_tokens set ui_language = case when p_language ~ '^[a-z]{2,3}(-[A-Z][a-z]{3})?$' then p_language end
  where token = p_token and profile_id = public.caller_id();
$$;
revoke all on function public.set_push_language(text, text) from public, anon;
grant execute on function public.set_push_language(text, text) to authenticated, service_role;

-- As in 20261216170000_push_badge.sql; a shared phone handed to another person forgets the language too, until the app
-- says it for them.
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
      badge=case when push_tokens.profile_id=excluded.profile_id then push_tokens.badge else 0 end,
      ui_language=case when push_tokens.profile_id=excluded.profile_id then push_tokens.ui_language end;
end $$;
