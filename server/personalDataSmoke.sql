-- Claude gets no personal data (migrations 20261231051500, 20261231051600 and 20261231051700,
-- docs/decisions/2026-12-31-claude-gets-no-personal-data.md): one made-up person writes in every place a person
-- can, staff write about them, and none of their name, email address, phone number or picture comes out of any door of Claude's,
-- while the ops dashboard still reads the original. What the logins may read is server/claudeReadersSmoke.sql's;
-- the filter's own tests, with invented people in every script, are scripts/wordsOut.integration.test.ts.
-- Run by `npm run db:test`. Every write rolls back.
\set ON_ERROR_STOP on
begin;

-- Their name is Bright Kwayuzo: the first part is an ordinary word of the app's own texts, the second is not.
insert into public.profiles (id, display_name) values ('pd-person', 'Bright Kwayuzo'), ('pd-friend', 'Zuhuratu Color');
insert into public.org_names (org_id, name, hlc, event_id) values ('pd-org', 'Kwayuzo Family Translators', '1', 'pd-e1');
insert into public.org_memberships (org_id, profile_id, scope_key, scope_level, role_id) values
  ('pd-org', 'pd-person', 'org', 'org', 'admin'), ('pd-org', 'pd-friend', 'org', 'org', 'member');
insert into public.languages (org_id, language_id, added_name) values ('pd-org', 'pd-lang', 'Kwayuzo'), ('pd-org', 'pd-lang2', 'Kiswahili');
insert into diag.feedback (id, profile_id, kind, body, install_id, shared_name, shared_email, screenshot, picture, voice, voice_format, voice_ms) values
  ('0a000000-0000-4000-8000-0000000000a1', 'pd-person', 'bug',
   E'The recording stops when bright taps it. My friend Color has it too, call 0712 345 678.\nbright kwayuzo', 'pd-phone',
   'Bright Kwayuzo', 'kwayuzo.b@example.org', '\xffd8ff'::bytea, '\xffd8ff'::bytea, '\x00'::bytea, 'm4a', 900);
insert into ops.contact_emails (mailbox, uid_validity, uid, received_at, sender_name, sender_email, subject, body)
  values ('contact@langquest.org', 1, 990001, now() - interval '1 hour', 'Bright Kwayuzo', 'kwayuzo.b@example.org', 'bright cannot sign in',
          E'Hello, the app says my password is wrong.\nBright Kwayuzo\n+255 (712) 345-678');
insert into ops.roadmap_notes (id, importance, words, email, language, suggestion, state) values
  ('0a000000-0000-4000-8000-0000000000b1', 3, 'We need this for Kwayuzo village, write kwayuzo.b@example.org', 'kwayuzo.b@example.org', 'en', true, 'new');
insert into ops.tutorial_inputs (id, kind, tutorial, language, at, ref, channel_id, youtube_id, text, english, reply, reply_english) values
  ('0a000000-0000-4000-8000-0000000000c1', 'comment', 'record-a-passage', 'en', now(), 'pd-comment', 'UC' || repeat('p', 22), 'abcdefghijk', 'Kwayuzo here, the video is too fast', 'Kwayuzo says the video is too fast', 'Thank you Kwayuzo', 'Thank you Kwayuzo');

create or replace function pg_temp.clean(p_door text, p text) returns void language plpgsql as $$
begin
  if p is null then raise exception '%: answered nothing', p_door; end if;
  if p ~* '(kwayuzo|zuhuratu|\mcolor\M)' or p ~ '(0712|345.678|@example)' or p ~ '/9j/' then raise exception '% gives a person''s data: %', p_door, p; end if;
end $$;

do $$ declare
  v jsonb; mail bigint; n int; q text; raw text;
begin
  select id into mail from ops.contact_emails where uid = 990001;

  -- The watch, and Turn into an issue.
  select x into v from jsonb_array_elements(public.ops_user_issue_watch()->'look') x where x->>'key' = 'feedback:0a000000-0000-4000-8000-0000000000a1';
  perform pg_temp.clean('the watch, a report', v::text);
  assert v::text !~* '\mbright\M', 'the writer''s own name, though it is a word';
  assert v->'feedback'->>'body' = E'The recording stops when [hidden] taps it. My friend [hidden] has it too, call [hidden].\n[hidden]', 'the rest is readable: ' || (v->'feedback'->>'body');
  assert (v->'feedback'->>'screenshot')::boolean and (v->'feedback'->>'picture')::boolean and (v->'feedback'->>'voiceMs')::int = 900, 'it says a picture and a voice note are there';
  select x into v from jsonb_array_elements(public.ops_user_issue_watch()->'look') x where x->>'key' = 'email:' || mail;
  perform pg_temp.clean('the watch, an email', v::text);
  assert v->'email'->>'subject' = '[hidden] cannot sign in' and v->'email'->>'body' like 'Hello, the app says my password is wrong.%', 'an email: ' || (v->'email')::text;
  perform pg_temp.clean('Turn into an issue', public.ops_report_for_issue('report', '0a000000-0000-4000-8000-0000000000a1')::text);
  perform pg_temp.clean('Turn into an issue', public.ops_report_for_issue('email', mail::text)::text);

  -- An issue the team has, with words quoted before today and a comment that names someone.
  raw := E'Bright Kwayuzo cannot record.\n\n**What the watch saw**\n\n**Sent from help mode** on 2026-12-01 10:00 UTC, from the screen `record` · android 2026.1201.900\n\n> it stops, call me 0712 345 678\n> Kwayuzo\n\n+++ Agent notes\n\n- `feedback:0a000000-0000-4000-8000-0000000000a1`\n\nhttps://github.com/genesis-ai-dev/langquest-next/actions/runs/12345678901';
  n := (public.ops_issue_new(jsonb_build_object('title', 'Kwayuzo cannot record', 'description', raw, 'creator', 'Zuhuratu Color', 'assignee', 'Zuhuratu Color'))->>'number')::int;
  perform public.ops_issue_comment_add('LAN-' || n, 'Zuhuratu Color', 'Kwayuzo wrote from kwayuzo.b@example.org, phone 0712 345 678. PR 12 has the fix.');
  v := public.ops_claude_issue('LAN-' || n);
  perform pg_temp.clean('an issue', v::text);
  assert v->>'description' like '%`feedback:0a000000-0000-4000-8000-0000000000a1`%actions/runs/12345678901' and v->>'description' like '%android 2026.1201.900%', 'the watch''s own lines stay: ' || (v->>'description');
  assert v->'comments'->0->>'body' = '[hidden] wrote from [hidden], phone [hidden]. PR 12 has the fix.' and v->'comments'->0->>'author' = 'a person', 'a comment: ' || (v->'comments')::text;
  perform pg_temp.clean('the list of issues', public.ops_claude_issues(jsonb_build_object('issues', jsonb_build_array('LAN-' || n), 'full', true, 'comments', true))::text);
  perform pg_temp.clean('masked.issue', masked.issue('LAN-' || n)::text);
  -- Claude's new summary goes on top, and the words below stay as the person wrote them.
  v := public.ops_claude_issue_update('LAN-' || n, '{"top": "**What is wrong:** it stops."}', 'Claude (user issues)');
  assert (select description from ops.issues where number = n) = E'**What is wrong:** it stops.\n\n' || substr(raw, position('**What the watch saw**' in raw)), 'only the top changes';
  begin
    perform public.ops_claude_issue_update('LAN-' || n, '{"description": "all of it"}', 'Claude (user issues)');
    raise exception 'took a whole text';
  exception when invalid_parameter_value then null; end;
  -- The dashboard reads it whole.
  assert diag.ops_issue(n)::text like '%Kwayuzo wrote from kwayuzo.b@example.org%', 'staff read the original';

  -- An admin's words to Claude, and the card they asked from.
  insert into ops.user_issue_notes (issue, text, by) values ('LAN-' || n, 'Ask Kwayuzo, 0712 345 678', '0e000000-0000-0000-0000-0000000000ab');
  perform pg_temp.clean('an admin''s note', public.ops_user_issue_notes('LAN-' || n)::text);
  perform public.ops_card_ask('page:userreports', 'userreports', 'User reports', E'Bright Kwayuzo · kwayuzo.b@example.org\nthe screen stays black', 'What did Kwayuzo mean?', '0e000000-0000-0000-0000-0000000000ab');
  perform public.ops_card_ask('page:storage', 'storage', 'Storage', 'Uploads 5,524,967 of 1,000,000 for Kwayuzo Family Translators', 'Why?', '0e000000-0000-0000-0000-0000000000ab');
  select jsonb_agg(x) into v from jsonb_array_elements(public.ops_card_questions_waiting()) x where x->>'card' in ('page:userreports', 'page:storage');
  perform pg_temp.clean('a question from a card', v::text);
  assert v::text like '%5,524,967 of 1,000,000%', 'the counts a question is about stay: ' || v::text;

  -- A comment on YouTube.
  select x into v from jsonb_array_elements(public.ops_tutorial_review_state()->'inputs') x where x->>'id' = '0a000000-0000-4000-8000-0000000000c1';
  perform pg_temp.clean('a comment on a tutorial', v::text);
  assert v->>'text' like '%the video is too fast', 'the rest is readable: ' || (v->>'text');

  -- The views Claude's logins read.
  foreach q in array array['select string_agg(f::text, '' '') from masked.feedback f where f.install_id = ''pd-phone''', 'select string_agg(e::text, '' '') from masked.contact_emails e where e.id = ' || mail,
      'select string_agg(r::text, '' '') from masked.roadmap_notes r where r.id = ''0a000000-0000-4000-8000-0000000000b1''', 'select string_agg(o::text, '' '') from masked.org_names o where o.org_id = ''pd-org''',
      'select string_agg(l::text, '' '') from masked.languages l where l.org_id = ''pd-org''', 'select string_agg(f::text, '' '') from masked.find(''pd-org'') f'] loop
    execute q into raw;
    perform pg_temp.clean(q, raw);
  end loop;
  assert (select name = '[hidden] Family Translators' from masked.org_names where org_id = 'pd-org'), 'an organization named after someone';
  assert (select name = 'Kiswahili' from masked.languages where org_id = 'pd-org' and language_id = 'pd-lang2'), 'a language keeps its name';
  assert (select count(*) from masked.find('translators') f where f.org_id = 'pd-org') = 1 and not exists (select 1 from masked.find('kwayuzo')), 'found by what may be read, and never by a name';
  assert masked.query_shape($q$select * from public.profiles where display_name = 'Bright Kwayuzo' and id = $1$q$) = $q$select * from public.profiles where display_name = '…' and id = $1$q$, 'a statement''s own values are out';
  assert to_regprocedure('public.ops_user_issue_media(uuid)') is null, 'no door hands out a picture';

  -- What the team typed on the map of the dashboard, which the Worker asks about: a text for each text.
  assert public.ops_claude_words(array['Ask Kwayuzo to test it', '', null, 'write kwayuzo.b@example.org', 'Claude tries 2 times.'])
    = array['Ask [hidden] to test it', '', '', 'write [hidden]', 'Claude tries 2 times.'], 'the map''s words';
  assert public.ops_claude_words('{}') = '{}';

  -- The dashboard reads what the person wrote.
  assert exists (select 1 from diag.feedback('1 day') f where f.shared_name = 'Bright Kwayuzo' and f.body like '%0712 345 678%'), 'staff read the original';
end $$;

rollback;
