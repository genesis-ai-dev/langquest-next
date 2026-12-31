-- The ops dashboard's actions log (migration *_ops_actions.sql, decisions.md
-- 153): only the service role writes it, diag_reader reads it through
-- diag.ops_actions, and a row holds ids and codes only. Run by
-- `npm run db:test`. Every write rolls back.
\set ON_ERROR_STOP on
begin;

-- The app's Worker records an action as the service role.
set local role service_role;
select public.ops_record_action('0d000000-0000-0000-0000-0000000000aa', 'run_job', 'projection', 'ok', 'started');
select public.ops_record_action('0d000000-0000-0000-0000-0000000000aa', 'feedback_done', '11111111-1111-4111-8111-111111111111', 'refused', 'not_found');
reset role;

-- Every name the Worker logs a tap under (apps/web/worker/opsActions.ts ACTION_NAMES, which
-- apps/web/test/opsActions.test.ts holds to this list) is one the log's check allows. A name it refuses
-- fails the tap itself, with "It did not work (Error)", as Close on an issue's card did.
savepoint every_name;
set local role service_role;
do $$ declare a text; begin
  foreach a in array array['agent_lesson_remove', 'assistant_limit', 'card_question', 'content_close', 'content_files', 'content_making', 'content_ready', 'content_say', 'feedback_done', 'feedback_new', 'feedback_seen', 'filming_off', 'filming_on', 'forward_add', 'forward_kind_off', 'forward_kind_on', 'forward_remove',
    'issue_change', 'issue_claim', 'issue_close', 'issue_comment', 'issue_info', 'issue_new', 'issue_release', 'issue_states', 'language_request_add', 'language_request_decline', 'line_resolved', 'line_shown', 'map_remove', 'map_save', 'quiet_ok',
    'quiet_ok_undo', 'replies_seen', 'reply_none', 'reply_open', 'reply_posted', 'report_archived', 'report_in_progress', 'report_issue', 'report_open',
    'report_resolved', 'roadmap_item', 'roadmap_suggestion', 'run_job',
    'suggestion_accepted', 'suggestion_edited', 'suggestion_fix', 'suggestion_rejected', 'tutorial_film', 'tutorial_look', 'tutorial_note', 'tutorial_setting', 'tutorials_publish',
    'user_issue_note', 'verification_decline', 'verification_grant', 'youtube_connect', 'youtube_start'] loop
    begin
      perform public.ops_record_action('0d000000-0000-0000-0000-0000000000aa', a, 'LAN-1', 'ok', null);
    exception when check_violation then
      raise exception 'ops.actions refuses %, a name the Worker logs a tap under', a;
    end;
  end loop;
end $$;
rollback to savepoint every_name;
reset role;

do $$ begin
  -- A detail that is not a code, or an action not on the list, is refused.
  begin
    perform public.ops_record_action('0d000000-0000-0000-0000-0000000000aa', 'run_job', 'projection', 'ok', 'a sentence with spaces');
    raise exception 'free text was accepted as detail';
  exception when check_violation then null;
  end;
  begin
    perform public.ops_record_action('0d000000-0000-0000-0000-0000000000aa', 'suspend_account', 'x', 'ok', null);
    raise exception 'an action off the list was accepted';
  exception when check_violation then null;
  end;
end $$;

-- diag_reader reads the latest, newest first, and cannot touch the table or write.
grant diag_reader to postgres;
set local role diag_reader;
do $$ declare v jsonb := diag.ops_actions(5); begin
  assert jsonb_typeof(v) = 'array', 'ops_actions is an array';
  assert v->0->>'action' in ('run_job', 'feedback_done'), 'ops_actions has the rows';
  assert (select count(*) from jsonb_object_keys(v->0)) = 6, 'ops_actions returns at, profileId, action, target, result, detail';
  begin
    perform 1 from ops.actions;
    raise exception 'diag_reader read ops.actions directly';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ops_record_action('0d000000-0000-0000-0000-0000000000aa', 'run_job', 'projection', 'ok', null);
    raise exception 'diag_reader wrote an action';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Nobody signed in may write or read it.
set local role authenticated;
do $$ begin
  begin
    perform public.ops_record_action('0d000000-0000-0000-0000-0000000000aa', 'run_job', 'projection', 'ok', null);
    raise exception 'authenticated wrote an action';
  exception when insufficient_privilege then null;
  end;
  begin
    perform diag.ops_actions(5);
    raise exception 'authenticated read the actions';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Quiet installs by account (each with work after its diagnostics stopped, below): an account with
-- two quiet phones and one that still reports, one with
-- a browser gone quiet (left out), one with no other device that reports, and one that nothing reports for.
-- Account a's second OnePlus8Pro ran beside the quiet one for weeks: two phones, so the quiet one counts.
-- Account d reinstalled on its tablet and its iPhone (LAN-315): a newer install on the same kind of
-- device replaced each old one, so only the tablet's newest install, quiet too, counts.
insert into auth.users (id, email) values
  ('0d000000-0000-0000-0000-00000000000a', 'quiet-a@example.org'),
  ('0d000000-0000-0000-0000-00000000000b', 'quiet-b@example.org');
insert into diag.installs (install_id, profile_id, context, first_seen, last_seen) values
  ('qa-1', '0d000000-0000-0000-0000-00000000000a', '{"os":"android","model":"OnePlus8Pro"}', now() - interval '25 days', now() - interval '5 days'),
  ('qa-2', '0d000000-0000-0000-0000-00000000000a', '{"os":"ios"}', now() - interval '20 days', now() - interval '6 days'),
  ('qa-3', '0d000000-0000-0000-0000-00000000000a', '{"os":"android","model":"OnePlus8Pro"}', now() - interval '20 days', now() - interval '1 hour'),
  ('qa-old', '0d000000-0000-0000-0000-00000000000a', '{"os":"android"}', now() - interval '50 days', now() - interval '40 days'),
  ('qb-1', '0d000000-0000-0000-0000-00000000000b', '{"os":"android","model":"Pixel 5"}', now() - interval '10 days', now() - interval '4 days'),
  ('qb-2', '0d000000-0000-0000-0000-00000000000b', '{"os":"web"}', now() - interval '10 days', now() - interval '1 hour'),
  ('qb-web', '0d000000-0000-0000-0000-00000000000b', '{"os":"web"}', now() - interval '10 days', now() - interval '4 days'),
  ('qc-1', 'quiet-alone', '{"os":"android"}', now() - interval '10 days', now() - interval '4 days'),
  ('qd-1', 'quiet-reinstalls', '{"os":"android","model":"KB1004S"}', now() - interval '12 days', now() - interval '10 days'),
  ('qd-2', 'quiet-reinstalls', '{"os":"android","model":"KB1004S"}', now() - interval '10 days', now() - interval '6 days'),
  ('qd-3', 'quiet-reinstalls', '{"os":"android","model":"KB1004S"}', now() - interval '6 days', now() - interval '4 days'),
  ('qd-4', 'quiet-reinstalls', '{"os":"ios"}', now() - interval '9 days', now() - interval '5 days'),
  ('qd-5', 'quiet-reinstalls', '{"os":"ios"}', now() - interval '5 days', now() - interval '1 hour'),
  ('qe-1', 'quiet-put-away', '{"os":"android","model":"Moto G"}', now() - interval '9 days', now() - interval '5 days'),
  ('qe-2', 'quiet-put-away', '{"os":"android","model":"Tab A"}', now() - interval '8 days', now() - interval '6 days'),
  ('qe-3', 'quiet-put-away', '{"os":"ios"}', now() - interval '8 days', now() - interval '1 hour');
-- Each device's last work, as diag.ops_uploads_fill keeps it (LAN-315). A quiet install counts only
-- when its work still arrived more than a day after its diagnostics stopped: account e put its two
-- Android phones away, one with no work after its last diagnostics and one with work 20 hours
-- after, and uses its iPhone. The replaced installs qd-1 and qd-2 still sent work: still left out.
insert into diag.device_work (device_id, last_at) values
  ('qa-1', now() - interval '2 hours'), ('qa-2', now() - interval '3 days'), ('qa-old', now() - interval '1 day'),
  ('qb-1', now() - interval '1 day'), ('qb-web', now() - interval '1 day'), ('qc-1', now() - interval '1 day'),
  ('qd-1', now() - interval '1 day'), ('qd-2', now() - interval '1 day'), ('qd-3', now() - interval '1 day'),
  ('qe-1', now() - interval '5 days'), ('qe-2', now() - interval '6 days' + interval '20 hours')
on conflict (device_id) do update set last_at = excluded.last_at;
do $$ declare v jsonb := diag.ops_quiet_accounts(); before int := (v->>'count')::int; a jsonb; begin
  assert not exists (select 1 from jsonb_array_elements(v->'accounts') x where x->>'profile' = 'quiet-put-away'),
    'a phone whose work stopped with its diagnostics was put away, not silent: not listed';
  select x into a from jsonb_array_elements(v->'accounts') x where x->>'profile' = 'quiet-reinstalls';
  assert (a->>'quiet')::int = 1 and a->'devices' = '{"KB1004S":1}'::jsonb,
    'a reinstall replaces the old install on the same kind of device: only the newest quiet one counts';
  select x into a from jsonb_array_elements(v->'accounts') x where x->>'profile' = '0d000000-0000-0000-0000-00000000000a';
  assert (a->>'quiet')::int = 2, 'two quiet installs: not the one past 30 days, not the one that reports';
  assert (a->>'reporting')::int = 1, 'one install still reports';
  assert a->'devices' = '{"OnePlus8Pro":1,"ios":1}'::jsonb, 'quiet installs by device, the system where there is no model';
  assert not exists (select 1 from jsonb_array_elements(v->'accounts') x where x->>'profile' = 'quiet-alone'), 'no other device reports: not listed';
  assert (select count(*) from jsonb_array_elements(v->'accounts') x where x->>'profile' = '0d000000-0000-0000-0000-00000000000b') = 1, 'a browser that reports counts as another device';
  assert (select (x->>'quiet')::int from jsonb_array_elements(v->'accounts') x where x->>'profile' = '0d000000-0000-0000-0000-00000000000b') = 1, 'a quiet browser is left out';

  -- Marked: it leaves the list and the count, shows who marked it, and comes back with Undo.
  assert public.ops_quiet_account_mark('0d000000-0000-0000-0000-00000000000a', true, '0d000000-0000-0000-0000-0000000000aa') = 'marked', 'marked';
  assert public.ops_quiet_account_mark('0d000000-0000-0000-0000-00000000000a', true, '0d000000-0000-0000-0000-0000000000aa') = 'marked', 'marking twice is the same';
  v := diag.ops_quiet_accounts();
  assert (v->>'count')::int = before - 2 and (v->>'markedCount')::int = 2, 'its two installs leave the count';
  assert not exists (select 1 from jsonb_array_elements(v->'accounts') x where x->>'profile' = '0d000000-0000-0000-0000-00000000000a'), 'it leaves the list';
  assert v->'marked'->0->>'profile' = '0d000000-0000-0000-0000-00000000000a' and (v->'marked'->0->>'quiet')::int = 2
    and v->'marked'->0->>'by' = '0d000000-0000-0000-0000-0000000000aa' and v->'marked'->0->>'at' is not null, 'the marked list says who and when';
  assert public.ops_quiet_account_mark('0d000000-0000-0000-0000-00000000000a', false, '0d000000-0000-0000-0000-0000000000aa') = 'unmarked', 'undone';
  v := diag.ops_quiet_accounts();
  assert (v->>'count')::int = before and (v->>'markedCount')::int = 0 and jsonb_array_length(v->'marked') = 0, 'it counts again';

  assert public.ops_quiet_account_mark('0d000000-0000-0000-0000-0000000000ff', true, '0d000000-0000-0000-0000-0000000000aa') = 'not_found', 'an account that is not there';

  -- A deleted account's mark goes with it.
  perform public.ops_quiet_account_mark('0d000000-0000-0000-0000-00000000000b', true, '0d000000-0000-0000-0000-0000000000aa');
  delete from auth.users where id = '0d000000-0000-0000-0000-00000000000b';
  assert not exists (select 1 from ops.quiet_accounts_ok where profile_id = '0d000000-0000-0000-0000-00000000000b'), 'the mark goes with the account';

  -- Both actions are on the log's list.
  perform public.ops_record_action('0d000000-0000-0000-0000-0000000000aa', 'quiet_ok', '0d000000-0000-0000-0000-00000000000a', 'ok', null);
  perform public.ops_record_action('0d000000-0000-0000-0000-0000000000aa', 'quiet_ok_undo', '0d000000-0000-0000-0000-00000000000a', 'ok', null);
end $$;

-- diag_reader reads the list only, and only the service role marks.
set local role diag_reader;
do $$ begin
  perform diag.ops_quiet_accounts();
  begin
    perform 1 from ops.quiet_accounts_ok;
    raise exception 'diag_reader read the marks directly';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ops_quiet_account_mark('0d000000-0000-0000-0000-00000000000a', true, '0d000000-0000-0000-0000-0000000000aa');
    raise exception 'diag_reader marked an account';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
set local role authenticated;
do $$ begin
  begin
    perform public.ops_quiet_account_mark('0d000000-0000-0000-0000-00000000000a', true, '0d000000-0000-0000-0000-0000000000aa');
    raise exception 'authenticated marked an account';
  exception when insufficient_privilege then null;
  end;
  begin
    perform diag.ops_quiet_accounts();
    raise exception 'authenticated read the list';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
set local role service_role;
select public.ops_quiet_account_mark('0d000000-0000-0000-0000-00000000000a', true, '0d000000-0000-0000-0000-0000000000aa');
reset role;

rollback;
