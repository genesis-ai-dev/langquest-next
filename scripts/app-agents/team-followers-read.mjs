// What the team followers read from production (scripts/app-agents/team-followers.mjs, docs/app-agents.md), through the
// read gate as agent_reader (docs/production-reads.md). The ids of organizations, people and passages that these answers
// hold stay in the memory of the process: team-followers-facts.mjs makes counts of them, and Claude gets the counts only.
//
// People's work is closed to agent_reader (public.events.payload), and nothing here asks for it: only the types, times
// and ids of events, the counts of each language's report, and what the phones measured.
import { setTimeout as wait } from 'node:timers/promises';
import { ask } from '../prod-read.mjs';

/**
 * LangQuest's own accounts, as diag.growth_ours() counts them (20261226213700_ops_growth.sql): the listed ones, the Global
 * Viewers, the store review and test accounts, and the accounts whose every organization one of these started. That
 * function is closed to agent_reader, and so are the emails in auth.users: an account that is ours only by its email
 * domain is not known here.
 */
const OWN = `
base as materialized (
  select t.profile_id as id from ops.team_accounts t
  union select w.profile_id from ops.watch_ignored w
  union select g.profile_id::text from public.global_viewers g
), own as materialized (
  select b.id from base b
  union
  select m.profile_id from public.org_memberships m left join public.org_bootstraps b on b.org_id = m.org_id
  group by m.profile_id having bool_and(coalesce(b.actor_id in (select x.id from base x), false))
)`;

/** Someone with an account here: they accepted the terms (a stream of their own) or a phone of theirs reported. */
const ACCOUNTS = `
accounts as materialized (
  select s.stream_id as id from public.stream_cursors s where s.org_id = '_person'
  union select i.profile_id from diag.installs i where i.profile_id is not null
  except select d.profile_id::text from public.deleted_profile_ids d
)`;

/** LangQuest's own accounts, by id. */
export const OWN_SQL = `with ${OWN} select coalesce(jsonb_agg(o.id), '[]') as v from own o`;

/**
 * A word in an organization's name that says it is a test, in the languages of our teams. A training is not one: its
 * people learn the app for their own work. "Development" and "Old Testament" stand in the names of real teams.
 */
const TEST_WORDS = '(tests?|testing|testes?|demos?|samples?|sandbox|essais?|pruebas?)';
/** That word alone or with a number ("Test01", "TEST_ORG"), for Postgres, which gives each organization a yes or a no. */
export const TEST_NAME = `(^|[^[:alpha:]])${TEST_WORDS}([^[:alpha:]]|$)`;

/**
 * Every organization, the oldest first, so that a team keeps its letter from week to week. `real`: how many people of
 * it have an account and are not ours; an organization that one of us started, or that is removed, is no real team.
 * `test`: its own name says that it is a test. The name itself does not leave the database.
 */
export const ORGS_SQL = `with ${OWN}, ${ACCOUNTS}
select coalesce(jsonb_agg(jsonb_build_object('org', x.org_id, 'made', x.made, 'real', x.real, 'test', x.test) order by x.created_at, x.org_id), '[]') as v from (
  select n.org_id, b.created_at, to_char(b.created_at at time zone 'utc', 'YYYY-MM-DD') as made,
    case when coalesce(r.removed, false) or coalesce(b.actor_id in (select o.id from base o), false) then 0 else (
      select count(distinct m.profile_id) from public.org_memberships m
      where m.org_id = n.org_id and not m.removed and m.profile_id in (select a.id from accounts a) and m.profile_id not in (select o.id from own o)
    ) end as real,
    coalesce(w.name ~* '${TEST_NAME}', false) as test
  from public.org_names n left join masked.org_names w on w.org_id = n.org_id left join public.org_bootstraps b on b.org_id = n.org_id left join public.org_removals r on r.org_id = n.org_id
) x`;

/** The issues that this group filed, by title, so that the lead does not say the same again. A label names the group. */
export const TOLD_SQL = `select coalesce(jsonb_agg(jsonb_build_object('title', i.title, 'open', i.completed_at is null and i.canceled_at is null, 'day', to_char(i.created_at, 'YYYY-MM-DD')) order by i.created_at desc), '[]') as v
  from ops.issues i where $1 = any (i.labels) and i.created_at > now() - interval '120 days'`;

/** The events of the app that say what people did. What v2 did comes with an id that starts "v2:". */
export const DID = {
  'v1.TakeComposed': 'recorded', 'v1.TakeSubmitted': 'finished', 'v1.RequestMade': 'asked', 'v2.RequestMade': 'asked', 'v1.ReviewRecorded': 'checked',
  'v1.ResponseRecorded': 'answered', 'v1.StudyStepMarked': 'studied', 'v1.NoteAdded': 'noted', 'v1.LanguageAdded': 'language',
  'v1.TemplateSelected': 'template', 'v1.FlowSelected': 'flow'
};
const TYPES = Object.keys(DID).map((t) => `'${t}'`).join(', ');

/** All about one organization ($1), as ids, times and numbers. `at`: seconds since 1970, by the phone's own clock. */
export const TEAM_SQL = `with ${ACCOUNTS},
members as materialized (
  select m.profile_id as p, m.role_id, m.scope_level, m.language_id, split_part(m.role_hlc, ':', 1) as at, m.removed, split_part(m.removed_hlc, ':', 1) as gone from public.org_memberships m where m.org_id = $1
), people as materialized (
  select distinct m.p from members m where m.p in (select a.id from accounts a)
), said as materialized (
  select r.* from diag.records r where r.delivered_by in (select p.p from people p) and r.at > now() - interval '70 days'
    and (r.org_id = $1 or ((r.org_id is null or r.org_id like '\\_%') and r.kind in ('error', 'expected', 'audio', 'device', 'transfer')))
)
select jsonb_build_object(
  'members', (select coalesce(jsonb_agg(jsonb_build_object('p', m.p, 'role', m.role_id, 'at', m.at, 'removed', m.removed, 'gone', m.gone, 'account', m.p in (select p.p from people p))), '[]') from members m),
  'did', (select coalesce(jsonb_agg(jsonb_build_array(e.type, e.id, e.actor_id, floor(least(extract(epoch from e.received_at),
        case when e.hlc ~ '^[0-9]{13,15}:' then split_part(e.hlc, ':', 1)::bigint / 1000.0 else extract(epoch from e.received_at) end)), e.stream_id)), '[]')
    from (select x.type, x.id, x.actor_id, x.received_at, x.hlc, x.stream_id from public.events x where x.org_id = $1 and x.type in (${TYPES}) and x.id not like 'v2:%' order by x.received_at desc limit 20000) e),
  'units', (select coalesce(jsonb_agg(jsonb_build_array(u.kind, u.id, u.unit_id)), '[]') from public.snapshot_units u
    join (select distinct on (s.stream_id) s.stream_id, s.reducer_version, s.server_seq from public.snapshots s
      where s.org_id = $1 and s.stream_id in (select e.stream_id from public.events e where e.org_id = $1 and e.type = 'v1.TakeComposed' and e.id not like 'v2:%')
        and not exists (select 1 from public.language_removals r where r.org_id = $1 and r.language_id = s.stream_id and r.removed)
      order by s.stream_id, s.reducer_version desc, s.server_seq desc) s on s.stream_id = u.stream_id and s.reducer_version = u.reducer_version and s.server_seq = u.server_seq
    where u.org_id = $1 and u.kind in ('take', 'submission', 'review', 'response')),
  'languages', (select coalesce(jsonb_agg(jsonb_build_object('id', l.language_id, 'at', split_part(l.added_hlc, ':', 1),
      'work', i.inputs->'work', 'total', i.inputs->'progress'->'total', 'days', i.inputs->'passageDays', 'answers', i.inputs->'attention'->'feedback', 'requests', i.inputs->'attention'->'openRequests',
      'steps', (select jsonb_agg(jsonb_build_object('gate', s->'checkpoint', 'waiting', s->'passages') order by n) from jsonb_array_elements(i.inputs->'stages') with ordinality x (s, n)),
      'missing', i.inputs->'stuck'->'cards')), '[]')
    from public.languages l left join public.language_report_inputs i on i.org_id = l.org_id and i.language_id = l.language_id
    where l.org_id = $1 and not exists (select 1 from public.language_removals r where r.org_id = $1 and r.language_id = l.language_id and r.removed)),
  'old', (select jsonb_build_object('recordings', coalesce(sum(u.n), 0), 'lastDay', to_char(max(u.day), 'YYYY-MM-DD'),
      'weeks', (select coalesce(jsonb_agg(jsonb_build_array(w.week, w.n)), '[]') from (select to_char(date_trunc('week', x.day), 'YYYY-MM-DD') as week, sum(x.n) as n
        from diag.upload_recorded x where x.org_id = $1 and not x.app and x.day > now() - interval '70 days' group by 1) w))
    from diag.upload_recorded u where u.org_id = $1 and not u.app),
  'invites', (select coalesce(jsonb_agg(jsonb_build_object('at', extract(epoch from i.created_at)::bigint, 'over', i.expires_at < now(), 'group', i.max_uses is distinct from 1,
      'used', greatest((select count(*) from public.invite_redemptions r where r.invite_id = i.id), (i.redeemed_at is not null)::int))), '[]') from public.invites i where i.org_id = $1),
  'opened', (select coalesce(jsonb_agg(jsonb_build_array(x.p, x.week, x.languages, x.sent)), '[]') from (
    select s.delivered_by as p, to_char(date_trunc('week', s.at at time zone 'utc'), 'YYYY-MM-DD') as week,
      count(distinct s.stream_id) filter (where s.kind in ('open', 'load', 'fill') and s.stream_id not like '\\_%') as languages,
      sum(coalesce((s.n->>'pushed')::numeric, 0)) filter (where s.kind = 'sync') as sent
    from said s where s.org_id = $1 and s.kind in ('open', 'load', 'fill', 'audio', 'error') or (s.org_id = $1 and s.kind = 'sync' and coalesce((s.n->>'pushed')::numeric, 0) > 0) group by 1, 2) x),
  'syncs', (select coalesce(jsonb_agg(jsonb_build_array(x.p, x.week, x.outcome, x.code, x.name, x.n)), '[]') from (
    select s.delivered_by as p, to_char(date_trunc('week', s.at at time zone 'utc'), 'YYYY-MM-DD') as week, s.t->>'outcome' as outcome, s.t->>'code' as code, s.t->>'error' as name, count(*) as n
    from said s where s.kind = 'sync' and s.org_id = $1 group by 1, 2, 3, 4, 5) x),
  'faults', (select coalesce(jsonb_agg(jsonb_build_array(x.p, x.week, x.kind, x.place, x.code, x.name, x.n)), '[]') from (
    select s.delivered_by as p, to_char(date_trunc('week', s.at at time zone 'utc'), 'YYYY-MM-DD') as week, s.kind, s.t->>'where' as place, s.t->>'code' as code, s.t->>'name' as name,
      sum(coalesce((s.n->>'count')::numeric, 1)) as n
    from said s where s.kind in ('error', 'expected') group by 1, 2, 3, 4, 5, 6) x),
  'measured', (select coalesce(jsonb_agg(jsonb_build_array(x.p, x.week, x.key, x.n)), '[]') from (
    select s.delivered_by as p, to_char(date_trunc('week', s.at at time zone 'utc'), 'YYYY-MM-DD') as week, k.key, sum(k.value::numeric) as n
    from said s, jsonb_each_text(s.n) k where s.kind in ('audio', 'transfer') and (k.key like 'fail%' or k.key like '%Fail' or k.key in ('takes', 'tooShort', 'micRefused', 'interrupted')) and k.value::numeric > 0 group by 1, 2, 3) x),
  'phones', (select coalesce(jsonb_agg(jsonb_build_object('p', i.profile_id, 'os', i.context->>'os', 'version', i.context->>'appVersion', 'channel', i.context->>'channel', 'from', extract(epoch from i.first_seen)::bigint, 'seen', extract(epoch from i.last_seen)::bigint,
      'waiting', d.n->'uploadsWaiting', 'oldestMin', d.n->'oldestUnsentMin', 'lost', coalesce((d.n->>'lostFiles')::numeric, 0) + coalesce((d.n->>'lostRecordings')::numeric, 0))), '[]')
    from diag.installs i left join diag.install_device d on d.install_id = i.install_id where i.profile_id in (select p.p from people p)),
  'told', (select coalesce(jsonb_agg(jsonb_build_array(f.profile_id::text, to_char(f.created_at at time zone 'utc', 'YYYY-MM-DD'))), '[]') from masked.feedback f
    where f.profile_id::text in (select p.p from people p) and f.created_at > now() - interval '70 days')
) as v`;

/** The gate takes 60 statements a minute for each login, and other jobs read beside this one. */
const GAP_MS = 1500;
let next = 0;
/** One answer of the read gate. An error names the statement and never a row, and only its code goes into the log. */
export async function read(sql, params = [], { gap = GAP_MS } = {}) {
  for (let tries = 1; ; tries++) {
    const at = Math.max(Date.now(), next);
    next = at + gap;
    await wait(Math.max(0, at - Date.now()));
    const { ok, status, body } = await ask(sql, params);
    if (ok) return body.rows[0]?.[0] ?? null;
    if (tries < 3 && (status === 429 || status >= 500)) { await wait(gap * 10 * tries); continue; }
    throw new Error(`the read gate answered ${status} ${/\([0-9A-Z]{5}\)$/.exec(String(body?.error))?.[0] ?? ''}`.trim());
  }
}
