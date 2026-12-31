-- Emails to the team (migrations 20261218220000_forward_reports.sql and 20261229213000_team_emails.sql,
-- docs/decisions/2026-12-29-each-address-chooses-which-emails-it-gets.md): staff add and remove addresses and choose
-- what each gets, a kind nobody wants is never claimed, each other kind of thing goes once with its words, a
-- claim hands each copy to one run only, with the list, a copy that missed every address goes back for another try
-- and stops after 3, a test account's report and an email from the sending address never go, and nobody signed in
-- reads the list. The history has each email to each address (20261230174500_team_email_history.sql). Run by `npm run db:test`. Every write rolls back.
\set ON_ERROR_STOP on
begin;

do $$ declare
  v jsonb; r text; n int;
  fb uuid := '0f000000-0000-4000-8000-000000000001';
  old_fb uuid := '0f000000-0000-4000-8000-000000000002';
  test_fb uuid := '0f000000-0000-4000-8000-000000000003';
  mail bigint;
begin
  -- Nothing waits for an empty list, and nothing is claimed.
  insert into diag.feedback (id, profile_id, kind, body, install_id, shared_name, shared_email, screenshot)
    values (fb, 'forward-smoke-person', 'bug', 'It broke', 'inst-forward-1', 'Ana', 'ana@example.org', '\xffd8ff00'::bytea);
  insert into diag.feedback (id, profile_id, kind, body, install_id, created_at)
    values (old_fb, 'forward-smoke-person', 'idea', 'Old', 'inst-forward-1', now() - interval '3 days');
  insert into ops.watch_ignored (profile_id, note) values ('forward-smoke-tester', 'smoke') on conflict do nothing;
  insert into diag.feedback (id, profile_id, kind, body, install_id) values (test_fb, 'forward-smoke-tester', 'bug', 'Test', 'inst-forward-2');
  insert into ops.contact_emails (mailbox, uid_validity, uid, received_at, sender_email, subject, body)
    values ('contact@langquest.org', 1, 9001, now(), 'ben@example.org', 'Hi', 'Hello') returning id into mail;
  insert into ops.contact_emails (mailbox, uid_validity, uid, received_at, sender_email, subject, body)
    values ('contact@langquest.org', 1, 9002, now(), 'invites@frontierrnd.com', 'Problem from help mode: x', 'copy');
  delete from ops.forward_addresses;
  v := public.ops_forward_claim(3, 'invites@frontierrnd.com');
  assert v->'to' = '[]'::jsonb and v->'items' = '[]'::jsonb, 'an empty list claims nothing';
  assert not exists (select 1 from ops.forward_copies c where c.kind = 'feedback' and c.ref = fb::text), 'and leaves the report waiting';

  -- The list: added, the same again, a contact mailbox, not an address, removed.
  assert public.ops_forward_address(' Staff@Example.org ', true, 'p1') = 'added', 'an address is added';
  assert public.ops_forward_address('staff@example.org', true, 'p1') = 'exists', 'the same address twice is one';
  assert public.ops_forward_address('contact@langquest.org', true, 'p1') = 'invalid', 'a contact mailbox cannot get copies';
  assert public.ops_forward_address('not an address', true, 'p1') = 'invalid', 'nor something that is not an address';
  assert public.ops_forward_address('two@example.org', true, 'p1') = 'added', 'a second address';
  assert public.ops_forward_address('two@example.org', false, 'p1') = 'removed', 'an address is removed';
  assert public.ops_forward_address('two@example.org', false, 'p1') = 'missing', 'and is gone';

  -- A claim: the new report and the email, never the old report, the test account's or the copy of our own.
  v := public.ops_forward_claim(10, 'invites@frontierrnd.com');
  assert v->'to' = '["staff@example.org"]'::jsonb, 'the list comes with the claim';
  assert jsonb_array_length(v->'items') = 2, 'two copies wait: ' || (v->'items')::text;
  assert v->'items'->0->>'id' = fb::text and v->'items'->0->>'email' = 'ana@example.org' and v->'items'->0->>'screenshot' = '/9j/AA==',
    'the report comes with its address and its picture as base64';
  assert v->'items'->1->>'id' = mail::text and v->'items'->1->>'senderEmail' = 'ben@example.org', 'then the email';
  v := public.ops_forward_claim(10, 'invites@frontierrnd.com');
  assert v->'items' = '[]'::jsonb, 'a claimed copy goes to no second run';

  -- How it went: the report reached the list; the email reached no address and waits again.
  n := public.ops_forward_done(jsonb_build_array(
    jsonb_build_object('kind', 'feedback', 'id', fb, 'sent', 1, 'error', null),
    jsonb_build_object('kind', 'email', 'id', mail::text, 'sent', 0, 'error', '1 of 1 not sent: E_RATE_LIMIT_EXCEEDED')));
  assert n = 2, 'both changed';
  assert (select sent_at is not null from ops.forward_copies where kind = 'feedback' and ref = fb::text), 'the report is sent';
  assert (select sent_at is null and claim is null from ops.forward_copies where kind = 'email' and ref = mail::text), 'the email waits again';
  v := public.ops_forward_claim(10, 'invites@frontierrnd.com');
  assert jsonb_array_length(v->'items') = 1 and v->'items'->0->>'kind' = 'email', 'and is claimed again';
  perform public.ops_forward_done(jsonb_build_array(jsonb_build_object('kind', 'email', 'id', mail::text, 'sent', 0, 'error', 'E_RATE_LIMIT_EXCEEDED')));
  v := public.ops_forward_claim(10, 'invites@frontierrnd.com');
  perform public.ops_forward_done(jsonb_build_array(jsonb_build_object('kind', 'email', 'id', mail::text, 'sent', 0, 'error', 'E_RATE_LIMIT_EXCEEDED')));
  v := public.ops_forward_claim(10, 'invites@frontierrnd.com');
  assert v->'items' = '[]'::jsonb, 'after 3 tries it stops';

  -- The page: the list, one copy sent, the email that failed.
  v := diag.ops_forwarding();
  assert v->'to'->0->>'email' = 'staff@example.org' and jsonb_array_length(v->'to'->0->'kinds') = 8, 'the page shows the list, a new address with every kind';
  assert (v->>'sent')::int >= 1, 'and the copies that went';
  assert exists (select 1 from jsonb_array_elements(v->'failed') f where f->>'kind' = 'email' and f->>'error' = 'E_RATE_LIMIT_EXCEEDED'), 'and the one that failed';

  -- Each address the Worker tried is in the history, with why an email did not go; a later try takes its place. A Worker
  -- that names no address (above) writes none.
  assert not exists (select 1 from ops.forward_sends s where s.ref in (fb::text, mail::text)), 'no address named, none kept';
  perform public.ops_forward_done(jsonb_build_array(jsonb_build_object('kind', 'email', 'id', mail::text, 'sent', 0, 'error', 'E_X',
    'to', '[{"email":"Staff@example.org","error":"E_X"}]'::jsonb)));
  v := diag.ops_forward_history('staff@example.org', null);
  assert v->>'total' = '1' and v->'sends'->0->>'error' = 'E_X' and v->'sends'->0->>'title' = 'Hi', 'an email that did not go, with its subject: ' || v::text;
  perform public.ops_forward_done(jsonb_build_array(
    jsonb_build_object('kind', 'email', 'id', mail::text, 'sent', 1, 'error', null, 'to', '[{"email":"staff@example.org","error":null},{"email":"two@example.org","error":null}]'::jsonb),
    jsonb_build_object('kind', 'feedback', 'id', fb, 'sent', 1, 'error', null, 'to', '[{"email":"staff@example.org","error":null}]'::jsonb)));
  v := diag.ops_forward_history('Staff@example.org', null);
  assert v->>'total' = '2' and not v->'sends' @? '$[*] ? (@.error != null)', 'then it went: ' || v::text;
  assert v->'sends' @> '[{"kind":"feedback","title":"It broke","to":"staff@example.org"}]', 'and the report, with its first words';
  v := diag.ops_forward_history(null, 'email');
  assert v->>'total' = '2' and v->'sends' @> '[{"to":"two@example.org"}]', 'one kind, to every address, one off the list too';
  assert diag.ops_forward_history(null, null)->>'total' = '0', 'nothing asked, nothing told';
  update diag.feedback set body = '', voice = '\x00'::bytea, voice_format = 'm4a', voice_ms = 1000 where id = fb;
  assert diag.ops_forward_history(null, 'feedback')->'sends'->0->>'title' = '', 'a voice note alone has no words';
  delete from ops.contact_emails where id = mail;
  assert diag.ops_forward_history(null, 'email')->'sends'->0->'title' = 'null'::jsonb, 'a deleted email leaves no words here';
  update ops.forward_sends set at = now() - interval '366 days' where email = 'two@example.org';
  perform public.ops_forward_done('[]');
  assert not exists (select 1 from ops.forward_sends where email = 'two@example.org'), 'a year, then gone';
end $$;

-- Each address gets the kinds with a checkmark, and every other kind of thing goes once, with what its email needs.
do $$ declare
  v jsonb; items jsonb; n int; k text; i jsonb;
  all_kinds text[] := array['feedback', 'email', 'comment', 'content', 'bluecheck', 'language', 'roadmap', 'urgent'];
  person uuid := '0f000000-0000-4000-8000-0000000000aa';
  tester uuid := '0f000000-0000-4000-8000-0000000000ab';
  req uuid := '0f000000-0000-4000-8000-0000000000b1';
begin
  assert ops.forward_kinds() = all_kinds, 'the kinds are those of server/teamEmails.ts';
  delete from ops.forward_addresses;
  delete from ops.forward_copies;
  delete from diag.feedback; delete from ops.contact_emails; delete from ops.tutorial_inputs; delete from ops.roadmap_notes;
  delete from public.languoid_requests; delete from public.org_verification_requests; delete from public.content_requests; delete from ops.forward_faults;

  insert into auth.users (id, email) values (person, 'person@forward.example.org'), (tester, 'tester@forward.example.org');
  insert into ops.watch_ignored (profile_id, note) values (tester::text, 'smoke') on conflict do nothing;
  insert into ops.tutorial_inputs (kind, ref, channel_id, language, youtube_id, text, at)
    values ('comment', 'UgxForwardSmoke1', 'UCabcdefghijklmnopqrstuv', 'es', 'abcdefghijk', 'Secret words', now() - interval '5 days');
  insert into ops.tutorial_inputs (kind, text, by, at) values ('note', 'A note of ours', person, now());
  insert into public.content_requests (id, org_id, asked_by, what, files, file_bytes, due_on)
    values (req, 'forward-smoke-org', person::text, 'Our guides', '[{"path":"a.docx","hash":"x"},{"path":"b.docx","hash":"y"}]', 2048, current_date + 2);
  insert into public.content_request_messages (request_id, from_team, by_id, body) values (req, false, person::text, 'Any news?'), (req, true, 'staff', 'Soon');
  insert into public.org_verification_requests (org_id, requested_by, domain, email, status, email_confirmed_at)
    values ('forward-smoke-org', person, 'forward.example.org', 'admin@forward.example.org', 'waiting', now());
  insert into public.org_verification_requests (org_id, requested_by, domain, email) values ('forward-smoke-org-2', person, 'two.example.org', 'admin@two.example.org');
  insert into public.languoid_requests (requested_by, name, other_names, place) values (person, 'Smoke Tamang', '{Tamang}', 'Nepal'), (tester, 'Test language', '{}', '');
  insert into ops.roadmap_notes (importance, words, email, language, suggestion, state) values (3, 'Dark mode', 'ana@example.org', 'en', true, 'new');

  -- A fault: kept once however often it shows, and sent only after a second look.
  assert public.ops_forward_faults('[{"line":"backup-old","title":"The backup is old","text":"40 hours","link":"javascript:x"}]') = 1, 'a new fault';
  assert public.ops_forward_faults('[{"line":"backup-old","title":"The backup is old","text":"41 hours"}]') = 0, 'the same fault again';
  assert not exists (select 1 from ops.forward_waiting('') w where w.kind = 'urgent'), 'one look sends nothing';
  update ops.forward_faults set began_at = now() - interval '10 minutes';
  assert (select count(*) from ops.forward_waiting('') w where w.kind = 'urgent') = 1, 'two looks do';
  assert (select link is null and body = '41 hours' from ops.forward_faults), 'only an https link is kept, and the newest words';

  perform public.ops_forward_address('all@example.org', true, 'p1');
  perform public.ops_forward_address('some@example.org', true, 'p1');
  foreach k in array all_kinds loop
    if k <> 'urgent' then assert public.ops_forward_kind('Some@example.org', k, false) = 'off', 'a checkmark cleared: ' || k; end if;
  end loop;
  assert (select kinds from ops.forward_addresses where email = 'some@example.org') = array['urgent'], 'one kind left';
  assert public.ops_forward_kind('some@example.org', 'urgent', true) = 'on', 'set again, it is there once';
  assert (select kinds from ops.forward_addresses where email = 'some@example.org') = array['urgent'], 'once';
  assert public.ops_forward_kind('nobody@example.org', 'urgent', true) = 'missing' and public.ops_forward_kind('some@example.org', 'all', true) = 'invalid', 'no such address, no such kind';
  assert public.ops_forward_wanted('urgent') and public.ops_forward_wanted('comment'), 'both are wanted';

  -- Nobody wants the roadmap: its suggestion is not claimed, and waits.
  assert public.ops_forward_kind('all@example.org', 'roadmap', false) = 'off', 'no roadmap ideas';
  assert not public.ops_forward_wanted('roadmap'), 'nobody wants them';

  -- The Worker before this one names no kinds: it gets none of the new ones.
  assert public.ops_forward_claim(10, '')->'items' = '[]'::jsonb, 'the Worker before gets only what it knows';

  items := public.ops_forward_claim(10, '', all_kinds)->'items';
  assert (select array_agg(x->>'kind' order by x->>'kind') from jsonb_array_elements(items) x) = array['bluecheck', 'comment', 'content', 'content', 'language', 'urgent'],
    'each thing once, no note of ours, no unconfirmed check, no test account: ' || items::text;
  assert items->0->>'kind' = 'urgent' and items->0->'to' = '["all@example.org", "some@example.org"]'::jsonb, 'the fault first, to both';
  for i in select x from jsonb_array_elements(items) x where x->>'kind' <> 'urgent' loop
    assert i->'to' = '["all@example.org"]'::jsonb, 'the rest only to the address that wants it';
  end loop;
  select x into i from jsonb_array_elements(items) x where x->>'kind' = 'comment';
  assert i->>'commentId' = 'UgxForwardSmoke1' and i::text not like '%Secret words%', 'a comment comes without its words';
  select x into i from jsonb_array_elements(items) x where x->>'what' = 'request';
  assert i->>'body' = 'Our guides' and (i->>'files')::int = 2, 'a request with its words and how many files';
  select x into i from jsonb_array_elements(items) x where x->>'kind' = 'bluecheck';
  assert i->>'domain' = 'forward.example.org' and i::text not like '%admin@%', 'a blue check without the email address';
  assert public.ops_forward_claim(10, '', all_kinds)->'items' = '[]'::jsonb, 'claimed once';
  n := public.ops_forward_done((select jsonb_agg(jsonb_build_object('kind', x->>'kind', 'id', x->>'id', 'sent', 1, 'error', null)) from jsonb_array_elements(items) x));
  assert n = 6, 'all six went';
  assert not exists (select 1 from jsonb_array_elements(items) x where coalesce(ops.forward_title(x->>'kind', x->>'id'), '-') = '-' ), 'the history can say what each was about';
  assert ops.forward_title('language', (select x->>'id' from jsonb_array_elements(items) x where x->>'kind' = 'language')) = 'Smoke Tamang', 'by its name';
  assert (select ops.forward_title('comment', i.id::text) not like '%Secret%' from ops.tutorial_inputs i where i.kind = 'comment'), 'a comment without its words';
  update ops.forward_copies set claim = null;
  assert public.ops_forward_claim(10, '', all_kinds)->'items' = '[]'::jsonb, 'and never again';

  -- A fault that comes back within a day is the same one; after a day without it, a new one.
  update ops.forward_faults set seen_at = now() - interval '20 hours';
  assert public.ops_forward_faults('[{"line":"backup-old","title":"t","text":"x"}]') = 0, 'the same one';
  update ops.forward_faults set began_at = now() - interval '3 days', seen_at = now() - interval '25 hours';
  assert public.ops_forward_faults('[{"line":"backup-old","title":"t","text":"x"}]') = 1, 'a new one';

  -- Ideas from the public roadmap: at most 50 a day.
  perform public.ops_forward_kind('all@example.org', 'roadmap', true);
  insert into ops.forward_copies (kind, ref, at, tries, sent_at) select 'roadmap', 'old-' || g, now(), 1, now() from generate_series(1, 50) g;
  assert public.ops_forward_claim(10, '', array['roadmap'])->'items' = '[]'::jsonb, '50 went today: the next waits';
  update ops.forward_copies set first_at = now() - interval '25 hours' where kind = 'roadmap';
  v := public.ops_forward_claim(10, '', array['roadmap'])->'items'->0;
  assert v->>'body' = 'Dark mode' and v->>'email' = 'ana@example.org', 'a suggestion with its words and address';
  assert v->'about' = 'null'::jsonb, 'a suggestion is on no item';

  -- A note on an item goes with the item's title; an answer without words does not, nor a suggestion an admin answered.
  delete from ops.roadmap_notes; delete from ops.forward_copies;
  insert into ops.roadmap_items (id, state, title, created_by, updated_by) values (req, 'planned', 'Smoke item', person, person);
  insert into ops.roadmap_notes (item, importance, words, email, language) values (req, 2, 'We need it offline', null, 'en');
  insert into ops.roadmap_notes (item, importance, words, email, language) values (req, 3, null, 'ana@example.org', 'en');
  insert into ops.roadmap_notes (item, importance, words, language, suggestion, state) values (req, 1, 'Joined', 'en', true, 'added'), (null, 1, 'Hidden', 'en', true, 'hidden');
  items := public.ops_forward_claim(10, '', array['roadmap'])->'items';
  assert jsonb_array_length(items) = 1 and items->0->>'body' = 'We need it offline' and items->0->>'about' = 'Smoke item', 'only the note with words: ' || items::text;
  assert ops.forward_title('roadmap', items->0->>'id') = 'Smoke item: We need it offline', 'the history names the item';
  begin perform public.ops_forward_done('[{"kind":"other","id":"1","sent":1}]'); raise exception 'took a kind that is none';
  exception when invalid_parameter_value then null; end;
end $$;

-- Nobody signed in reads the list or calls the functions; diag_reader reads only the page's answer.
savepoint walls;
set local role authenticated;
do $$ begin
  begin perform 1 from ops.forward_addresses; raise exception 'authenticated read the list';
  exception when insufficient_privilege then null; end;
  begin perform public.ops_forward_address('x@example.org', true, 'p'); raise exception 'authenticated changed the list';
  exception when insufficient_privilege then null; end;
  begin perform public.ops_forward_claim(1, ''); raise exception 'authenticated claimed copies';
  exception when insufficient_privilege then null; end;
  begin perform public.ops_forward_kind('x@example.org', 'email', true); raise exception 'authenticated set a checkmark';
  exception when insufficient_privilege then null; end;
  begin perform public.ops_forward_faults('[]'); raise exception 'authenticated wrote faults';
  exception when insufficient_privilege then null; end;
  begin perform 1 from ops.forward_copies; raise exception 'authenticated read the copies';
  exception when insufficient_privilege then null; end;
  begin perform 1 from ops.forward_sends; raise exception 'authenticated read the history';
  exception when insufficient_privilege then null; end;
  begin perform diag.ops_forward_history(null, 'email'); raise exception 'authenticated asked for the history';
  exception when insufficient_privilege then null; end;
end $$;
rollback to savepoint walls;
set local role diag_reader;
select diag.ops_forwarding() is not null and diag.ops_forward_history(null, 'email') is not null as reads_the_page;
reset role;

rollback;
