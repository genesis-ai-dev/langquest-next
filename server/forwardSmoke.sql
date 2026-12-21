-- The list that gets a copy of each report and contact email by email (migration 20261218220000_forward_reports.sql,
-- docs/decisions/2026-12-18-reports-and-contact-emails-go-by-email-to-a-list.md): staff add and remove addresses, a
-- claim hands each copy to one run only, with the list, a copy that missed every address goes back for another try
-- and stops after 3, a test account's report and an email from the sending address never go, and nobody signed in
-- reads the list. Run by `npm run db:test`. Every write rolls back.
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
  assert (select forward_tries from diag.feedback where id = fb) = 0, 'and leaves the report waiting';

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
  assert (select forwarded_at is not null from diag.feedback where id = fb), 'the report is sent';
  assert (select forwarded_at is null and forward_claim is null from ops.contact_emails where id = mail), 'the email waits again';
  v := public.ops_forward_claim(10, 'invites@frontierrnd.com');
  assert jsonb_array_length(v->'items') = 1 and v->'items'->0->>'kind' = 'email', 'and is claimed again';
  perform public.ops_forward_done(jsonb_build_array(jsonb_build_object('kind', 'email', 'id', mail::text, 'sent', 0, 'error', 'E_RATE_LIMIT_EXCEEDED')));
  v := public.ops_forward_claim(10, 'invites@frontierrnd.com');
  perform public.ops_forward_done(jsonb_build_array(jsonb_build_object('kind', 'email', 'id', mail::text, 'sent', 0, 'error', 'E_RATE_LIMIT_EXCEEDED')));
  v := public.ops_forward_claim(10, 'invites@frontierrnd.com');
  assert v->'items' = '[]'::jsonb, 'after 3 tries it stops';

  -- The page: the list, one copy sent, the email that failed.
  v := diag.ops_forwarding();
  assert v->'to'->0->>'email' = 'staff@example.org', 'the page shows the list';
  assert (v->>'sent')::int >= 1, 'and the copies that went';
  assert exists (select 1 from jsonb_array_elements(v->'failed') f where f->>'kind' = 'email' and f->>'error' = 'E_RATE_LIMIT_EXCEEDED'), 'and the one that failed';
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
end $$;
rollback to savepoint walls;
set local role diag_reader;
select diag.ops_forwarding() is not null as reads_the_page;
reset role;

rollback;
