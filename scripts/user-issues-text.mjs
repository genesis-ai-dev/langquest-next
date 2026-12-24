// The watch's words in Linear, and Claude's decisions checked (scripts/user-issues.mjs, the entry, runs the
// steps). What goes into an issue or a comment is written here, never by Claude, and no address goes in.
// Plain Node with no packages, as every file the watch copies before Claude runs.
import { execFileSync } from 'node:child_process';
import { TEAM_KEY } from './linear-client.mjs';
import { ADDRESSES, DIAGRAM, FOUND_LABEL, isClosedState, ISSUE_PREFIX, KEY } from './watch-model.mjs';
import { FLOW } from './flow.mjs';
import { decide } from './flow-code.mjs';
import { planOf } from './agent-team.mjs';
import { lastVerdict } from './nightly-report.mjs';

/** How much of what Claude writes goes on; the rest is cut. */
export const LIMITS = { title: 100, summary: 4000, cause: 6000, comment: 3000, note: 300, keys: 20, line: 300 };

const OPS = 'https://next.langquest.org/ops-dashboard';
export const ISSUE_ID = new RegExp(`^${TEAM_KEY}-[0-9]{1,7}$`);
/** A pull request of this repository, as Linear links it. */
const PR_URL = /^https:\/\/github\.com\/genesis-ai-dev\/langquest-next\/pull\/([0-9]{1,8})(?:[/?#].*)?$/;

// ---- what goes into Linear -----------------------------------------------------------------------

/** No address ever goes into an issue, whoever wrote it. */
export const redact = (text) => String(text ?? '').replace(ADDRESSES, '[address]');

/**
 * Words for the card kept in their lines, so a lead line, numbered steps and a block of code stay
 * apart (apps/admin/src/pageIssues.ts saidHtml draws them): no spaces at a line's end, at most one empty line.
 */
export const lines = (t) => String(t ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ').replace(/[ \u00a0]+$/gm, '').replace(/\n{3,}/g, '\n\n');

/**
 * A text cut to its most characters, addresses out. A card shows the words, so a cut ends at the last whole sentence
 * that fits, never in a word (LAN-380's card ended "3. Keep…"); only a text with no sentence end in its first third
 * is cut in a word, with "…".
 */
export const cut = (text, max) => {
  const t = redact(text).trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max);
  const end = Math.max(...['. ', '! ', '? ', '.\n', '!\n', '?\n'].map((m) => head.lastIndexOf(m)));
  return end >= max / 3 ? head.slice(0, end + 1) : `${t.slice(0, max - 1)}…`;
};

/** The kinds an issue says it is about: its "Kinds" lines, as issueDescription writes them. */
export function keysIn(description) {
  const keys = [];
  for (const m of String(description ?? '').matchAll(/^[-*] `([^`\n]{3,300})`$/gm)) if (KEY.test(m[1])) keys.push(m[1]);
  return [...new Set(keys)];
}

/** A time as the team reads it: Pacific (the team's own time zone). */
const PACIFIC = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const when = (iso) => (iso && !Number.isNaN(Date.parse(iso)) ? `${PACIFIC.format(new Date(iso))} PT` : '?');
const byCount = (o) => Object.entries(o ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the watch counted about one kind, in a few lines for a person. Written here, never by Claude. */
export function factsOf(kind) {
  if (kind.feedback) {
    const f = kind.feedback;
    const words = cut(f.body, 2000).split('\n').map((line) => `> ${line}`).join('\n');
    const media = [f.screenshot && 'a screenshot', f.picture && 'a picture', f.voiceMs !== null && f.voiceMs !== undefined && `a voice note (${Math.round(f.voiceMs / 1000)} s)`].filter(Boolean);
    return [
      `**Sent from help mode** on ${when(f.at)}${f.screen ? `, from the screen \`${f.screen}\`` : ''} · ${f.app ?? f.os ?? '?'}${f.uiLanguage ? ` · app language ${f.uiLanguage}` : ''}`,
      '',
      words || '> (no words)',
      ...(media.length ? ['', `With ${media.join(' and ')}: [ops dashboard](${OPS}), Feedback.`] : []),
      ...(kind.phoneFacts?.length ? ['', '**That phone in the half hour before**', '', ...kind.phoneFacts.map((l) => `- ${cut(l, 300)}`)] : [])
    ].join('\n');
  }
  if (kind.email) {
    const e = kind.email;
    const words = cut(e.body, 2000).split('\n').map((line) => `> ${line}`).join('\n');
    return [
      `**Sent to the contact address** on ${when(e.at)}${e.subject ? `, subject “${cut(e.subject, 300)}”` : ''}. Who sent it is on the [ops dashboard](${OPS}), User reports, never here.`,
      '',
      words || '> (no words)',
      ...(e.cut ? ['', 'The text is longer: the rest is on the ops dashboard.'] : []),
      ...(e.files ? ['', `With ${plural(e.files, 'attached file')}: in the mailbox.`] : [])
    ].join('\n');
  }
  if (kind.server?.line) {
    const l = kind.server.line;
    const level = { urgent: 'Act now', problem: 'Fix soon', watch: 'Watch' }[l.level] ?? l.level ?? '?';
    return [
      `**The ops dashboard shows: ${cut(l.title ?? kind.key, 120)}** · ${level} · in ${l.part ?? '?'} · [ops dashboard](${OPS})`,
      `> ${cut(l.text, 600)}`,
      ...(l.link ? [`Its page: ${l.link}`] : [])
    ].join('\n\n');
  }
  if (kind.server) {
    const s = kind.server;
    if (kind.family === 'worker') return `**The app's Worker answered ${s.answers5xxLastDay ?? kind.count} times with a server error** in the last day, on its \`${s.route ?? '?'}\` requests.`;
    return [
      `**The server job \`${s.job ?? kind.key}\` ${kind.key.endsWith(':stopped') ? 'stopped running' : `failed ${plural(s.streak ?? kind.count, 'time')} running`}** · runs ${s.every ? `every ${s.every}` : 'when asked'}, on ${s.runsOn ?? '?'}`,
      `Last run ${when(s.lastAt)} (${s.lastOutcome ?? '?'}${s.lastErrorClass ? `, ${s.lastErrorClass}` : ''}) · last good run ${when(s.lastOkAt)}`
    ].join('\n\n');
  }
  const apps = (kind.apps ?? []).map((a) => `${a.app} (${a.installs})`).join(', ');
  const fix = kind.before?.verdict === 'fixed' && kind.peopleAfterFix !== null && kind.peopleAfterFix !== undefined
    ? [`**Again after the fix** (${kind.before.fixedBy ? `PR ${kind.before.fixedBy}, merged` : 'issue closed'} ${when(kind.before.fixedAt)}): ${plural(kind.peopleAfterFix, 'person', 'people')} more than a day after it; the platforms and builds below are theirs.`]
    : [];
  return [
    `**\`${kind.key}\`** · ${plural(kind.people, 'person', 'people')} in 7 days (${kind.peopleDay} in the last day) · ${plural(kind.installs, 'install')} · ${plural(kind.count, 'time')}`,
    ...fix,
    `${byCount(kind.platforms).map(([p, n]) => `${p} ${n}`).join(', ') || '?'} · builds ${apps || '?'} · first ${when(kind.firstAt)}, last ${when(kind.lastAt)}`
  ].join('\n\n');
}

/** The part for agents: the kinds (how later runs find this issue), the phones, the stack, and what Claude found in the code. */
function agentNotes(kinds, cause, run) {
  const installs = [...new Set(kinds.flatMap((k) => (k.feedback ? [k.feedback.installId] : k.installIds ?? [])))].slice(0, 8);
  const stack = kinds.find((k) => k.stack)?.stack;
  return [
    '+++ Agent notes',
    '',
    'Kinds (the watch matches later records to this issue by these lines; keep them):',
    ...kinds.map((k) => `- \`${k.key}\``),
    ...(installs.length ? ['', 'Phones that hit it, for `npm run diag -- --hosted timeline <installId> --days 3`:', ...installs.map((i) => `- ${i}`)] : []),
    ...(stack ? ['', 'Newest stack (frames only):', '```', stack.slice(0, 3000), '```'] : []),
    ...(cause ? ['', cut(cause, LIMITS.cause)] : []),
    '',
    `Filed by the watch for user issues (docs/diagnostics.md): ${run}`,
    '',
    '+++'
  ].join('\n');
}

/** The heading that starts the watch's facts in an issue's description: what is above it is Claude's summary (describedBy). */
export const WATCH_SAW = '**What the watch saw**';
/** A new issue's description: Claude's summary, the watch's facts, then the agent notes. */
export function issueDescription(entry, kinds, run) {
  return [cut(entry.summary, LIMITS.summary), '', WATCH_SAW, '', kinds.map(factsOf).join('\n\n'), '', agentNotes(kinds, entry.cause, run)].join('\n');
}

/** A comment on an issue the team already had, for kinds it covers that were not on it yet. */
export function knownComment(entry, kinds, run) {
  return [cut(entry.comment, LIMITS.comment) || 'The watch for user issues saw this again.', '', kinds.map(factsOf).join('\n\n'), '', agentNotes(kinds, '', run)].join('\n');
}

/** A comment on an issue whose kinds more people hit since it was filed. */
export function grewComment(grown, state, run) {
  const lines = grown.map((g) =>
    `- \`${g.key}\`: ${plural(g.people, 'person', 'people')} in 7 days (${g.peopleBefore} when last counted) · ${plural(g.installs, 'install')} · ${plural(g.count, 'time')} · ${byCount(g.platforms).map(([p, n]) => `${p} ${n}`).join(', ') || '?'} · last ${when(g.lastAt)}`);
  const done = state && /^(completed|canceled)$/.test(state.type);
  return [`**More people are hitting this${done ? ` although it is ${state.name}` : ''}.**`, '', ...lines, '', `The watch for user issues: ${run}`].join('\n');
}

/** A closed issue the watch opened again, as the Worker keeps an issue's state (statesToSend). */
export const openState = (issue, state) => ({ issue, state: STATE_NAME.test(String(state ?? '')) ? state : 'Todo', closed: false, closedAt: null, fixedBy: null, fixedAt: null, title: null });
const STATE_NAME = /^[A-Za-z][A-Za-z0-9 ._()-]{0,59}$/;

/** The closed issues an admin's instruction waits on (the watch's notes), which this run did not open again yet. */
export function closedWithNotes(watch, opened = []) {
  const closed = new Set((Array.isArray(watch?.issues) ? watch.issues : []).filter((i) => isObj(i) && i.closed === true).map((i) => i.issue));
  const out = [];
  for (const n of Array.isArray(watch?.notes) ? watch.notes : []) {
    const id = text(n?.issue);
    if (ISSUE_ID.test(id) && closed.has(id) && !out.includes(id) && !opened.some((o) => o.issue === id)) out.push(id);
  }
  return out;
}

/** A comment on a closed issue an instruction opened again: an admin's, or (`film`) Claude's own, of a fault a tutorial film still shows. Never the instruction's words. */
export function noteReopenComment(run, film = false) {
  return [film ? '**Open again.** Claude\'s look at the tutorial films still sees this fault in the app, so the watch opened the issue again. Claude starts on a fix now.'
    : '**Open again.** An admin sent Claude an instruction on this issue from the ops dashboard, so the watch opened it again. Claude starts on the instruction now.', '', `The watch for user issues: ${run}`].join('\n');
}

/** A comment on an open issue whose failure came back: the watch kept its logs, and Claude starts on it. Never a log line: Linear is read by the whole team, the logs stay in the database. */
export function backComment(keys, at, run) {
  return [`**The failure came back** (${when(at)}).`, '', ...keys.map((k) => `- \`${k}\``), '',
    'The watch kept the logs of the moment with the issue, for 30 days. Claude starts on it at once, with those logs.', '', `The watch for user issues: ${run}`].join('\n');
}

// ---- Claude's decisions, checked -------------------------------------------------------------------

export const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
export const text = (v) => (typeof v === 'string' ? v : '');

/**
 * decisions.json as Claude wrote it, against what it was handed. Each kind it
 * was handed gets at most one verdict; a kind it invents, names twice or
 * leaves out is dropped and comes back next run. A new issue whose kinds are
 * all on an issue already (a run that filed but could not tell the Worker)
 * becomes a comment on that issue.
 */
export function checkDecisions(decisions, watch, linear) {
  const handed = new Map((watch.look ?? []).map((k) => [k.key, k]));
  const filedBy = new Map();
  for (const i of linear.issues ?? []) for (const k of i.keys ?? []) if (!filedBy.has(k)) filedBy.set(k, i.identifier);
  const taken = new Set();
  const out = { file: [], known: [], noise: [], fixed: [], dropped: [], undecided: [] };
  const take = (keys, where) => {
    const list = Array.isArray(keys) ? keys : [];
    const bad = list.find((k) => typeof k !== 'string' || !handed.has(k) || taken.has(k));
    if (!list.length || list.length > LIMITS.keys || bad !== undefined || new Set(list).size !== list.length) {
      out.dropped.push(`${where}: ${!list.length || list.length > LIMITS.keys ? `1 to ${LIMITS.keys} keys` : `${typeof bad === 'string' && KEY.test(bad) ? bad : 'a key'} was not handed over, or is named twice`}`);
      return null;
    }
    for (const k of list) taken.add(k);
    return list;
  };
  const d = isObj(decisions) ? decisions : {};
  (Array.isArray(d.file) ? d.file : []).forEach((f, n) => {
    const where = `file[${n}]`;
    if (!isObj(f) || !text(f.title).trim() || !text(f.summary).trim()) return out.dropped.push(`${where}: needs keys, a title and a summary`);
    const keys = take(f.keys, where);
    if (!keys) return;
    const already = [...new Set(keys.map((k) => filedBy.get(k)))];
    if (already.length === 1 && already[0]) {
      out.known.push({ keys, issue: already[0], comment: text(f.summary), ...linesOf(f) });
      return;
    }
    const priority = [1, 2, 3, 4].includes(f.priority) ? f.priority : 3;
    // The coordinator chooses the model and effort of the issue's manager (docs/agent-team.md).
    out.file.push({ keys, title: cut(text(f.title).replace(/\s+/g, ' ').replace(/^User issue:\s*/i, ''), LIMITS.title), priority, summary: text(f.summary), cause: text(f.cause), ...linesOf(f), steps: stepsOf(f.steps), manager: planOf(f.manager) });
  });
  (Array.isArray(d.known) ? d.known : []).forEach((k, n) => {
    const where = `known[${n}]`;
    if (!isObj(k) || !ISSUE_ID.test(text(k.issue))) return out.dropped.push(`${where}: needs keys and an issue (${TEAM_KEY}-12)`);
    const keys = take(k.keys, where);
    // A known issue's card words, when Claude writes them again (a problem that shows again after its close, with a new cause).
    if (keys) out.known.push({ keys, issue: k.issue, comment: text(k.comment), ...linesOf(k) });
  });
  (Array.isArray(d.fixed) ? d.fixed : []).forEach((x, n) => {
    const where = `fixed[${n}]`;
    if (!isObj(x) || !Number.isInteger(x.pr) || x.pr < 1 || x.pr > 100_000_000) return out.dropped.push(`${where}: needs keys and pr, the number of the pull request on main that fixed it`);
    const keys = take(x.keys, where);
    if (keys) out.fixed.push({ keys, pr: x.pr, title: cut(text(x.title).replace(/\s+/g, ' ').replace(/^User issue:\s*/i, ''), LIMITS.title) || null, note: cut(text(x.note), LIMITS.note) || null });
  });
  (Array.isArray(d.noise) ? d.noise : []).forEach((x, n) => {
    const where = `noise[${n}]`;
    if (!isObj(x)) return out.dropped.push(`${where}: an object with a key and a note`);
    const keys = take([x.key], where);
    if (keys) out.noise.push({ key: keys[0], note: cut(text(x.note), LIMITS.note) || null });
  });
  out.undecided = [...handed.keys()].filter((k) => !taken.has(k));
  return out;
}

/**
 * An issue in three lines for its card on the ops dashboard (decisions.md 202, amended 2026-11-18):
 * `context`, `problem`, `known` (what the records show and what they do not, 2026-11-21) and `solution`,
 * each one line, cut to its limit, addresses out. Null where Claude wrote none.
 */
export function linesOf(entry) {
  const line = (v) => cut(redact(text(v)).replace(/\s+/g, ' ').trim(), LIMITS.line) || null;
  return { context: line(entry.context), problem: line(entry.problem), known: line(entry.known), solution: line(entry.solution) };
}

/**
 * An issue's small diagram for its card (docs/agent-team.md "An image on each card"): 2 to 6 steps of
 * { where, text, wrong }, each cut to its limit, addresses out. Null when Claude wrote none, or one
 * with no step that goes wrong.
 */
export function stepsOf(raw) {
  const line = (v, max) => cut(redact(text(v)).replace(/\s+/g, ' ').trim(), max);
  const steps = (Array.isArray(raw) ? raw : []).filter(isObj).map((s) => ({ where: line(s.where, DIAGRAM.where) || null, text: line(s.text, DIAGRAM.text), wrong: s.wrong === true }))
    .filter((s) => s.text).slice(0, DIAGRAM.max);
  return steps.length >= DIAGRAM.min && steps.some((s) => s.wrong) ? steps : null;
}

/**
 * What the Worker is told about a kind: its verdict, its issue, and the counts
 * it was judged at. A kind found fixed is counted from the fix: the people who
 * hit it since (none for one just found fixed), so it comes back only when
 * twice as many hit it after the fix.
 */
export function lookedOf(kind, verdict, issue, note = null, extra = {}) {
  return {
    key: kind.key, verdict, issue: issue?.identifier ?? null, issueUrl: issue?.url ?? null,
    people: verdict === 'fixed' ? kind.peopleAfterFix ?? 0 : kind.people, count: kind.count, note,
    title: extra.title ?? null, context: extra.context ?? null, problem: extra.problem ?? null, known: extra.known ?? null, solution: extra.solution ?? null,
    fixedBy: extra.fixedBy ?? null, fixedAt: extra.fixedAt ?? null
  };
}

// ---- closed in Linear, and the pull requests on main -------------------------------------------

/**
 * The merges into main the checkout holds (`git log --merges`), newest first:
 * each pull request's number, when it merged, and its message (where a LAN id
 * the pull request names appears).
 */
export function mergesOf(log) {
  const out = [];
  for (const entry of String(log).split('\x1e')) {
    const [at, subject, body = ''] = entry.trim().split('\x1f');
    const pr = /^Merge pull request #([0-9]{1,8}) /.exec(subject ?? '')?.[1];
    if (pr && at && !Number.isNaN(Date.parse(at))) out.push({ pr: Number(pr), at: new Date(at).toISOString(), text: `${subject}\n${body}` });
  }
  return {
    /** When pull request `pr` merged into main, or null when this checkout does not hold it. */
    at: (pr) => out.find((m) => m.pr === pr)?.at ?? null,
    /** The newest merged pull request whose message names `issue` (LAN-12). */
    naming: (issue) => out.find((m) => new RegExp(`\\b${issue}\\b`).test(m.text))?.pr ?? null
  };
}

export function gitMerges() {
  try {
    return mergesOf(execFileSync('git', ['log', '--merges', '--first-parent', '--format=%cI%x1f%s%x1f%b%x1e', 'HEAD'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
  } catch {
    return mergesOf('');
  }
}

/**
 * Which of the watch's issues changed in Linear since it last read them: each
 * closed one with when it closed and the pull request that fixed it (the
 * newest one Linear links, else the newest merge into main that names it) and
 * when that merged; each open again; each whose state's name changed.
 */
export function statesToSend(known, issues, merges) {
  const byId = new Map(issues.map((i) => [i.identifier, i]));
  const out = [];
  for (const k of known) {
    const i = byId.get(k.issue);
    if (!i) continue;
    const closed = isClosedState(i.state);
    if (closed === Boolean(k.closed) && i.state.name === k.state) continue;
    // Its title in Linear, for the ops dashboard: the team may rename it, and older rows have none.
    const title = cut(String(i.title ?? '').replace(ISSUE_PREFIX, ''), 200) || null;
    if (!closed) {
      out.push({ issue: k.issue, state: i.state.name, closed: false, closedAt: null, fixedBy: null, fixedAt: null, title });
      continue;
    }
    const linked = (i.attachments ?? []).map((a) => Number(PR_URL.exec(a.url ?? '')?.[1])).filter((n) => n > 0);
    const fixedBy = linked.length ? Math.max(...linked) : merges.naming(k.issue);
    const closedAt = i.completedAt ?? i.canceledAt ?? null;
    out.push({ issue: k.issue, state: i.state.name, closed: true, closedAt, fixedBy: fixedBy ?? null, fixedAt: (fixedBy && merges.at(fixedBy)) || closedAt, title });
  }
  return out;
}

/**
 * A failure of the nightly tests, as the nightly reports file it in Linear (scripts/nightly-report.mjs PREFIX,
 * scripts/phone-tests.mjs): "Nightly: <the flow or test> [<where it ran>]". One flow or test on one phone or browser.
 * A whole run that broke ("Nightly: the iPhone simulator phone tests") or a tutorial film job has no "[...]": the
 * first is the test machine, the second the tutorial agents' (docs/agent-team.md "Issues other agents found").
 */
export const NIGHTLY_TITLE = /^Nightly: (.{1,190}) \[([^\]\n]{1,60})\]$/;
/** The issues of other agents a run adds to the watch at most: each is one Linear read. The rest come next run. */
export const AGENT_ISSUES_MAX = 10;
/** Linear states in which a developer works on an issue: Claude leaves it alone. */
const WORKED = ['In Progress', 'In Review'];

/**
 * The family of an issue another agent filed in Linear, or null: `nightly` for a failure of one nightly flow or
 * test, `found` for an issue an agent of the dashboard found and labelled FOUND_LABEL (Ask Claude's answers).
 */
export function agentFamily(issue) {
  if (NIGHTLY_TITLE.test(issue?.title ?? '')) return 'nightly';
  if (Array.isArray(issue?.labels) && issue.labels.includes(FOUND_LABEL)) return 'found';
  return null;
}

/**
 * Whether Claude takes an issue: what the approved flow's check "Who takes it?" decides (scripts/flow.json, `who`), from
 * the rules that are true of it, by their `is` (scripts/flow-code.mjs RULES).
 */
export const claudeTakes = (facts, flow = FLOW) => decide(flow, 'who', facts).to === 'fix';

/**
 * The rules of that check that are true of a row of the order (`ops_user_issue_order`): the research's issue, one of
 * another agent by its family, else one from a failure, a report or an email. The order has no issue a developer works on.
 */
export function whoFacts(row) {
  if (row.from === 'research') return { research: true };
  const families = Array.isArray(row.families) ? row.families : [];
  return { nightly: families.includes('nightly'), found: families.includes('found'), watch: !families.length || families.some((f) => f !== 'nightly' && f !== 'found') };
}

/**
 * The issues other agents filed that the watch does not know yet (docs/agent-team.md "Issues other agents found"):
 * open issues of the team in Linear (`agentIssues()` of the Linear client) of a family of agentFamily, that no
 * developer works on, and that no kind of the watch names yet (`known`: watch.json `issues`). Each becomes a kind of
 * its own (`<family>:<issue>`), filed under its own issue, so the fix team takes it as it takes any other issue: once,
 * in the order. The oldest first, at most AGENT_ISSUES_MAX.
 */
export function agentIssuesToAdd(linear, known, now = Date.now(), flow = FLOW) {
  const named = new Set((Array.isArray(known) ? known : []).map((k) => k?.issue));
  return (Array.isArray(linear) ? linear : [])
    .filter((i) => i && ISSUE_ID.test(i.identifier ?? '') && agentFamily(i) && !named.has(i.identifier)
      && !isClosedState(i.state) && !['completed', 'canceled'].includes(i.stateType)
      && claudeTakes({ worked: WORKED.includes(i.state), found: agentFamily(i) === 'found', nightly: agentFamily(i) === 'nightly' && failedTwice(i, now) }, flow))
    .sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')) || a.identifier.localeCompare(b.identifier))
    .slice(0, AGENT_ISSUES_MAX);
}

/**
 * A nightly failure waits for the next night before the fix team takes it (docs/decisions/2026-12-17-prove-once-before-the-merge.md):
 * the next run is the test run again, at no cost of Claude. The issue's comments say how it went since it was
 * opened (scripts/nightly-report.mjs: a failure that stays adds nothing, a turn is a comment). Taken when the
 * issue is older than a night and its last turn is not "passed"; a flow that passed the next night failed for the
 * test or the machine, not the app, and stays with the nightly tests.
 */
export const NIGHTLY_WAIT_MS = 20 * 3600_000;
export function failedTwice(issue, now = Date.now()) {
  const at = Date.parse(issue?.createdAt ?? '');
  if (!Number.isFinite(at) || now - at < NIGHTLY_WAIT_MS) return false;
  return lastVerdict(Array.isArray(issue?.comments) ? issue.comments.filter((c) => typeof c === 'string') : []) !== 'passed';
}

/**
 * Whether a nightly failure says nothing about the app: Maestro's driver on the phone stopped, so the flow has
 * no result (scripts/phone-tests.mjs driverNote). Such a failure stays with the test machine's own issue.
 */
export const nightlyNoResult = (description) => /driver on the phone stopped, so this flow has no result/.test(String(description ?? ''));

/** The kind an issue of another agent adds to the watch: filed under its own issue, with a title a person reads. */
export function agentIssueLooked(issue) {
  const family = agentFamily(issue);
  const m = NIGHTLY_TITLE.exec(issue.title ?? '');
  const title = m ? `The nightly test "${m[1]}" fails on the ${m[2]}` : String(issue.title ?? '');
  return {
    key: `${family}:${issue.identifier}`, verdict: 'filed', issue: issue.identifier, issueUrl: issue.url, people: 0, count: 1, note: null,
    title: title ? redact(title).slice(0, 200) : null,
    context: null, problem: null, known: null, solution: null, fixedBy: null, fixedAt: null
  };
}

/**
 * Each open issue's priority in Linear (0 none, 1 Urgent, 2 High, 3 Medium, 4 Low), for the order the fix
 * team takes them (docs/agent-team.md "Which issue Claude takes first"). Sent each run: a developer who
 * changes a priority in Linear changes the order at the next run.
 */
export function prioritiesToSend(known, issues) {
  const watched = new Set(known.map((k) => k.issue));
  const out = [];
  for (const i of issues) {
    if (!watched.has(i.identifier) || isClosedState(i.state) || !Number.isInteger(i.priority) || i.priority < 0 || i.priority > 4) continue;
    if (out.some((o) => o.issue === i.identifier)) continue;
    out.push({ issue: i.identifier, priority: i.priority });
  }
  return out.slice(0, 100);
}
