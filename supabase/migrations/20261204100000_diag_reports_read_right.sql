-- Field diagnostics: the reports read the records right (2026-12-04, an audit of
-- what phones record and what `npm run diag` makes of it, docs/diagnostics.md
-- "Reading it", docs/decisions/2026-12-04-diag-reports-judge-what-people-wait-on.md).
--
-- The allowlist gains, all numbers or fixed words, nothing about a person:
-- - `sync`: `repeats`, records of the same outcome, phase and code the hourly
--   throttle skipped since the last one written; phases `fill` (filling in a
--   big language's passages, decisions.md 147) and `deliver` (teammates' work
--   carried nearby).
-- - `open`: `sessions`, the app sessions an open spanned before it was up to date.
-- - `snapshot`: outcomes `cut_short` (the download stopped part-way; what is
--   saved resumes) and `moved` (the server's snapshot moved on and the pieces
--   saved were thrown away); `savedChunks`, `writeMs` (writing it after the
--   download) and `repeats` (cut_short records skipped in the hour).
-- - `transfer`: `failUnrenewed`, the sign-in could not be renewed, so the
--   request never went out (it was `failOffline`).
-- - `auth`: `eventsRefused`, events the server refused during a hand-over.
-- - `nearby`: `stop` `failed` (a room whose start threw), `why` `limited` (no
--   certificate: the Worker answered 429), `refusal` `used-up`, `said-no`,
--   `no-tap` (a join stopped before the grant), and the tag `upCode`, the
--   module's code of the last faster link that would not come up.
--
-- The reports change:
--
-- diag.install_summary (behind diag.summary, diag.org_summary and diag.person):
-- - `sync` and `orgSync` take their timings from syncs that reached the server
--   (`ok`). An offline or failed sync's wait is not in its network ms, so it read
--   as the phone's own work, and a window of hourly offline records made every
--   phone "phone-bound". `phoneBound` and `linkBound` count syncs by the watch's
--   own rule (ops.user_issue_hits: the phone's work over 10 s and half again the
--   network's, or the network over 60 s and half again the phone's), not window
--   sums that double with --days; `maxApplyMs` and `maxNetMs` the worst; `more`
--   the syncs that left more to pull; `okCount` how many reached the server.
-- - `load` is there whenever a fold is, so folds again (`reasons`) and dropped
--   checkpoints are counted in a window with no open; the timings stay the
--   opens'; `fromScratch` the opens with no checkpoint.
-- - `checkpoints.slowPath`, checkpoints written the slow way.
-- - each of `opens` says whether it was a language's first download
--   (`first`, diag.first_download) and how much of it the phone waited with no
--   connection (`waitMs`, diag.open_wait_ms), as the ops dashboard reads it.
-- - `snapshots` the newest 20, not every one in the window.
-- - `errors` count crashes apart (`fatal`) and say when each began and on which
--   update (`firstAt`, `firstUpdate`), so a regression shows by its update.
-- - `audio` keeps the parts of its one longest wait together (`longestWait`):
--   summed records took the largest of each part from different plays.
--
-- `nearby.upCodes` counts why Wi-Fi Direct or the hotspot did not come up before
-- a session fell back to Bluetooth (the new `upCode` tag, by its module code).
--
-- diag.org_summary: `quiet`, members whose phones delivered before but nothing in
-- the window (with the last delivery), beside `silent`, members never heard from.
--
-- diag.our_accounts(): the profile ids in ops.watch_ignored (the store review
-- account, Claude's test account), so a report says which phones are ours
-- ("Who hit it", docs/diagnostics.md). Ids only, never the note.
--
-- diag.rpc_stats: the RPCs a big language's first download waits on
-- (get_snapshot_head, get_snapshot_rows, get_snapshot_passages), the relay, and
-- the projection pass's own (stage_snapshot_units, put_passage_lines and its
-- delta, passage_line_digests, snapshot_heads_page), which the report already
-- counted as background and never saw.

-- The twin of DIAG_SCHEMA, NEARBY_DIAG_SCHEMA and DIAG_CONTEXT in
-- packages/sync/src/diagnostics.ts and nearbyDiag.ts; scripts/diagSchema.test.ts
-- holds them equal. Change both together.
create or replace function diag.schema() returns jsonb language sql immutable as $$
select
-- diag-schema:begin
'{"kinds":{"sync":{"n":["ms","pushNetMs","pullNetMs","applyMs","pushed","rejected","pulled","pages","pending","offlineMs","rejNotMember","rejNotAllowed","rejNotListed","rejInvalid","rejClockAhead","rejOther","requeued","more","repeats"],"t":{"outcome":["ok","offline","unrenewed","refused","too_old","error"],"error":"token","code":"token","phase":["push","pull","snapshot","checkpoint","load","store","fill","deliver"]}},"load":{"n":["ms","events","fromSnapshot","staleCheckpointSeq","readMs","foldMs"],"t":{"reason":["open","rejected","requeue","redaction","snapshot","membership","other"],"checkpoint":["none","ok","old_reducer"]}},"checkpoint":{"n":["ms","kb","seq","pruned"],"t":{"path":["fast","slow"]}},"open":{"n":["ms","syncs","pulled","snapshotMs","loadMs","sessions"],"t":{"cold":["yes","no"]}},"snapshot":{"n":["ms","chunks","resumedChunks","bytes","seq","savedChunks","writeMs","repeats"],"t":{"outcome":["ok","none","stale","cut_short","moved"],"why":["cold","redaction","reducer"]}},"fill":{"n":["ms","msToMap","headKb","passages","rows"],"t":{"event":["start","done","fallback","restart"],"why":["cold","redaction","reducer"],"reason":["no_rpc","no_cut","no_lines","old_lines","error","cut_gone"]}},"transfer":{"n":["count","bytes","ms","maxMs","signMs","fetchMs","verifyMs","failOffline","failHttp4xx","failHttp5xx","failHash","failDisk","failOther","failAuth","failNotFound","failTooLarge","failBadDigest","failGone","failUnrenewed"],"t":{"dir":["up","down"],"src":["lang","guide","handover","stream","source","help","study"]}},"device":{"n":["freeDiskMb","totalDiskMb","blobCacheMb","blobsWanted","lostFiles","lostRecordings","journalPending","journalFailed","uploadsWaiting","oldestUnsentMin","wantedStuckMin","streams","localEvents","dbMb","diagQueued","diagDropped"],"t":{}},"error":{"n":[],"t":{"name":"token","where":"token","errorId":"token","fatal":["yes","no"],"code":"token"}},"expected":{"n":["count"],"t":{"where":"token","name":"token","code":"token"}},"audio":{"n":["takes","takeMs","tooShort","micRefused","startFail","stopFail","saveFail","encodeFail","wavKept","interrupted","plays","playFail","playNotHere","streamFail","waits","waitMs","maxWaitMs","streamWaits","streamWaitMs","maxWaitLinkMs","maxWaitCopyMs","maxWaitLoadMs","maxWaitBusyMs","maxWaitStreamed"],"t":{}},"auth":{"n":["ms","status","attempt","ageH","pending","eventsLeft","uploadsLeft","accountLeft","sinceOkMs","eventsRefused"],"t":{"op":["sign_in","sign_up","code","v2","redeem","join","renew","ended","courier","outbox","route","delete","org_list","first_contact"],"outcome":["ok","offline","http","refused","rate_limited","server","expired","used","not_found","retired","needs_name","done","keep","gone","unreachable","retry","failed","home","no_org","org_unknown"],"code":"token","action":"token"}},"nearby":{"n":["ms","levelMs","heard","echoed","alone","maybe","taps","maxUnmatched","pipeFails","strangers","busy","noAnswer","sessions","done","fallbacks","events","sent","refused","overBudget","files","served","fileFails","keyRefused","farAhead","noRoom","cutBackups","older","clockOff","newerApp","openMin","scanMin","pauseMin","syncMin","viaDirect","greets","maxMeetMs","docsKept","docsRefused","docsMissing","docsCapped","libHeld","libTheirs","libGot","libServed","granted","exchanged","copyWhole","copyFilled","copyDocsKept","copyDocsMissing","copyDocsRefused","copyParts","copyNos","exchangeOlder","exchangeNoPieces","exchangeLeft","docsUnreadable","copyDocsUnreadable","copyDocsCut","waitMs","heldFeatureMs","heldSwitchMs","heldAllowMs","heldRadiosMs","heldOfferedMs","heldAudioMs","heldRestMs","heldReadyMs","startingMs","restPieces","restStart","restRadio","restUnwelcome","restStopped","filesCapped","batteryStart","batteryEnd","batteryUsed","batterySec"],"t":{"event":["room","session","find","blocked","deliver","wait"],"mode":["screen","open","join"],"stop":["asked","idle","wait","run","level","no-key","rest","failed"],"role":["i","r"],"end":["done","silent","no-answer","said","heard","dropped","stalled","failed"],"bye":["done","nothing","busy","protocol","identity","not-member","stopped"],"refusal":["window","revoked","org","expired","pass-expired","other","used-up","said-no","no-tap"],"link":["wifi-direct","hotspot","awdl","bluetooth"],"code":["NOT_AVAILABLE","NO_PERMISSION","BLUETOOTH_OFF","WIFI_OFF","BAD_ARGUMENT","ADVERTISE_UNSUPPORTED","ADVERTISE_FAILED","SCAN_FAILED","FIND_NOT_RUNNING","PEER_GONE","PIPE_FAILED","PIPE_TIMEOUT","P2P_UNSUPPORTED","GROUP_BUSY","GROUP_FAILED","HOTSPOT_NO_CHANNEL","HOTSPOT_INCOMPATIBLE","HOTSPOT_TETHERING_DISALLOWED","HOTSPOT_FAILED","JOIN_FAILED","JOIN_TIMEOUT","HOST_TAKEN_DOWN","LINK_UNKNOWN","LINK_CLOSED","LINK_DROPPED","TAG_FAILED","FRAME_TOO_LARGE","MESSAGE_TOO_LARGE","NOT_SECURED","ALREADY_SECURED","OPENING_AFTER_SECURE","TRANSFER_BUSY","FILE_TOO_BIG","FILE_NO_SPACE","FILE_REFUSED","FILE_CANCELLED","FILE_UNREADABLE","FILE_WRITE_FAILED","FILE_SIZE_MISMATCH","STAGING_REFUSED","STOPPED","INTERNAL"],"upCode":["NOT_AVAILABLE","NO_PERMISSION","BLUETOOTH_OFF","WIFI_OFF","BAD_ARGUMENT","ADVERTISE_UNSUPPORTED","ADVERTISE_FAILED","SCAN_FAILED","FIND_NOT_RUNNING","PEER_GONE","PIPE_FAILED","PIPE_TIMEOUT","P2P_UNSUPPORTED","GROUP_BUSY","GROUP_FAILED","HOTSPOT_NO_CHANNEL","HOTSPOT_INCOMPATIBLE","HOTSPOT_TETHERING_DISALLOWED","HOTSPOT_FAILED","JOIN_FAILED","JOIN_TIMEOUT","HOST_TAKEN_DOWN","LINK_UNKNOWN","LINK_CLOSED","LINK_DROPPED","TAG_FAILED","FRAME_TOO_LARGE","MESSAGE_TOO_LARGE","NOT_SECURED","ALREADY_SECURED","OPENING_AFTER_SECURE","TRANSFER_BUSY","FILE_TOO_BIG","FILE_NO_SPACE","FILE_REFUSED","FILE_CANCELLED","FILE_UNREADABLE","FILE_WRITE_FAILED","FILE_SIZE_MISMATCH","STAGING_REFUSED","STOPPED","INTERNAL"],"error":"token","why":["not-in-build","android-too-old","no-bluetooth-le","no-wifi-direct","no-key","no-certificate","read-only","bluetooth-off","wifi-off","location-off","permission-approximate","permission-blocked","limited"],"adv":["yes","no"],"direct":["yes","no"],"hotspot":["yes","no"],"copyNo":["versions","not-filled","not-allowed","not-here","malformed","moved"],"plugged":["yes","no"]}}},"context":["installId","os","osVersion","model","appVersion","runtimeVersion","updateId","channel","embedded","reducerVersion","protocolVersion"]}'
-- diag-schema:end
::jsonb
$$;

-- Unchanged; restated so the newest migration holding the schema holds its
-- token pattern too (scripts/diagSchema.test.ts reads both from one file).
create or replace function diag.is_token(p text) returns boolean language sql immutable as $$
  select p is not null and p ~ '^[A-Za-z0-9 _.:()/#-]{1,80}$'
$$;

create or replace function diag.install_summary(p_install text, p_org text, p_stream text, p_since interval)
returns jsonb
language sql stable security definer set search_path = diag, pg_catalog as $$
  with r as (
    select * from diag.records
    where install_id = p_install and at > now() - p_since
      and (
        (org_id = p_org and (stream_id = p_stream or stream_id = '_org' or kind in ('open', 'checkpoint', 'audio', 'nearby')))
        or kind in ('error', 'device', 'auth', 'expected')
        or (kind = 'audio' and org_id is null)
      )
  ),
  lang as (select * from r where org_id = p_org and stream_id is not distinct from p_stream and p_stream is not null),
  near as (select * from r where kind = 'nearby' and org_id = p_org and (p_stream is null or stream_id = p_stream)),
  orgs as (select * from r where org_id = p_org and stream_id = '_org')
  select jsonb_build_object(
    'sync', (
      select jsonb_build_object(
        'count', count(*),
        'okCount', count(*) filter (where t->>'outcome' = 'ok'),
        'p50Ms', percentile_cont(0.5) within group (order by (n->>'ms')::numeric) filter (where t->>'outcome' = 'ok'),
        'p95Ms', percentile_cont(0.95) within group (order by (n->>'ms')::numeric) filter (where t->>'outcome' = 'ok'),
        'pushNetMs', sum((n->>'pushNetMs')::numeric) filter (where t->>'outcome' = 'ok'),
        'pullNetMs', sum((n->>'pullNetMs')::numeric) filter (where t->>'outcome' = 'ok'),
        'applyMs', sum((n->>'applyMs')::numeric) filter (where t->>'outcome' = 'ok'), 'pages', sum((n->>'pages')::numeric),
        'phoneBound', count(*) filter (where t->>'outcome' = 'ok' and coalesce((n->>'applyMs')::numeric, 0) > 10000
          and coalesce((n->>'applyMs')::numeric, 0) > 1.5 * (coalesce((n->>'pushNetMs')::numeric, 0) + coalesce((n->>'pullNetMs')::numeric, 0))),
        'linkBound', count(*) filter (where t->>'outcome' = 'ok'
          and coalesce((n->>'pushNetMs')::numeric, 0) + coalesce((n->>'pullNetMs')::numeric, 0) > 60000
          and coalesce((n->>'pushNetMs')::numeric, 0) + coalesce((n->>'pullNetMs')::numeric, 0) > 1.5 * coalesce((n->>'applyMs')::numeric, 0)),
        'maxApplyMs', max((n->>'applyMs')::numeric) filter (where t->>'outcome' = 'ok'),
        'maxNetMs', max(coalesce((n->>'pushNetMs')::numeric, 0) + coalesce((n->>'pullNetMs')::numeric, 0)) filter (where t->>'outcome' = 'ok'),
        'more', count(*) filter (where coalesce((n->>'more')::numeric, 0) > 0),
        'repeats', sum((n->>'repeats')::numeric),
        'pushed', sum((n->>'pushed')::numeric), 'pulled', sum((n->>'pulled')::numeric),
        'rejected', sum((n->>'rejected')::numeric), 'maxPending', max((n->>'pending')::numeric),
        'maxOfflineMs', max((n->>'offlineMs')::numeric), 'lastAt', max(at),
        'rejectedBy', diag.totals(array_agg(jsonb_build_object(
          'notMember', n->'rejNotMember', 'notAllowed', n->'rejNotAllowed', 'notListed', n->'rejNotListed',
          'invalid', n->'rejInvalid', 'clockAhead', n->'rejClockAhead', 'other', n->'rejOther', 'requeued', n->'requeued'))),
        'outcomes', (select jsonb_object_agg(o, c) from (select t->>'outcome' as o, count(*) as c from lang where kind = 'sync' group by 1) x),
        'errorCodes', (select jsonb_object_agg(k, c) from (
          select coalesce(t->>'phase', '?') || ':' || coalesce(t->>'code', t->>'error', '?') as k, count(*) as c
          from lang where kind = 'sync' and t->>'outcome' = 'error' group by 1) x)
      ) from lang where kind = 'sync' having count(*) > 0
    ),
    'orgSync', (
      select jsonb_build_object(
        'count', count(*),
        'p95Ms', percentile_cont(0.95) within group (order by (n->>'ms')::numeric) filter (where t->>'outcome' = 'ok'),
        'applyMs', sum((n->>'applyMs')::numeric) filter (where t->>'outcome' = 'ok'), 'pulled', sum((n->>'pulled')::numeric),
        'rejected', sum((n->>'rejected')::numeric), 'lastAt', max(at),
        'outcomes', (select jsonb_object_agg(o, c) from (select t->>'outcome' as o, count(*) as c from orgs where kind = 'sync' group by 1) x),
        'errorCodes', (select jsonb_object_agg(k, c) from (
          select coalesce(t->>'phase', '?') || ':' || coalesce(t->>'code', t->>'error', '?') as k, count(*) as c
          from orgs where kind = 'sync' and t->>'outcome' = 'error' group by 1) x)
      ) from orgs where kind = 'sync' having count(*) > 0
    ),
    -- Downloads and uploads of the language's own lists, by direction (records
    -- from before `src` count as the language's).
    'transfer', (
      select jsonb_object_agg(dir, j) from (
        select t->>'dir' as dir, diag.totals(array_agg(n)) as j
        from lang where kind = 'transfer' and coalesce(t->>'src', 'lang') = 'lang' group by 1
      ) x
    ),
    -- Every other transfer path (guides, hand-over, streamed play, source
    -- audio, help, study files), by source and direction, any stream.
    'otherTransfer', (
      select jsonb_object_agg(k, j) from (
        select (t->>'src') || ':' || (t->>'dir') as k, diag.totals(array_agg(n)) as j
        from r where kind = 'transfer' and coalesce(t->>'src', 'lang') <> 'lang' group by 1
      ) x
    ),
    'load', (
      select jsonb_build_object(
        'count', count(*) filter (where coalesce(t->>'reason', 'open') = 'open'),
        'p50Ms', percentile_cont(0.5) within group (order by (n->>'ms')::numeric) filter (where coalesce(t->>'reason', 'open') = 'open'),
        'p95Ms', percentile_cont(0.95) within group (order by (n->>'ms')::numeric) filter (where coalesce(t->>'reason', 'open') = 'open'),
        'maxEvents', max((n->>'events')::numeric) filter (where coalesce(t->>'reason', 'open') = 'open'),
        'readMs', sum((n->>'readMs')::numeric) filter (where coalesce(t->>'reason', 'open') = 'open'),
        'foldMs', sum((n->>'foldMs')::numeric) filter (where coalesce(t->>'reason', 'open') = 'open'),
        'fromScratch', count(*) filter (where coalesce(t->>'reason', 'open') = 'open' and t->>'checkpoint' = 'none'),
        'staleCheckpoints', count(*) filter (where n ? 'staleCheckpointSeq' or t->>'checkpoint' = 'old_reducer'),
        'reasons', (select jsonb_object_agg(k, c) from (select coalesce(t->>'reason', 'open') as k, count(*) as c from lang where kind = 'load' group by 1) x)
      ) from lang where kind = 'load' having count(*) > 0
    ),
    'checkpoints', (
      select jsonb_build_object(
        'count', count(*),
        'p95Ms', percentile_cont(0.95) within group (order by (n->>'ms')::numeric),
        'maxKb', max((n->>'kb')::numeric), 'pruned', sum((n->>'pruned')::numeric),
        'slowPath', count(*) filter (where t->>'path' = 'slow')
      ) from lang where kind = 'checkpoint' having count(*) > 0
    ),
    'opens', (
      select jsonb_agg(jsonb_build_object('at', at, 'streamId', stream_id,
               'first', diag.first_download(org_id, stream_id, t),
               'waitMs', case when n ? 'ms' then diag.open_wait_ms(install_id, org_id, stream_id, at, (n->>'ms')::numeric) end) || t || n
             order by at desc)
      from (select * from r where kind = 'open' order by at desc limit 10) o
    ),
    'snapshots', (
      select jsonb_agg(jsonb_build_object('at', at, 'outcome', t->>'outcome', 'why', t->>'why', 'streamId', stream_id) || n order by at desc)
      from (select * from r where kind = 'snapshot' and org_id = p_org and (stream_id is not distinct from p_stream or stream_id = '_org')
            order by at desc limit 20) s
    ),
    -- A big language's first download by fill (decisions.md 147): start, done, fallback and restart, newest first.
    'fills', (
      select jsonb_agg(jsonb_build_object('at', at, 'event', t->>'event', 'why', t->>'why', 'reason', t->>'reason', 'streamId', stream_id) || n order by at desc)
      from (select * from lang where kind = 'fill' order by at desc limit 20) f
    ),
    -- Share nearby (docs/nearby-sync-plan.md sections 11 and 15): the last rooms
    -- as they stopped, newest first, with the way each ran; totals over the
    -- rooms on Share nearby and, apart, over those while LangQuest was open,
    -- with how many of those met anyone; totals over every session record (a
    -- finished session while open is summed in its room's instead); how
    -- sessions ended (`end` or `end:bye`), why this phone turned phones away
    -- (`mode:refusal`), the links that moved the work, the native codes by
    -- record (`room:PIPE_TIMEOUT`, `find:BLUETOOTH_OFF`), why the screen could
    -- not run, and what delivering teammates' work to the server did. Counts
    -- and codes only, never who was met.
    'nearby', (
      select jsonb_build_object(
        'rooms', (
          select jsonb_agg(jsonb_build_object('at', at, 'stop', t->>'stop', 'mode', t->>'mode', 'code', t->>'code', 'adv', t->>'adv', 'direct', t->>'direct', 'hotspot', t->>'hotspot') || n order by at desc)
          from (select * from near where t->>'event' = 'room' order by at desc limit 10) x
        ),
        'roomTotals', (select diag.totals(array_agg(n)) from near where t->>'event' = 'room' and coalesce(t->>'mode', 'screen') = 'screen' having count(*) > 0),
        'openTotals', (
          select diag.totals(array_agg(n)) || jsonb_build_object('count', count(*), 'met', count(*) filter (where coalesce((n->>'sessions')::numeric, 0) > 0))
          from near where t->>'event' = 'room' and t->>'mode' = 'open' having count(*) > 0
        ),
        -- Waits while LangQuest was open (2026-11-25): how many, the longest, and
        -- what held them and why rests began, summed.
        'openWaits', (
          select diag.totals(array_agg(n)) || jsonb_build_object('count', count(*), 'maxWaitMs', max((n->>'waitMs')::numeric), 'why', (
            select jsonb_object_agg(k, c) from (select t->>'why' as k, count(*) as c from near where t->>'event' = 'wait' and t ? 'why' group by 1) w))
          from near where t->>'event' = 'wait' having count(*) > 0
        ),
        'sessionTotals', (select diag.totals(array_agg(n)) || jsonb_build_object('count', count(*)) from near where t->>'event' = 'session' having count(*) > 0),
        'ends', (select jsonb_object_agg(k, c) from (
          select coalesce(t->>'end', '?') || coalesce(':' || (t->>'bye'), '') as k, count(*) as c from near where t->>'event' = 'session' group by 1) x),
        'refusals', (select jsonb_object_agg(k, c) from (
          select coalesce(t->>'mode', 'screen') || ':' || (t->>'refusal') as k, count(*) as c from near where t->>'event' = 'session' and t ? 'refusal' group by 1) x),
        'links', (select jsonb_object_agg(k, c) from (
          select t->>'link' as k, count(*) as c from near where t->>'event' = 'session' and t ? 'link' group by 1) x),
        'codes', (select jsonb_object_agg(k, c) from (
          select (t->>'event') || ':' || (t->>'code') as k, count(*) as c from near where t ? 'code' group by 1) x),
        -- Why Wi-Fi Direct or the hotspot did not come up before a session fell back (2026-12-04): the module's code.
        'upCodes', (select jsonb_object_agg(k, c) from (
          select t->>'upCode' as k, count(*) as c from near where t ? 'upCode' group by 1) x),
        'blocked', (select jsonb_object_agg(k, c) from (
          select t->>'why' as k, count(*) as c from near where t->>'event' = 'blocked' and t ? 'why' group by 1) x),
        'deliver', (
          select diag.totals(array_agg(n)) || jsonb_build_object('count', count(*), 'stopped', (
            select jsonb_object_agg(k, c) from (select t->>'error' as k, count(*) as c from near where t->>'event' = 'deliver' and t ? 'error' group by 1) e))
          from near where t->>'event' = 'deliver' having count(*) > 0
        ),
        'lastAt', max(at)
      ) from near having count(*) > 0
    ),
    'device', (select n || jsonb_build_object('at', at) from r where kind = 'device' order by at desc limit 1),
    'diagDropped', (select sum((n->>'diagDropped')::numeric) from r where kind = 'device'),
    'errors', (
      select jsonb_agg(jsonb_build_object('name', name, 'where', "where", 'code', code, 'count', c, 'lastErrorId', last_id, 'lastAt', last_at,
                                          'fatal', fatal, 'firstAt', first_at, 'firstUpdate', first_update) order by fatal desc, c desc) from (
        select t->>'name' as name, t->>'where' as "where", t->>'code' as code, count(*) as c,
               (array_agg(t->>'errorId' order by at desc))[1] as last_id, max(at) as last_at,
               count(*) filter (where t->>'fatal' = 'yes') as fatal, min(at) as first_at,
               (array_agg(update_id order by at))[1] as first_update
        from r where kind = 'error' group by 1, 2, 3
      ) x
    ),
    'expected', (
      select jsonb_agg(jsonb_build_object('where', "where", 'name', name, 'code', code, 'count', c, 'lastAt', last_at) order by c desc) from (
        select t->>'where' as "where", t->>'name' as name, t->>'code' as code, sum((n->>'count')::numeric) as c, max(at) as last_at
        from r where kind = 'expected' group by 1, 2, 3
      ) x
    ),
    -- The language's own recording and playback, with what no language
    -- claimed (a recorder not tied to one); the organization report, with no
    -- language, totals all of it.
    'audio', (
      select a.tot - array['maxWaitLinkMs', 'maxWaitCopyMs', 'maxWaitLoadMs', 'maxWaitBusyMs', 'maxWaitStreamed']
             || case when a.w is null then '{}'::jsonb else jsonb_build_object('longestWait', jsonb_strip_nulls(jsonb_build_object(
                  'ms', a.w->'maxWaitMs', 'linkMs', a.w->'maxWaitLinkMs', 'copyMs', a.w->'maxWaitCopyMs', 'loadMs', a.w->'maxWaitLoadMs',
                  'busyMs', a.w->'maxWaitBusyMs', 'streamed', a.w->'maxWaitStreamed'))) end
      from (
        select diag.totals(array_agg(n)) as tot,
               (array_agg(n order by (n->>'maxWaitMs')::numeric desc) filter (where n ? 'maxWaitMs'))[1] as w
        from r where kind = 'audio' and (p_stream is null or stream_id = p_stream or org_id is null) having count(*) > 0
      ) a
    ),
    'auth', (
      select jsonb_agg(jsonb_build_object('op', op, 'outcome', outcome, 'code', code, 'action', action, 'count', c, 'lastAt', last_at,
                                          'maxMs', max_ms, 'last', last_n) order by last_at desc) from (
        select t->>'op' as op, t->>'outcome' as outcome, t->>'code' as code, t->>'action' as action, count(*) as c, max(at) as last_at,
               max((n->>'ms')::numeric) as max_ms, (array_agg(n order by at desc))[1] as last_n
        from r where kind = 'auth' group by 1, 2, 3, 4
      ) x
    ),
    'releases', (
      select jsonb_agg(jsonb_build_object('updateId', update_id, 'from', f, 'to', l, 'records', c) order by f) from (
        select update_id, min(at) as f, max(at) as l, count(*) as c from r group by 1
      ) x
    ),
    'clockAheadS', (select greatest(0, round(extract(epoch from max(at - received_at)))) from r)
  )
$$;

revoke all on function diag.install_summary from public;
grant execute on function diag.install_summary to diag_reader;

create or replace function diag.org_summary(p_org text, p_since interval default interval '14 days')
returns jsonb
language sql stable security definer set search_path = diag, public, pg_catalog as $$
  with people as (
    select m.profile_id, string_agg(distinct coalesce(m.role_id, 'none') || case when m.scope_level = 'language' then '@' || m.language_id else '' end, ',') as roles
    from public.org_memberships m where m.org_id = p_org and not m.removed group by m.profile_id
  ),
  scope as (
    select distinct r.install_id from diag.records r
    where r.at > now() - p_since and (r.org_id = p_org or r.delivered_by in (select profile_id from people))
  )
  select jsonb_build_object(
    'installs', coalesce((
      select jsonb_object_agg(i.install_id, jsonb_build_object(
        'profileId', i.profile_id,
        'roles', (select roles from people p where p.profile_id = i.profile_id),
        'context', i.context,
        'lastSeen', i.last_seen,
        'languages', (
          select jsonb_object_agg(stream_id, c) from (
            select stream_id, count(*) as c from diag.records x
            where x.install_id = i.install_id and x.org_id = p_org and x.stream_id <> '_org' and x.at > now() - p_since group by 1
          ) l
        )
      ) || diag.install_summary(i.install_id, p_org, null, p_since))
      from diag.installs i join scope using (install_id)
    ), '{}'::jsonb),
    'silent', coalesce((
      select jsonb_agg(jsonb_build_object('profileId', p.profile_id, 'roles', p.roles) order by p.profile_id)
      from people p where not exists (select 1 from diag.installs i where i.profile_id = p.profile_id)
    ), '[]'::jsonb),
    -- Heard from before, nothing in the window: the phone has not reached the server since, or diagnostics went off.
    'quiet', coalesce((
      select jsonb_agg(jsonb_build_object('profileId', p.profile_id, 'roles', p.roles,
               'lastSeen', (select max(i.last_seen) from diag.installs i where i.profile_id = p.profile_id)) order by p.profile_id)
      from people p
      where exists (select 1 from diag.installs i where i.profile_id = p.profile_id)
        and not exists (select 1 from diag.installs i join scope s using (install_id) where i.profile_id = p.profile_id)
        and not exists (select 1 from diag.records r where r.delivered_by = p.profile_id and r.at > now() - p_since)
    ), '[]'::jsonb)
  )
$$;

create or replace function diag.our_accounts() returns setof text
language sql stable security definer set search_path = '' as $$
  select w.profile_id from ops.watch_ignored w order by 1
$$;
revoke all on function diag.our_accounts() from public;
grant execute on function diag.our_accounts() to diag_reader;
grant execute on function diag.our_accounts() to claude_reader;

create or replace function diag.rpc_stats()
returns table (rpc text, calls bigint, mean_ms numeric, max_ms numeric, total_s numeric, rows_per_call numeric)
language sql stable security definer set search_path = extensions, pg_catalog as $$
  with names (rpc, pattern) as (
    select n, '\m' || n || '\M' from unnest(array[
      'append_events', 'pull_events', 'get_snapshot_meta', 'get_snapshot_chunk', 'put_snapshot',
      'get_snapshot_head', 'get_snapshot_rows', 'get_snapshot_passages', 'relay_append_events',
      'stage_snapshot_units', 'put_passage_lines', 'put_passage_lines_delta', 'passage_line_digests', 'snapshot_heads_page',
      'list_streams_page', 'stream_heads', 'my_organizations', 'get_user_state', 'my_directory',
      'blob_access', 'record_blob', 'v2_welcome', 'language_book_names',
      'library_adopt', 'library_docs_for_publisher', 'library_get_documents', 'library_put_document',
      'library_seed_document', 'library_seed_events', 'library_shared_items', 'library_template_users', 'library_updates',
      'claim_notification_pushes', 'record_notification_pushes', 'reconcile_notifications', 'refresh_org_notifications',
      'diag_ingest', 'diag_job_ingest'
    ]) n
    union all
    select 'notifications', '^\s*WITH pgrst_source AS \(\s*SELECT "public"\."notifications"\.'
  ),
  hits as (
    select (select n.rpc from names n where s.query ~ n.pattern order by strpos(s.query, n.rpc) limit 1) as rpc,
           s.calls, s.total_exec_time, s.max_exec_time, s.rows
    from extensions.pg_stat_statements s
    where s.query !~ 'pg_stat_statements'
      and s.query !~* '^\s*(--[^\n]*\n\s*)*(create|alter|grant|revoke|comment|drop|do)\M'
  )
  select h.rpc,
         sum(h.calls)::bigint,
         round((sum(h.total_exec_time) / nullif(sum(h.calls), 0))::numeric, 1),
         round(max(h.max_exec_time)::numeric, 1),
         round((sum(h.total_exec_time) / 1000)::numeric, 1),
         round((sum(h.rows)::numeric / nullif(sum(h.calls), 0)), 1)
  from hits h
  where h.rpc is not null
  group by 1
  order by 5 desc
$$;
