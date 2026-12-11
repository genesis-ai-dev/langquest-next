-- Five functions nothing calls any more (Carl Sauder, 2026-12-10). No supported
-- store build or OTA update calls any of them (npm run server-calls), and no
-- Edge Function, Worker route, trigger, policy, cron job or other function does.
--
-- decide_join_request(text, boolean, text): the first signature, kept for the
--   builds out when 20261007190000_join_request_scope.sql added
--   decide_join_request_v2. It only called the v2 at organization scope.
-- v2_import_sign_in_try: kept for the v2-sign-in Edge Function deployed before
--   20261016070000_v2_sign_in_limits.sql. The function now asks
--   v2_import_sign_in_begin and v2_import_sign_in_passed.
-- list_nations_with_languages and list_nation_names: LangQuest v2's, ported
--   with the languoid tables (decision 73). Nothing here ever called them.
-- effective_role_of: core effectiveRole's mirror, which only server/smoke.sql
--   called; it now asks org_privileges directly.

drop function if exists public.decide_join_request(text, boolean, text);
drop function if exists public.v2_import_sign_in_try(text, boolean);
drop function if exists public.list_nations_with_languages(text[]);
drop function if exists public.list_nation_names();
drop function if exists public.effective_role_of(text[]);
