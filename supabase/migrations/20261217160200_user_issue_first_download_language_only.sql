-- The watch's slow first download is a language's first download only (LAN-426).
--
-- The kind `slow:open:first` (20261121031500_user_issue_watch_gaps.sql) took every `open` record
-- with `cold` yes over 15 minutes, beside the time offline. The ops dashboard's line counts only a
-- language's first download (diag.first_download, 20261118234300_first_download_wait.sql): not the
-- organization's stream (`_org`) and not a person's (`_person`). So a slow first open of the
-- organization's stream or of a person's stream could make the watch file an issue about language
-- downloads that the dashboard does not show. The watch now asks diag.first_download, as the
-- dashboard does (the same repair as LAN-303 in the diagnostic reports, 20261204100000).
--
-- ops.user_issue_hits is a whole copy of its last definition (20261121031500_user_issue_watch_gaps.sql)
-- with that one change. SQL test: server/userIssuesSmoke.sql.

create or replace function ops.user_issue_hits(p_since timestamptz)
returns table (key text, install_id text, person text, os text, app text, received_at timestamptz, weight numeric, org_id text, stack text)
language sql stable set search_path = '' as $$
  with r as materialized (
    select r.install_id, r.delivered_by, r.kind, r.t, r.n, r.received_at, r.org_id, r.stack, r.stream_id, r.at,
           coalesce(nullif(i.context->>'os', ''), '?') as os, ops.user_issue_build(coalesce(i.context, '{}'::jsonb)) as app
    from diag.records r left join diag.installs i on i.install_id = r.install_id
    where r.received_at > p_since
      and r.kind in ('error', 'sync', 'transfer', 'auth', 'expected', 'audio', 'fill', 'device', 'load', 'checkpoint', 'open', 'snapshot')
      and coalesce(i.context->>'channel', '') <> 'development'
      and not exists (select 1 from ops.watch_ignored w where w.profile_id = r.delivered_by)
  ), num as (
    select r.install_id, r.delivered_by, r.kind, r.t, r.received_at, r.org_id, r.os, r.app, e.key as field, e.value::numeric as value
    from r, jsonb_each_text(r.n) e
    where r.kind in ('transfer', 'audio', 'device') and e.value ~ '^[0-9]{1,15}(\.[0-9]+)?$'
  )
  select 'error:' || coalesce(r.t->>'name', '-') || '@' || coalesce(r.t->>'where', '-') || ':' || coalesce(r.t->>'code', '-'),
         r.install_id, r.delivered_by, r.os, r.app, r.received_at, 1::numeric, r.org_id, r.stack
  from r where r.kind = 'error'
  union all
  select case when r.t->>'outcome' = 'error'
           then 'sync:error:' || coalesce(r.t->>'phase', '-') || ':' || coalesce(r.t->>'code', '-') || ':' || coalesce(r.t->>'error', '-')
           else 'sync:' || (r.t->>'outcome') end,
         r.install_id, r.delivered_by, r.os, r.app, r.received_at, 1::numeric, r.org_id, null
  from r where r.kind = 'sync' and r.t->>'outcome' in ('error', 'refused', 'too_old', 'unrenewed')
  union all
  select 'transfer:' || coalesce(n.t->>'dir', '-') || ':' || coalesce(n.t->>'src', '-') || ':' || n.field,
         n.install_id, n.delivered_by, n.os, n.app, n.received_at, n.value, n.org_id, null
  from num n where n.kind = 'transfer' and n.field like 'fail%' and n.field <> 'failOffline' and n.value > 0
  union all
  select 'auth:' || coalesce(r.t->>'op', '-') || ':' || coalesce(r.t->>'outcome', '-') || ':' || coalesce(r.t->>'code', '-'),
         r.install_id, r.delivered_by, r.os, r.app, r.received_at, 1::numeric, r.org_id, null
  -- The dashboard's one rule (diag.sign_in_class, docs/decisions/2026-11-19-sign-in-trouble-is-one-rule.md): trouble only.
  from r where r.kind = 'auth' and diag.sign_in_class(r.t) = 'trouble'
  union all
  select 'expected:' || coalesce(r.t->>'where', '-') || ':' || coalesce(r.t->>'name', '-') || ':' || coalesce(r.t->>'code', '-'),
         r.install_id, r.delivered_by, r.os, r.app, r.received_at,
         case when r.n->>'count' ~ '^[0-9]{1,9}$' then (r.n->>'count')::numeric else 1 end, r.org_id, null
  from r where r.kind = 'expected'
  union all
  select 'audio:' || n.field, n.install_id, n.delivered_by, n.os, n.app, n.received_at, n.value, n.org_id, null
  from num n where n.kind = 'audio' and n.field in ('startFail', 'stopFail', 'saveFail', 'encodeFail', 'playFail', 'streamFail') and n.value > 0
  union all
  select 'fill:' || (r.t->>'event') || ':' || coalesce(r.t->>'reason', '-'), r.install_id, r.delivered_by, r.os, r.app, r.received_at, 1::numeric, r.org_id, null
  from r where r.kind = 'fill' and r.t->>'event' in ('fallback', 'restart')
  union all
  select 'device:' || case n.field when 'oldestUnsentMin' then 'uploadWaitingOverADay' when 'wantedStuckMin' then 'downloadWantedOverADay' else n.field end,
         n.install_id, n.delivered_by, n.os, n.app, n.received_at,
         case when n.field in ('oldestUnsentMin', 'wantedStuckMin') then 1 else n.value end, n.org_id, null
  from num n where n.kind = 'device'
    and ((n.field in ('lostFiles', 'lostRecordings', 'journalFailed', 'diagDropped') and n.value > 0)
      or (n.field in ('oldestUnsentMin', 'wantedStuckMin') and n.value > 1440))
  union all
  -- Taps on a recording not yet on the phone, more than 10 in one hourly tally: the person taps Play and hears nothing.
  select 'audio:playNotHere', n.install_id, n.delivered_by, n.os, n.app, n.received_at, n.value, n.org_id, null
  from num n where n.kind = 'audio' and n.field = 'playNotHere' and n.value > 10
  union all
  -- A snapshot older than the phone needs: it pulls the whole log instead.
  select 'snapshot:stale:' || coalesce(r.t->>'why', '-'), r.install_id, r.delivered_by, r.os, r.app, r.received_at, 1::numeric, r.org_id, null
  from r where r.kind = 'snapshot' and r.t->>'outcome' = 'stale'
  union all
  -- Slowness (2026-11-21), by the limits of the field report (scripts/diagSignals.ts) and the ops dashboard.
  -- A sync: the phone's own work over 10 s and half again the network's, or the network over 60 s and half again the phone's.
  select case when s.apply > 10000 and s.apply > 1.5 * s.net then 'slow:sync:phone' else 'slow:sync:network' end,
         s.install_id, s.delivered_by, s.os, s.app, s.received_at, 1::numeric, s.org_id, null
  from (select r.*, ops.user_issue_num(r.n, 'applyMs') as apply, ops.user_issue_num(r.n, 'pushNetMs') + ops.user_issue_num(r.n, 'pullNetMs') as net
        from r where r.kind = 'sync' and r.t->>'outcome' = 'ok') s
  where (s.apply > 10000 and s.apply > 1.5 * s.net) or (s.net > 60000 and s.net > 1.5 * s.apply)
  union all
  -- Opening a language on the phone (the fold the person waits for) over 5 s.
  select 'slow:load:open:' || coalesce(r.t->>'checkpoint', '-'), r.install_id, r.delivered_by, r.os, r.app, r.received_at, 1::numeric, r.org_id, null
  from r where r.kind = 'load' and r.t->>'reason' = 'open' and ops.user_issue_num(r.n, 'ms') > 5000
  union all
  -- A language folded again more than 20 times in a day beyond opening it: each one is the whole fold.
  select 'slow:refolds', x.install_id, x.delivered_by, x.os, x.app, x.received_at, 1::numeric, x.org_id, null
  from (select r.install_id, r.delivered_by, r.os, r.app, r.org_id, max(r.received_at) as received_at
        from r where r.kind = 'load' and coalesce(r.t->>'reason', 'other') <> 'open'
        group by r.install_id, r.delivered_by, r.os, r.app, r.org_id, r.stream_id, date_trunc('day', r.at) having count(*) > 20) x
  union all
  -- A checkpoint over 3 s: the screen can stall while it is written.
  select 'slow:checkpoint:' || coalesce(r.t->>'path', '-'), r.install_id, r.delivered_by, r.os, r.app, r.received_at, 1::numeric, r.org_id, null
  from r where r.kind = 'checkpoint' and ops.user_issue_num(r.n, 'ms') > 3000
  union all
  -- A first download of a language over 15 minutes, without the time the phone waited with no connection (the dashboard's line).
  -- A language's only, by the dashboard's rule (diag.first_download): not the organization's stream or a person's (LAN-426).
  select 'slow:open:first', r.install_id, r.delivered_by, r.os, r.app, r.received_at, 1::numeric, r.org_id, null
  from r where r.kind = 'open' and diag.first_download(r.org_id, r.stream_id, r.t) and ops.user_issue_num(r.n, 'ms') > 900000
    and ops.user_issue_num(r.n, 'ms') - diag.open_wait_ms(r.install_id, r.org_id, r.stream_id, r.at, ops.user_issue_num(r.n, 'ms')) > 900000
  union all
  -- A big language's first download by fill that took over a day.
  select 'slow:fill:done', r.install_id, r.delivered_by, r.os, r.app, r.received_at, 1::numeric, r.org_id, null
  from r where r.kind = 'fill' and r.t->>'event' = 'done' and ops.user_issue_num(r.n, 'ms') > 86400000
  union all
  -- One file that took over 2 minutes to upload or download.
  select 'slow:transfer:' || coalesce(n.t->>'dir', '-') || ':' || coalesce(n.t->>'src', '-'), n.install_id, n.delivered_by, n.os, n.app, n.received_at, 1::numeric, n.org_id, null
  from num n where n.kind = 'transfer' and n.field = 'maxMs' and n.value > 120000
  union all
  -- A play that waited over 3 s for its first sound (decisions.md 182: a play waits at most half a second for its copy).
  select 'slow:audio:firstSound', n.install_id, n.delivered_by, n.os, n.app, n.received_at, 1::numeric, n.org_id, null
  from num n where n.kind = 'audio' and n.field = 'maxWaitMs' and n.value > 3000
$$;
revoke all on function ops.user_issue_hits from public;
