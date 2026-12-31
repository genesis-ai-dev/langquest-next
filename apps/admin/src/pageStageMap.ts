/**
 * The page "Videos and issues map" (docs/stage-map.md,
 * docs/decisions/2026-12-23-the-stage-map-is-a-page-the-team-can-change.md): the stages that each tutorial video and
 * each issue goes through, which a person can change as a draft. The map itself is a program of its own
 * (apps/admin/map), one script that this part asks for when a person first opens the page. Here is only what the
 * script gets from the dashboard: the numbers, the team's drafts, and the way to Claude. Plain JavaScript inside
 * page.ts's script.
 */

export const STAGES_TITLE = 'Videos and issues map';

/** The map takes the window: the page does not scroll, and the top line is one row. */
export const SM_CSS = String.raw`
body.view-stages .shell { height: 100vh; height: 100dvh; min-height: 0; grid-template-rows: minmax(0, 1fr); }
body.view-stages .mainw { display: flex; flex-direction: column; min-height: 0; }
body.view-stages .top { width: 100%; max-width: none; margin: 0; padding: 12px 18px; }
body.view-stages .top h1 { font-size: 20px; }
body.view-stages main { flex: 1; width: 100%; max-width: none; min-height: 0; margin: 0; padding: 0; display: flex; flex-direction: column; }
/* An answer or a limit has its own row over the map: it covers no part of the map, and the map's bar does not cover it. */
body.view-stages #out:not(:empty), body.view-stages #claude-limit { flex: none; position: static; margin: 0 18px 10px; } body.view-stages #out .notice { margin: 0; }
body.view-stages #board { flex: 1; min-height: 0; margin: 0; }
#stagesv { height: 100%; border-top: 1px solid var(--line); } #stagesv > .notice { margin: 18px; }
/* The map has its own chat with Claude, which can change it. */
body.view-stages #ask-top { display: none; }
@media (max-width: 900px) {
  body.view-stages .shell { grid-template-rows: auto minmax(0, 1fr); }
  body.view-stages .top { padding: 6px 12px; } body.view-stages .top h1 { display: none; } body.view-stages .top form.look, body.view-stages #plan, body.view-stages #signout { display: none; }
}
`;

/** Pure: apps/admin/test/stageMapPage.test.ts runs these with new Function. */
export const SM_LOGIC = String.raw`
/** A version of a draft, as the action map-save takes it (apps/web/worker/mapActions.ts). */
function smSave(draft, v, after) {
  return { kind: 'map-save', draft: draft.id, name: draft.name, after: after,
    version: { id: v.id, claude: v.by === 'Claude', name: v.name || null, what: v.what.slice(-12).map((w) => String(w).slice(0, 400)) }, map: v.map };
}
/**
 * Claude's answer as it comes (apps/web/worker/mapTalk.ts MapLine): one JSON value a line, each with its number. open
 * asks for the lines from a number on; when a connection breaks, the page asks again from the first line it misses.
 * It ends with the line "done", or throws the reason in words.
 */
async function smAnswer(open, on, fault, wait) {
  let next = 0, done = false, broken = 0;
  const take = (text) => {
    if (!text.trim()) return;
    const line = JSON.parse(text);
    if (line.n < next) return;
    next = line.n + 1;
    broken = 0;
    if (line.error) throw fault(line.error + (line.until ? ' Claude can answer again ' + new Date(line.until).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' }) + '.' : ''));
    if (line.done) done = true; else on(line);
  };
  while (!done) {
    let rest = '';
    let body = null;
    try { body = await open(next); } catch (e) { if (e.final || broken >= 5) throw e; }
    const reader = body && body.getReader(), decoder = new TextDecoder();
    while (reader && !done) {
      const got = await reader.read().catch(() => null);
      if (!got || got.done) break;
      const lines = (rest + decoder.decode(got.value, { stream: true })).split('\n');
      rest = lines.pop();
      lines.forEach(take);
    }
    if (done) break;
    broken += 1;
    if (broken > 5) throw fault('The connection stopped. Send your question again.');
    await wait(broken * 600);
  }
}
`;

export const SM_SCRIPT = String.raw`
/** The fix team's work on a request of the map's chat: the live status, then Claude's answer and where to say yes to the change. */
function smTeamStatus(number, at) {
  const issue = 'LAN-' + number, ud = userIssuesData();
  const n = ((notesWithSends(ud ? ud.notes : null, SENDS) || {})[issue] || [])[0] || { at: at, state: 'waiting' };
  const key = [n.state, n.runUrl || '', n.answeredAt || ''].join(' ');
  if (liveWanted(n)) return { key: key, html: liveHtml(issue, n, startedFor('issue:' + issue, n)), ended: false };
  return { key: key, ended: n.state === 'answered', html: '<div class="ilive">' + (n.answeredAt ? workGot('Claude answered', n.answeredAt) : '') + '<div>' + saidHtml(noteSaid(n)) + '</div>' +
    '<p class="lfoot">' + (n.pr ? outLink(PR_URL + n.pr, 'Pull request ' + esc(n.pr)) : '') + '<a href="' + esc(cardHref('userissues', issue)) + '">Open the card of ' + esc(issue) + '</a></p></div>' };
}
let smOn = null, smAsked = null;
/** The map's script, one time: its name has its version, so the browser keeps it until the map changes. */
function smScript() {
  smAsked = smAsked || new Promise((good, bad) => {
    const s = document.createElement('script');
    s.nonce = document.querySelector('script[nonce]').nonce;
    s.src = '/ops-dashboard/stage-map-' + STAGE_MAP_VERSION + '.js';
    s.onload = good;
    s.onerror = () => { smAsked = null; s.remove(); bad(new Error('no answer')); };
    document.head.append(s);
  });
  return smAsked;
}
async function smRead(path) {
  const s = await api('/ops/api/' + path);
  if (s.state !== 'ok') throw new Error(s.error || s.setup || 'no answer');
  return s.data;
}
/** Where the draft is that becomes the approved flow (apps/web/worker/flowLaunches.ts), after what the person did. */
async function smFlow(does) {
  if (!does) return (await api('/ops/api/mapflow')).launch;
  const t = await token();
  if (!t) { showSignIn(); throw new Error('Your sign-in ended. Sign in again.'); }
  const res = await fetch('/ops/api/mapflow', { method: 'POST', headers: { authorization: 'Bearer ' + t, 'content-type': 'application/json' }, body: JSON.stringify(does) })
    .catch(() => { throw new Error('This did not reach the dashboard. Look at your connection, then try it again.'); });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'It did not work (' + res.status + ').');
  return body.launch;
}
const smHost = {
  load: (fresh) => smRead('stagemap' + (fresh ? '?fresh=1' : '')),
  issues: async () => (await smRead('issues')).issues.map((i) => ({ n: i.number, title: i.title, state: i.state, changed: Date.parse(i.updatedAt) / 1000 })),
  issueWay: (n) => smRead('issueway?issue=' + n),
  shared: {
    list: () => api('/ops/api/mapdrafts'),
    versions: (id) => api('/ops/api/mapdrafts/' + encodeURIComponent(id)),
    save: async (draft, version, after) => (await post(smSave(draft, version, after))).result,
    remove: async (id) => { await post({ kind: 'map-remove', draft: id }); }
  },
  chat: async (question, on, signal) => {
    const fault = (text) => Object.assign(new StageMap.ChatError(text), { final: true });
    let id = '';
    const send = async (method, query, body) => {
      const t = await token();
      if (!t) { showSignIn(); throw fault('Your sign-in ended. Sign in again.'); }
      return fetch('/ops/api/mapchat' + query, { method, headers: { authorization: 'Bearer ' + t, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body } : {}), signal: method === 'DELETE' ? undefined : signal });
    };
    const open = async (from) => {
      if (signal.aborted) throw fault('Stopped.');
      // Before the page has the question's number, a second try could ask it twice: then the first fault ends it.
      const res = id ? await send('GET', '?id=' + id + '&from=' + from) : await send('POST', '', JSON.stringify(question)).catch((e) => { throw signal.aborted || e.final ? e : fault('Your question did not reach the dashboard. Look at your connection, then send it again.'); });
      if (!res.ok) { const b = await res.json().catch(() => ({})); throw fault(b.error || 'Claude did not answer (' + res.status + ').'); }
      id = id || res.headers.get('x-question') || '';
      return res.body;
    };
    const stop = () => { if (id) send('DELETE', '?id=' + id).catch(() => {}); };
    signal.addEventListener('abort', stop);
    try { await smAnswer(open, on, fault, (ms) => new Promise((go) => setTimeout(go, ms))); } finally { signal.removeEventListener('abort', stop); }
    if (signal.aborted) throw fault('Stopped.');
  },
  work: {
    css: WORK_CSS,
    html: (w) => '<div class="ilive" role="status">' + workGot(w.got || 'Sent', new Date(w.sentAt).toISOString()) +
      workSteps(w.steps.map((s) => ({ words: s.words, state: s.state, now: s.now, startedAt: s.from && new Date(s.from).toISOString(), endedAt: s.to && new Date(s.to).toISOString() }))) +
      workWait(new Date(w.sentAt).toISOString(), w.usual) + '</div>',
    tick: workClock
  },
  team: {
    send: async (ask) => {
      const now = Date.now(), body = await post({ kind: 'team-ask', title: ask.title, text: ask.text }), key = 'issue:' + body.result;
      markStart(key, body.run);
      SENDS.set(key, { key: key, text: ask.text, at: now, state: 'sent' });
      liveSoon();
      reread(['ops', 'issues']);
      return { issue: Number(body.result.slice(4)), at: new Date(now).toISOString() };
    },
    status: smTeamStatus
  },
  flow: {
    read: () => smFlow(null),
    check: (question) => smFlow({ do: 'check', question: question }),
    approve: (id, sha) => smFlow({ do: 'approve', id: id, sha: sha }),
    stop: (id) => smFlow({ do: 'stop', id: id })
  },
  pullLink: (pr) => PR_URL + pr,
  threadLink: (message) => 'https://claude.ai/code?repositories=genesis-ai-dev/langquest-next&prompt=' + encodeURIComponent(message),
  issueLink: (n) => '#g/issues/LAN-' + n,
  // Run now, the last 14 days and the pictures of the videos' problems (pageStageVideos.ts).
  videos: svHost,
  // The video's own window (pageVideoStages.ts vsWindow), over the map.
  openVideo: (id) => { if (!VIDEOS || !VIDEOS.stages) return false; lnOpen('vsvideo', id); return true; },
  lookNow: async () => { await post({ kind: 'tutorial-start', what: 'stuck' }); },
  nextRun: (stage, now) => stNext(stage, now)
};
/** The videos were read again: the map has their buttons and pictures. */
function stagesVideos() { if (smOn && !$('stagesv').hidden) smOn.videos(); }
/** The map, and with #stages/<id> one stage or area of it. */
function stagesRoute(v) {
  const box = $('stagesv');
  box.hidden = v.name !== 'stages';
  if (box.hidden) return;
  const go = () => { smOn.shown(); smOn.videos(); if (v.at) smOn.goTo(v.at); };
  if (smOn) { requestAnimationFrame(go); return; }
  if (smAsked) return;
  box.innerHTML = skel('lines');
  smScript().then(() => { box.innerHTML = ''; const el = document.createElement('div'); el.id = 'stages-map'; box.append(el); smOn = StageMap.mount(el, smHost); if (view().at) smOn.goTo(view().at); })
    .catch((err) => { box.innerHTML = '<p class="notice red">The map did not load (' + esc(err.message) + '). Load the page again.</p>'; });
}
/** Refresh reads the numbers again while the map shows; on its own the map reads them every five minutes. */
function stagesLoad(fresh) { return fresh && smOn && !$('stagesv').hidden ? smOn.refresh(true) : Promise.resolve(); }
`;
