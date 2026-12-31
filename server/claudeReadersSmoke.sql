-- Claude's two read-only logins (migration 20261121194800_claude_readers.sql,
-- docs/production-reads.md). Run by `npm run db:test` as supabase_admin,
-- which may give each a password for the run and log in as it, so the
-- role's own settings apply as they do on the hosted project. Each login is
-- locked again at the end.

\set ON_ERROR_STOP on

-- ---- what both logins are -------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in select rolname, rolconfig, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls from pg_roles where rolname in ('claude_reader', 'agent_reader') loop
    if r.rolsuper or r.rolcreaterole or r.rolcreatedb then raise exception '% may do more than read', r.rolname; end if;
    if not r.rolbypassrls then raise exception '% would read every table empty', r.rolname; end if;
    if not ('default_transaction_read_only=on' = any (r.rolconfig)) then raise exception '% is not read-only by default', r.rolname; end if;
    if not ('statement_timeout=15s' = any (r.rolconfig)) then raise exception '% has no 15 s limit', r.rolname; end if;
  end loop;
  if (select count(*) from pg_roles where rolname in ('claude_reader', 'agent_reader')) <> 2 then raise exception 'a login is missing'; end if;
end $$;

-- Neither may write, truncate or own anything, in any schema it can reach.
do $$
declare
  bad text;
begin
  select string_agg(format('%s %s', r.rolname, c.oid::regclass), ', ') into bad
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('claude_reader'), ('agent_reader')) r(rolname)
   where c.relkind in ('r', 'v', 'm', 'p')
     and n.nspname not in ('pg_catalog', 'information_schema', 'net')
     and has_schema_privilege(r.rolname, n.nspname, 'usage')
     and (has_table_privilege(r.rolname, c.oid, 'insert, update, delete, truncate') or pg_get_userbyid(c.relowner) = r.rolname);
  if bad is not null then raise exception 'may write: %', bad; end if;
end $$;

-- No column that holds a secret or an email is readable by claude_reader.
-- A new table with one revokes it in its own migration; a column that only
-- looks like one (a content hash, a key in a list of numbers) goes here.
do $$
declare
  bad text;
begin
  select string_agg(format('%I.%I.%I', c.table_schema, c.table_name, c.column_name), ', ') into bad
    from information_schema.columns c
   where c.table_schema not in ('pg_catalog', 'information_schema', 'net')
     and has_schema_privilege('claude_reader', c.table_schema, 'usage')
     and has_column_privilege('claude_reader', format('%I.%I', c.table_schema, c.table_name), c.column_name, 'select')
     and c.column_name ~* '(token|secret|password|email|_hash$|^ip$|seed|user_code|^key$)'
     and c.column_name !~ '(_id|_at|_sent)$'
     and format('%s.%s', c.table_name, c.column_name) not in (
       -- a library document's hash, and a file's that it names (the index of LangQuest's copy of FIA's files)
       'library_document_files.doc_hash', 'library_document_files.file_hash',
       -- a library document's hash again, beside how much it brings with it (docs/offline-content-plan.md section 5)
       'library_document_sizes.doc_hash',
       'library_versions.doc_hash', 'monthly.key', 'hourly.key', 'daily.key', 'detail_filters.key',
       'ledger.key', 'stamps.key', 'languoid_property.key', 'region_property.key', 'region_staging.key',
       'languoid_property_staging.key', '_languoid_staged_property.key', 'user_issues.key', 'user_issue_logs.key',
       -- how many Claude tokens an agent's session used: a count, not a key (migration 20261217063000_claude_sessions.sql)
       'claude_sessions.tokens');
  if bad is not null then raise exception 'claude_reader reads a secret or an email: %', bad; end if;
end $$;

-- Neither login reads a personal column (names, pictures, voice, what a person typed): what Claude may
-- know of those is in the views of `masked`, where every word we do not know is hidden (migrations
-- 20261124223000_agent_reader_all_but_personal.sql and 20261231051700_claude_gets_no_personal_data.sql,
-- docs/decisions/2026-12-31-claude-gets-no-personal-data.md). A new table with such a column revokes it from
-- both in its own migration.
do $$
declare
  bad text;
begin
  select string_agg(format('%s %I.%I.%I', r.rolname, c.table_schema, c.table_name, c.column_name), ', ') into bad
    from information_schema.columns c
    cross join (values ('claude_reader'), ('agent_reader')) r(rolname)
   where c.table_schema not in ('pg_catalog', 'information_schema', 'net', 'masked', 'extensions')
     and has_schema_privilege(r.rolname, c.table_schema, 'usage')
     and has_column_privilege(r.rolname, format('%I.%I', c.table_schema, c.table_name), c.column_name, 'select')
     and c.data_type not in ('boolean', 'integer', 'bigint', 'smallint', 'timestamp with time zone', 'date')
     and (c.column_name ~* '(token|secret|password|email|_hash$|^ip$|seed|user_code|^key$)'
          -- A name, a picture, a voice, what someone typed, and who did something by their name.
          or c.column_name ~* '(name|label|note|body|words|subject|message|description|comment|avatar|picture|photo|image|screenshot|voice|phone|mail|author|creator|assignee|admins|domain|title|details?$|english|reply|answer|resolution|^text$|^payload$|granted_by|revoked_by|decided_by|updated_by|started_by|confirmed_by|resolved_by|requested_by|accepted_by|moved_by|added_by|claimed_by)')
     and c.column_name !~ '(_id|_at|_sent|_hlc|_event|_ms|_format)$'
     -- The app's lists of the world's languages and countries: public data.
     and not (c.table_schema = 'public' and c.table_name ~ '^_?(languoid|region)(_|$)' and c.table_name <> 'languoid_requests')
     and format('%s.%s', c.table_name, c.column_name) not in (
       -- a library document's hash, and a file's that it names (the index of LangQuest's copy of FIA's files)
       'library_document_files.doc_hash', 'library_document_files.file_hash', 'library_document_sizes.doc_hash',
       'library_versions.doc_hash', 'monthly.key', 'hourly.key', 'daily.key', 'detail_filters.key',
       'ledger.key', 'stamps.key', 'user_issues.key', 'user_issue_logs.key',
       -- a Bible timing's answer, a Bible's name and fileset: no person's words
       'timing_job_results.body', 'timing_jobs.bible_name', 'timing_jobs.claimed_by',
       -- profile ids and codes, never a name: who asked for, gave, took or ended something
       'library_moves.accepted_by', 'timing_jobs.requested_by', 'org_exports.requested_by', 'org_verification_requests.requested_by', 'languoid_requests.requested_by',
       'install_keys.revoked_by', 'install_keys.after_revoked_raised_by', 'roadmap_notes.decided_by', 'roadmap_items.updated_by', 'tutorial_suggestions.decided_by',
       'language_removals.removed_by', 'org_removals.removed_by', 'agent_lessons.removed_by',
       -- a language someone asked us to add, by the language's names; who decided is a profile id or a script
       'languoid_requests.name', 'languoid_requests.other_names', 'languoid_requests.decided_by',
       -- a public roadmap item's words and picture, which the team wrote for the website
       'roadmap_items.title', 'roadmap_items.body', 'roadmap_items.picture',
       -- the ops dashboard's own words about its lines, the agents' steps and their pictures, and settings by their names
       'line_resolves.title', 'line_resolves.text', 'user_issue_steps.detail', 'user_issue_logs.detail', 'user_issues.note', 'user_issues.title', 'agent_run_sessions.picture_path',
       'claude_sessions.job_name', 'cursors.name', 'issue_state_names.name', 'flow_limits.name', 'map_drafts.name', 'map_versions.name',
       -- our own address (contact@langquest.org), and an issue's labels
       'contact_mailboxes.mailbox', 'contact_emails.mailbox', 'issues.labels', 'issue_events.added_labels', 'issue_events.removed_labels',
       -- what Claude and the team wrote about the work: an issue's title, a pull request's (public on GitHub), a rule the agents learned, Claude's answers,
       -- a tutorial's title and what to change in it
       'issues.title', 'pull_requests.title', 'issue_events.from_title', 'issue_events.to_title', 'research_items.title', 'agent_lessons.text', 'agent_lessons.note', 'card_questions.answer', 'user_issue_notes.answer',
       'tutorial_videos.title', 'tutorial_videos.description', 'youtube_channels.title', 'tutorial_inputs.reply_done', 'tutorial_inputs.reply_done_by',
       'tutorial_suggestions.title', 'tutorial_suggestions.detail', 'tutorial_suggestions.fix_note', 'tutorial_suggestions.pictures', 'tutorial_suggestions.after_pictures', 'tutorial_suggestions.answers',
       -- how many Claude tokens an agent's session used: a count, not a key (migration 20261217063000_claude_sessions.sql)
       'claude_sessions.tokens');
  if bad is not null then raise exception 'a read-only login reads a secret or personal column: %', bad; end if;
end $$;

-- A function runs as its owner, so it could hand out what the login may not read. claude_reader runs these
-- reports of `diag`, which answer ids, counts and times; both run the masked ones, which take a row's id and never a
-- text to judge. A new one goes on this list only when it answers no name, no address and no person's words.
do $$
declare
  bad text;
begin
  select string_agg(format('%s %s', r.rolname, p.oid::regprocedure), ', ') into bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    cross join (values ('claude_reader'), ('agent_reader')) r(rolname)
   where p.prosecdef and n.nspname not in ('pg_catalog', 'information_schema', 'extensions', 'net')
     and has_schema_privilege(r.rolname, n.nspname, 'usage') and has_function_privilege(r.rolname, p.oid, 'execute')
     and p.prorettype <> 'trigger'::regtype and p.prorettype <> 'void'::regtype
     and not (n.nspname = 'masked' and p.proname in ('statements', 'activity', 'report_words', 'email_subject', 'email_words', 'roadmap_words', 'note_words', 'org_name_rows', 'org_role_rows',
       'language_rows', 'library_item_rows', 'library_document', 'v2_log_words', 'find', 'issue'))
     and not (n.nspname = 'diag' and r.rolname = 'claude_reader' and p.proname in ('error', 'inbox_health', 'install_summary', 'job_history', 'jobs', 'language_health', 'members',
       'migrations_applied', 'nearby_summary', 'org_summary', 'our_accounts', 'person', 'rpc_stats', 'summary', 'timeline', 'v2_import_status', 'v2_person', 'ops_counts_since', 'ops_cron', 'ops_database',
       'ops_growth', 'ops_integrations', 'ops_limits', 'ops_push', 'ops_quiet_accounts', 'ops_series', 'ops_sizes', 'ops_support', 'ops_tutorial_films', 'ops_tutorials',
       'ops_user_issue_diagrams', 'ops_user_issues', 'ops_version_floor', 'ops_youtube_runs'));
  if bad is not null then raise exception 'a read-only login runs a function not on the list: %', bad; end if;
  -- The filter itself answers for any text, so it would say whose name is on file.
  select string_agg(format('%s %s', r.rolname, p.oid::regprocedure), ', ') into bad
    from pg_proc p cross join (values ('claude_reader'), ('agent_reader'), ('authenticated'), ('anon')) r(rolname)
   where p.pronamespace = 'masked'::regnamespace and has_function_privilege(r.rolname, p.oid, 'execute')
     and p.proname in ('words_out', 'names_out', 'issue_words', 'people_words', 'name_parts', 'knows', 'numbers_out', 'issue_row', 'tutorial_words', 'report_names');
  if bad is not null then raise exception 'the filter answers for any text: %', bad; end if;
  if has_table_privilege('claude_reader', 'masked.known_words', 'select') or has_table_privilege('agent_reader', 'masked.word_lists', 'select') then
    raise exception 'a read-only login reads the filter''s lists'; end if;
end $$;

-- Neither login reads people's work: what a translator, reviewer or admin
-- typed or made in an organization (event payloads, the server's folded
-- copies of each language's work, passage lines, a join request's message, a
-- content report's details). Ids, counts, times and types stay readable, and
-- so do diagnostics
-- (docs/decisions/2026-12-16-claude-reads-no-work-of-people.md, LAN-427).
-- A new table that holds work revokes its column from both in its own migration.
do $$
declare
  bad text;
begin
  select string_agg(format('%s %I.%I.%I', r.rolname, c.table_schema, c.table_name, c.column_name), ', ') into bad
    from information_schema.columns c
    cross join (values ('claude_reader'), ('agent_reader')) r(rolname)
   where c.table_schema not in ('pg_catalog', 'information_schema', 'net')
     and has_schema_privilege(r.rolname, c.table_schema, 'usage')
     and has_column_privilege(r.rolname, format('%I.%I', c.table_schema, c.table_name), c.column_name, 'select')
     and (c.column_name ~* '^(payload|json|piece)$'
          or format('%s.%s.%s', c.table_schema, c.table_name, c.column_name) in (
            'public.snapshots.state', 'public.join_requests.message', 'public.content_reports.details'));
  if bad is not null then raise exception 'a read-only login reads people''s work: %', bad; end if;
  select string_agg(format('%s %s', r.rolname, c.oid::regclass), ', ') into bad
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('claude_reader'), ('agent_reader')) r(rolname)
   where n.nspname = 'masked' and c.relname in ('events', 'join_requests', 'content_reports')
     and has_table_privilege(r.rolname, c.oid, 'select');
  if bad is not null then raise exception 'a read-only login reads people''s work: %', bad; end if;
end $$;

-- Emails to contact@langquest.org: the privacy policy ("Emails to us") says Claude reads
-- their subject and text only with every word we do not know hidden. So
-- neither login reads a column of ops.contact_emails that holds what the sender typed or
-- attached, only masked.contact_emails (LAN-559). A column added to the table later is
-- held to the same: only the listed columns, which hold no words of the sender, are readable.
do $$
declare
  bad text;
begin
  select string_agg(format('%s %s', r.rolname, c.column_name), ', ') into bad
    from information_schema.columns c
    cross join (values ('claude_reader'), ('agent_reader')) r(rolname)
   where c.table_schema = 'ops' and c.table_name = 'contact_emails'
     and has_column_privilege(r.rolname, 'ops.contact_emails', c.column_name, 'select')
     and c.column_name not in ('id', 'mailbox', 'uid_validity', 'uid', 'received_at', 'sent_at', 'cut', 'at');
  if bad is not null then raise exception 'a read-only login reads an email to us unmasked: %', bad; end if;
end $$;

do $$
begin
  if masked.personal('write to ana@example.org or +255 712 345 678, from 10.1.2.3, or 555-123-4567')
     <> 'write to [email] or [number], from [ip], or [number]' then
    raise exception 'masked.personal leaves personal data: %', masked.personal('write to ana@example.org or +255 712 345 678, from 10.1.2.3, or 555-123-4567');
  end if;
  if masked.payload('{"text": "call +1 555 123 4567", "n": 1732480000000, "a": {"b": "x@y.io"}}'::jsonb)
     <> '{"text": "call [number]", "n": 1732480000000, "a": {"b": "[email]"}}'::jsonb then
    raise exception 'masked.payload: %', masked.payload('{"text": "call +1 555 123 4567", "n": 1732480000000, "a": {"b": "x@y.io"}}'::jsonb);
  end if;
end $$;

-- ---- claude_reader, logged in --------------------------------------------------------------------

alter role claude_reader login password 'claude-readers-smoke';
\c "dbname=postgres user=claude_reader password=claude-readers-smoke host=127.0.0.1"
\set ON_ERROR_STOP on

do $$
begin
  if current_setting('transaction_read_only') <> 'on' then raise exception 'not read-only'; end if;
  perform count(*) from public.events;
  perform count(*) from public.profiles;
  perform count(*) from diag.records;
  perform count(*) from ops.user_issues;
  perform id, scopes, created_at from public.api_tokens limit 1;
  perform id, type, actor_id, received_at from public.events limit 1;
  perform org_id, stream_id, kind, id, unit_id from public.snapshot_units limit 1;
  perform unit_id, server_seq, digest from public.passage_lines limit 1;
  perform id, received_at, cut from ops.contact_emails limit 1;
  perform subject, body, file_count, has_sender from masked.contact_emails limit 1;
  perform body, has_screenshot, has_voice from masked.feedback limit 1;
  perform words, has_contact from masked.roadmap_notes limit 1;
  perform text, thread, steps from masked.user_issue_notes limit 1;
  perform name from masked.org_names limit 1;
  perform name from masked.org_roles limit 1;
  perform name, code from masked.languages limit 1;
  perform name, kind from masked.library_items limit 1;
  perform body from masked.library_documents limit 1;
  perform message, level from masked.v2_log limit 1;
  perform * from masked.find('translators');
  perform masked.issue('LAN-1');
  perform count(*) from masked.slow_statements;
  perform diag.jobs('1 day');
  begin
    insert into public.profiles (id, display_name) values ('claude-readers-smoke', 'x');
    raise exception 'wrote in a read-only transaction';
  exception when read_only_sql_transaction then null;
  end;
end $$;

-- Turning read-only off is still no grant to write.
set default_transaction_read_only = off;
do $$
declare
  t text;
begin
  begin
    insert into public.profiles (id, display_name) values ('claude-readers-smoke', 'x');
    raise exception 'claude_reader wrote a profile';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.events where id = 'none';
    raise exception 'claude_reader may delete events';
  exception when insufficient_privilege then null;
  end;
  foreach t in array array[
    'select token_hash from public.api_tokens', 'select email from public.invites', 'select * from public.sign_in_codes',
    'select * from public.password_resets', 'select * from public.push_tokens', 'select secret from public.api_webhooks',
    'select shared_email from diag.feedback', 'select email from v2_import.people_links', 'select * from auth.users',
    'select email from ops.roadmap_notes',
    'select sender_email from ops.contact_emails', 'select recipients from ops.contact_emails', 'select email from ops.forward_addresses', 'select email from ops.forward_sends',
    -- an email's words only through masked.contact_emails, as the privacy policy says (LAN-559)
    'select subject from ops.contact_emails', 'select body from ops.contact_emails', 'select files from ops.contact_emails',
    'select * from storage.objects', 'select * from vault.secrets',
    -- people's work (docs/decisions/2026-12-16-claude-reads-no-work-of-people.md)
    'select payload from public.events', 'select * from public.events', 'select json from public.snapshot_units',
    'select json from public.passage_lines', 'select piece from public.snapshot_chunks', 'select state from public.snapshots',
    'select message from public.join_requests', 'select details from public.content_reports',
    'select payload from masked.events', 'select message from masked.join_requests', 'select details from masked.content_reports',
    -- people's names, pictures, voices and words (docs/decisions/2026-12-31-claude-gets-no-personal-data.md)
    'select display_name from public.profiles', 'select avatar_blob from public.profiles', 'select * from public.profiles',
    'select body from diag.feedback', 'select shared_name from diag.feedback', 'select screenshot from diag.feedback', 'select picture from diag.feedback', 'select voice from diag.feedback',
    'select words from ops.roadmap_notes', 'select label from public.invites', 'select name from public.api_tokens', 'select note from public.global_viewers',
    'select description from ops.issues', 'select body from ops.issue_comments', 'select author from ops.issue_comments', 'select bytes from ops.issue_files',
    'select text from ops.user_issue_notes', 'select context from ops.card_questions', 'select text from ops.tutorial_inputs', 'select message from v2_import.log', 'select admins from v2_import.orgs',
    'select name from public.org_names', 'select added_name from public.languages', 'select body from public.library_documents',
    'select * from diag.feedback(interval ''1 day'')', 'select diag.feedback_screenshot(gen_random_uuid())', 'select * from diag.find(''x'')', 'select * from diag.lookup_email(''a@example.org'')',
    'select * from diag.ops_orgs(1)', 'select * from diag.org_verification_requests()', 'select diag.ops_user_issue_notes()',
    'select masked.words_out(''x'')', 'select masked.names_out(''x'', ''{}'')', 'select * from masked.known_words', 'select public.ops_claude_issue(''LAN-1'')', 'select public.ops_claude_words(''{x}'')'
  ] loop
    begin
      execute t;
      raise exception 'claude_reader may run: %', t;
    exception when insufficient_privilege or undefined_table or undefined_function then null;
    end;
  end loop;
end $$;

-- ---- agent_reader, logged in ---------------------------------------------------------------------

\c "dbname=postgres user=supabase_admin"
\set ON_ERROR_STOP on
alter role claude_reader nologin password null;
alter role agent_reader login password 'claude-readers-smoke';
\c "dbname=postgres user=agent_reader password=claude-readers-smoke host=127.0.0.1"
\set ON_ERROR_STOP on

do $$
declare
  t text;
begin
  if current_setting('transaction_read_only') <> 'on' then raise exception 'not read-only'; end if;
  perform id, type, actor_id, received_at from public.events limit 1;
  perform org_id, stream_id, kind, id, unit_id from public.snapshot_units limit 1;
  perform count(*) from diag.records;
  perform count(*) from diag.job_runs;
  perform count(*) from public.languages;
  perform count(*) from ops.user_issues;
  perform id, updated_at from public.profiles limit 1;
  perform body, has_voice from masked.feedback limit 1;
  perform words, has_contact from masked.roadmap_notes limit 1;
  perform subject, body, has_sender from masked.contact_emails limit 1;
  perform masked.issue('LAN-1');
  -- What the agent teams' counts of the app's own agents need (scripts/app-agents): ids, types, times and numbers.
  perform profile_id, org_id, role_id, scope_level, language_id, role_hlc, removed, removed_hlc from public.org_memberships limit 1;
  perform org_id, language_id, added_hlc from public.languages limit 1;
  perform inputs from public.language_report_inputs limit 1;
  perform id, org_id, created_at, expires_at, max_uses, redeemed_at from public.invites limit 1;
  perform title, labels, created_at, completed_at, canceled_at from ops.issues limit 1;
  perform profile_id, created_at from masked.feedback limit 1;
  perform profile_id from ops.team_accounts limit 1;
  perform profile_id from ops.watch_ignored limit 1;
  perform profile_id from public.global_viewers limit 1;
  perform org_id from public.org_names limit 1;
  perform count(*) from pg_stat_activity;
  perform count(*) from masked.slow_statements;
  perform count(*) from masked.connections where blocked_by <> '{}';
  begin
    insert into public.profiles (id, display_name) values ('claude-readers-smoke', 'x');
    raise exception 'agent_reader wrote in a read-only transaction';
  exception when read_only_sql_transaction or insufficient_privilege then null;
  end;
  foreach t in array array[
    'select payload from public.events', 'select * from public.events', 'select * from public.profiles',
    'select display_name from public.profiles', 'select * from diag.feedback', 'select body from diag.feedback',
    'select shared_name from diag.feedback', 'select message from public.join_requests',
    'select details from public.content_reports', 'select token_hash from public.api_tokens',
    'select words from ops.roadmap_notes', 'select email from ops.roadmap_notes',
    'select body from ops.contact_emails', 'select subject from ops.contact_emails', 'select sender_email from ops.contact_emails',
    'select email from ops.forward_addresses', 'select email from ops.forward_sends',
    'select email from public.invites', 'select * from public.sign_in_codes', 'select * from public.push_tokens',
    'select email from v2_import.people_links', 'select * from auth.users', 'select * from vault.secrets',
    'select * from diag.find(''x'')',
    -- people's work (docs/decisions/2026-12-16-claude-reads-no-work-of-people.md)
    'select json from public.snapshot_units', 'select json from public.snapshot_units_staged',
    'select json from public.passage_lines', 'select piece from public.snapshot_chunks', 'select state from public.snapshots',
    'select payload from masked.events', 'select message from masked.join_requests', 'select details from masked.content_reports',
    'select label from public.invites', 'select name from public.api_tokens', 'select description from ops.issues', 'select body from ops.issue_comments', 'select text from ops.user_issue_notes',
    'select context from ops.card_questions', 'select text from ops.tutorial_inputs', 'select message from v2_import.log', 'select name from public.org_names', 'select added_name from public.languages',
    'select masked.words_out(''x'')', 'select * from masked.known_words'
  ] loop
    begin
      execute t;
      raise exception 'agent_reader may run: %', t;
    exception when insufficient_privilege or undefined_function or undefined_table then null;
    end;
  end loop;
end $$;

\c "dbname=postgres user=supabase_admin"
\set ON_ERROR_STOP on
alter role agent_reader nologin password null;
