-- The sign-in name of a person who joined by invite, for whoever may help them
-- sign in (decisions.md 59, amended 2026-12-18). Such a person may set a
-- password (for a backup, or in Edit Profile) and sign in with it and the name
-- the server made at their join, which they may never have been shown or have
-- lost. Their helpers already get it by making a sign-in code
-- (issue_sign_in_code_v2); this reads it without making one, under the same
-- check. Null for anyone else: an own-email account, a looked-after helper, a
-- helper without Invite over all of the person's memberships, nobody signed in.
create or replace function public.sign_in_name_for(p_profile text)
returns text language sql stable security definer set search_path = public as $$
  select split_part(u.email::text, '@', 1)
  from auth.users u
  where u.id::text = p_profile
    and public.may_help_sign_in(public.caller_id(), p_profile)
    and public.is_managed_email(u.email::text);
$$;

revoke all on function public.sign_in_name_for(text) from public, anon;
grant execute on function public.sign_in_name_for(text) to authenticated;
