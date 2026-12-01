-- Field diagnostics: what sharing nearby costs the battery (2026-11-30,
-- docs/decisions/2026-11-30-share-nearby-records-the-battery.md). A `nearby`
-- room record from a phone that can read its battery gains `batteryStart` and
-- `batteryEnd`, the whole percent at the run's start and end, and `plugged`
-- (`yes`, `no`), whether the phone was on power at either; on battery at
-- both, `batteryUsed`, the percent it fell, and `batterySec`, the seconds it
-- ran. diag.totals sums every number, so diag.install_summary's `openTotals`
-- and `roomTotals` and diag.nearby_summary's rooms say the percent used over
-- the seconds on battery, which is the cost an hour, and neither function
-- changes; the ops dashboard's diag.ops_nearby, below, sums them by name.
-- Numbers and a fixed word only: nothing names a phone or a person.

-- The twin of DIAG_SCHEMA, NEARBY_DIAG_SCHEMA and DIAG_CONTEXT in
-- packages/sync/src/diagnostics.ts and nearbyDiag.ts; scripts/diagSchema.test.ts
-- holds them equal. Change both together.
create or replace function diag.schema() returns jsonb language sql immutable as $$
select
-- diag-schema:begin
'{"kinds":{"sync":{"n":["ms","pushNetMs","pullNetMs","applyMs","pushed","rejected","pulled","pages","pending","offlineMs","rejNotMember","rejNotAllowed","rejNotListed","rejInvalid","rejClockAhead","rejOther","requeued","more"],"t":{"outcome":["ok","offline","unrenewed","refused","too_old","error"],"error":"token","code":"token","phase":["push","pull","snapshot","checkpoint","load","store"]}},"load":{"n":["ms","events","fromSnapshot","staleCheckpointSeq","readMs","foldMs"],"t":{"reason":["open","rejected","requeue","redaction","snapshot","membership","other"],"checkpoint":["none","ok","old_reducer"]}},"checkpoint":{"n":["ms","kb","seq","pruned"],"t":{"path":["fast","slow"]}},"open":{"n":["ms","syncs","pulled","snapshotMs","loadMs"],"t":{"cold":["yes","no"]}},"snapshot":{"n":["ms","chunks","resumedChunks","bytes","seq"],"t":{"outcome":["ok","none","stale"],"why":["cold","redaction","reducer"]}},"fill":{"n":["ms","msToMap","headKb","passages","rows"],"t":{"event":["start","done","fallback","restart"],"why":["cold","redaction","reducer"],"reason":["no_rpc","no_cut","no_lines","old_lines","error","cut_gone"]}},"transfer":{"n":["count","bytes","ms","maxMs","signMs","fetchMs","verifyMs","failOffline","failHttp4xx","failHttp5xx","failHash","failDisk","failOther","failAuth","failNotFound","failTooLarge","failBadDigest","failGone"],"t":{"dir":["up","down"],"src":["lang","guide","handover","stream","source","help","study"]}},"device":{"n":["freeDiskMb","totalDiskMb","blobCacheMb","blobsWanted","lostFiles","lostRecordings","journalPending","journalFailed","uploadsWaiting","oldestUnsentMin","wantedStuckMin","streams","localEvents","dbMb","diagQueued","diagDropped"],"t":{}},"error":{"n":[],"t":{"name":"token","where":"token","errorId":"token","fatal":["yes","no"],"code":"token"}},"expected":{"n":["count"],"t":{"where":"token","name":"token","code":"token"}},"audio":{"n":["takes","takeMs","tooShort","micRefused","startFail","stopFail","saveFail","encodeFail","wavKept","interrupted","plays","playFail","playNotHere","streamFail","waits","waitMs","maxWaitMs","streamWaits","streamWaitMs","maxWaitLinkMs","maxWaitCopyMs","maxWaitLoadMs","maxWaitBusyMs","maxWaitStreamed"],"t":{}},"auth":{"n":["ms","status","attempt","ageH","pending","eventsLeft","uploadsLeft","accountLeft","sinceOkMs"],"t":{"op":["sign_in","sign_up","code","v2","redeem","join","renew","ended","courier","outbox","route","delete","org_list","first_contact"],"outcome":["ok","offline","http","refused","rate_limited","server","expired","used","not_found","retired","needs_name","done","keep","gone","unreachable","retry","failed","home","no_org","org_unknown"],"code":"token","action":"token"}},"nearby":{"n":["ms","levelMs","heard","echoed","alone","maybe","taps","maxUnmatched","pipeFails","strangers","busy","noAnswer","sessions","done","fallbacks","events","sent","refused","overBudget","files","served","fileFails","keyRefused","farAhead","noRoom","cutBackups","older","clockOff","newerApp","openMin","scanMin","pauseMin","syncMin","viaDirect","greets","maxMeetMs","docsKept","docsRefused","docsMissing","docsCapped","libHeld","libTheirs","libGot","libServed","granted","exchanged","copyWhole","copyFilled","copyDocsKept","copyDocsMissing","copyDocsRefused","copyParts","copyNos","exchangeOlder","exchangeNoPieces","exchangeLeft","docsUnreadable","copyDocsUnreadable","copyDocsCut","waitMs","heldFeatureMs","heldSwitchMs","heldAllowMs","heldRadiosMs","heldOfferedMs","heldAudioMs","heldRestMs","heldReadyMs","startingMs","restPieces","restStart","restRadio","restUnwelcome","restStopped","filesCapped","batteryStart","batteryEnd","batteryUsed","batterySec"],"t":{"event":["room","session","find","blocked","deliver","wait"],"mode":["screen","open","join"],"stop":["asked","idle","wait","run","level","no-key","rest"],"role":["i","r"],"end":["done","silent","no-answer","said","heard","dropped","stalled","failed"],"bye":["done","nothing","busy","protocol","identity","not-member","stopped"],"refusal":["window","revoked","org","expired","pass-expired","other"],"link":["wifi-direct","hotspot","awdl","bluetooth"],"code":["NOT_AVAILABLE","NO_PERMISSION","BLUETOOTH_OFF","WIFI_OFF","BAD_ARGUMENT","ADVERTISE_UNSUPPORTED","ADVERTISE_FAILED","SCAN_FAILED","FIND_NOT_RUNNING","PEER_GONE","PIPE_FAILED","PIPE_TIMEOUT","P2P_UNSUPPORTED","GROUP_BUSY","GROUP_FAILED","HOTSPOT_NO_CHANNEL","HOTSPOT_INCOMPATIBLE","HOTSPOT_TETHERING_DISALLOWED","HOTSPOT_FAILED","JOIN_FAILED","JOIN_TIMEOUT","HOST_TAKEN_DOWN","LINK_UNKNOWN","LINK_CLOSED","LINK_DROPPED","TAG_FAILED","FRAME_TOO_LARGE","MESSAGE_TOO_LARGE","NOT_SECURED","ALREADY_SECURED","OPENING_AFTER_SECURE","TRANSFER_BUSY","FILE_TOO_BIG","FILE_NO_SPACE","FILE_REFUSED","FILE_CANCELLED","FILE_UNREADABLE","FILE_WRITE_FAILED","FILE_SIZE_MISMATCH","STAGING_REFUSED","STOPPED","INTERNAL"],"error":"token","why":["not-in-build","android-too-old","no-bluetooth-le","no-wifi-direct","no-key","no-certificate","read-only","bluetooth-off","wifi-off","location-off","permission-approximate","permission-blocked"],"adv":["yes","no"],"direct":["yes","no"],"hotspot":["yes","no"],"copyNo":["versions","not-filled","not-allowed","not-here","malformed","moved"],"plugged":["yes","no"]}}},"context":["installId","os","osVersion","model","appVersion","runtimeVersion","updateId","channel","embedded","reducerVersion","protocolVersion"]}'
-- diag-schema:end
::jsonb
$$;

-- Unchanged; restated so the newest migration holding the schema holds its
-- token pattern too (scripts/diagSchema.test.ts reads both from one file).
create or replace function diag.is_token(p text) returns boolean language sql immutable as $$
  select p is not null and p ~ '^[A-Za-z0-9 _.:()/#-]{1,80}$'
$$;

-- The ops dashboard's Nearby sync part (as in 20261124110000_ops_nearby.sql):
-- Share nearby's rooms and the runs while LangQuest was open each gain
-- `batteryUsed` and `batterySec`, summed over the rooms on battery at both
-- ends, and how many rooms were on battery (`onBattery`) or on power at either
-- end (`plugged`), so the page says the percent an hour sharing costs.
create or replace function diag.ops_nearby() returns jsonb
language sql stable security definer set search_path = '' as $$
  with near as (
    select r.install_id, r.org_id, r.received_at, r.n, r.t, coalesce(r.t->>'mode', 'screen') as mode
    from diag.records r where r.kind = 'nearby' and r.received_at > now() - interval '7 days'
  ),
  rooms as (select * from near where t->>'event' = 'room'),
  sessions as (select * from near where t->>'event' = 'session'),
  delivers as (select * from near where t->>'event' = 'deliver'),
  feat as (
    select f.org_id, bool_or(f.feature = 'nearby') as nearby, bool_or(f.feature = 'nearby_join') as joins, bool_or(f.feature = 'nearby_open') as quiet
    from public.org_features f where f.revoked_at is null group by 1
  ),
  orgs as (
    select org_id from feat union select org_id from near where org_id is not null
  )
  select jsonb_build_object(
    'installs', (select count(distinct install_id) from near),
    -- Rooms by the way each ran: on Share nearby (`screen`) or while LangQuest was open (`open`).
    'screen', (select jsonb_build_object(
        'rooms', count(*), 'installs', count(distinct install_id),
        'heardAny', count(*) filter (where coalesce((n->>'heard')::numeric, 0) + coalesce((n->>'alone')::numeric, 0) > 0),
        'met', count(*) filter (where coalesce((n->>'sessions')::numeric, 0) > 0),
        'sessions', coalesce(sum((n->>'sessions')::numeric), 0), 'done', coalesce(sum((n->>'done')::numeric), 0),
        'greets', coalesce(sum((n->>'greets')::numeric), 0),
        'batteryUsed', coalesce(sum((n->>'batteryUsed')::numeric), 0), 'batterySec', coalesce(sum((n->>'batterySec')::numeric), 0),
        'onBattery', count(*) filter (where t->>'plugged' = 'no'), 'plugged', count(*) filter (where t->>'plugged' = 'yes'))
      from rooms where mode = 'screen'),
    'open', (select jsonb_build_object(
        'runs', count(*), 'installs', count(distinct install_id),
        'met', count(*) filter (where coalesce((n->>'sessions')::numeric, 0) > 0),
        'sessions', coalesce(sum((n->>'sessions')::numeric), 0), 'done', coalesce(sum((n->>'done')::numeric), 0),
        'openMin', coalesce(sum((n->>'openMin')::numeric), 0), 'pauseMin', coalesce(sum((n->>'pauseMin')::numeric), 0),
        'scanMin', coalesce(sum((n->>'scanMin')::numeric), 0), 'syncMin', coalesce(sum((n->>'syncMin')::numeric), 0),
        'events', coalesce(sum((n->>'events')::numeric), 0), 'files', coalesce(sum((n->>'files')::numeric), 0),
        'viaDirect', coalesce(sum((n->>'viaDirect')::numeric), 0),
        'batteryUsed', coalesce(sum((n->>'batteryUsed')::numeric), 0), 'batterySec', coalesce(sum((n->>'batterySec')::numeric), 0),
        'onBattery', count(*) filter (where t->>'plugged' = 'no'), 'plugged', count(*) filter (where t->>'plugged' = 'yes'))
      from rooms where mode = 'open'),
    -- Sessions that did not finish, by how they ended (`end` or `end:bye`): one that finished while
    -- open has no record of its own, so a room's `done` counts it.
    'unfinished', (select coalesce(jsonb_object_agg(k, c), '{}'::jsonb) from (
        select coalesce(t->>'end', '?') || coalesce(':' || (t->>'bye'), '') as k, count(*) as c
        from sessions where coalesce(t->>'end', '') <> 'done' and coalesce(t->>'bye', '') <> 'done' group by 1) x),
    'refusals', (select coalesce(jsonb_object_agg(k, c), '{}'::jsonb) from (
        select t->>'refusal' as k, count(*) as c from sessions where t ? 'refusal' group by 1) x),
    'links', (select coalesce(jsonb_object_agg(k, c), '{}'::jsonb) from (
        select t->>'link' as k, count(*) as c from sessions where t ? 'link' group by 1) x),
    -- Teammates' work a phone carried to the server (docs/nearby-sync-plan.md section 6).
    'deliver', (select jsonb_build_object(
        'times', count(*), 'installs', count(distinct install_id),
        'sent', coalesce(sum((n->>'sent')::numeric), 0), 'taken', coalesce(sum((n->>'events')::numeric), 0),
        'refused', coalesce(sum((n->>'refused')::numeric), 0), 'farAhead', coalesce(sum((n->>'farAhead')::numeric), 0),
        'keyRefused', coalesce(sum((n->>'keyRefused')::numeric), 0))
      from delivers),
    -- The last day, for the lines: Find failing on phones, and carried work refused as stamped too far ahead.
    'day', jsonb_build_object(
      'findFaultInstalls', (select count(distinct install_id) from near
        where t->>'event' = 'find' and t->>'code' = any (diag.ops_nearby_fault_codes()) and received_at > now() - interval '1 day'),
      'findCodes', (select coalesce(jsonb_object_agg(k, c), '{}'::jsonb) from (
        select t->>'code' as k, count(distinct install_id) as c from near
        where t->>'event' = 'find' and t ? 'code' and received_at > now() - interval '1 day' group by 1) x),
      'farAhead', (select coalesce(sum((n->>'farAhead')::numeric), 0) from delivers where received_at > now() - interval '1 day'),
      'farAheadInstalls', (select count(distinct install_id) from delivers
        where coalesce((n->>'farAhead')::numeric, 0) > 0 and received_at > now() - interval '1 day')),
    -- Phones whose key was revoked that tried to share with an organization's phones, by organization.
    'revoked', (select coalesce(jsonb_agg(jsonb_build_object(
        'orgId', x.org_id, 'name', diag._org_name(x.org_id), 'refusals', x.c, 'installs', x.i, 'lastAt', x.last_at) order by x.last_at desc), '[]'::jsonb)
      from (select org_id, count(*) as c, count(distinct install_id) as i, max(received_at) as last_at
            from sessions where t->>'refusal' = 'revoked' and org_id is not null group by 1) x),
    -- Each organization with a feature on, or with records this week, and what its phones did.
    'orgs', (select coalesce(jsonb_agg(jsonb_build_object(
        'orgId', o.org_id, 'name', diag._org_name(o.org_id),
        'nearby', coalesce(f.nearby, false), 'join', coalesce(f.joins, false), 'open', coalesce(f.quiet, false),
        'installs', (select count(distinct install_id) from near x where x.org_id = o.org_id),
        'rooms', (select count(*) from rooms x where x.org_id = o.org_id and x.mode = 'screen'),
        'runs', (select count(*) from rooms x where x.org_id = o.org_id and x.mode = 'open'),
        'met', (select count(*) from rooms x where x.org_id = o.org_id and coalesce((x.n->>'sessions')::numeric, 0) > 0),
        'revoked', (select count(*) from sessions x where x.org_id = o.org_id and x.t->>'refusal' = 'revoked'),
        'lastAt', (select max(received_at) from near x where x.org_id = o.org_id)
      ) order by o.org_id), '[]'::jsonb)
      from orgs o left join feat f using (org_id))
  )
$$;

revoke all on function diag.ops_nearby() from public;
grant execute on function diag.ops_nearby() to diag_reader;
grant execute on function diag.ops_nearby() to claude_reader;
