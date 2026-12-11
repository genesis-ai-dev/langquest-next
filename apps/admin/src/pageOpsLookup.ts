/**
 * One install's diagnostics, readable, and one organization at /ops-dashboard/org/<id>. Browser code, the last of
 * the operations parts (pageOps.ts OPS_SCRIPT).
 */
export const OPS_LOOKUP_SCRIPT = String.raw`
// ---- one install's diagnostics, readable --------------------------------------------------
const pairs = (o) => Object.entries(o || {}).map(([k, v]) => '<span class="nowrap">' + esc(k === 'ms' ? 'took' : k) + ' <b>' + esc(typeof v === 'number' && /ms$/i.test(k) ? ms(v) : v) + '</b></span>').join(' · ');
function installView(result) {
  const c = result.context || {};
  const rows = result.timeline || [];
  const errors = rows.filter((x) => x.kind === 'error').length;
  const failedSyncs = rows.filter((x) => x.kind === 'sync' && x.t && x.t.outcome === 'error').length;
  const bad = (x) => x.kind === 'error' || (x.t && (x.t.outcome === 'error' || x.t.fatal === 'yes'));
  return '<p class="muted">' + esc([c.os, c.osVersion, c.model, c.appVersion && 'app ' + c.appVersion, c.channel, c.runtimeVersion && 'runtime ' + c.runtimeVersion].filter(Boolean).join(' · ')) + '</p>' +
    '<div class="stats">' + stat(num(rows.length), 'records, last 3 days') + stat(num(errors), 'errors', errors ? 'bad' : '', 'last 3 days') + stat(num(failedSyncs), 'syncs that failed', failedSyncs ? 'warn' : '', 'last 3 days') +
    stat(rows[0] ? ago(rows[0].at) : '–', 'last heard from') + '</div>' +
    '<h3>Last 3 days, newest first</h3>' + table([
      { h: 'When', v: (x) => '<span class="nowrap">' + esc(new Date(x.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })) + '</span>' },
      { h: 'Record', v: (x) => '<span class="tag' + (bad(x) ? ' bad' : '') + '">' + esc(x.kind) + '</span>' + (x.stream_id ? '<br><small>' + short(x.stream_id) + '</small>' : '') },
      { h: 'What happened', v: (x) => pairs(x.t) || '–' },
      { h: 'Measured', v: (x) => '<small>' + (pairs(x.n) || '–') + '</small>' }
    ], rows);
}

/** Under a feedback item: the diagnostics its phone sent in the last 3 days, opened and closed in place. */
async function toggleDiag(button) {
  const box = $('diag-' + button.dataset.fbId);
  if (!box.hidden) { box.hidden = true; button.textContent = "Show this phone's diagnostics"; return; }
  box.hidden = false; button.textContent = "Hide this phone's diagnostics";
  box.innerHTML = skel('lines');
  try {
    const r = await api('/ops/api/lookup?q=' + encodeURIComponent(button.dataset.install));
    box.innerHTML = r.kind === 'install' ? installView(r.result)
      : '<p class="muted">This phone sent no diagnostics in the last 3 days: it may be offline, or have Send diagnostics turned off in Settings.</p>';
    annotate(box);
  } catch (err) { box.innerHTML = '<p class="bad">' + esc(err.message) + '</p>'; }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-install]');
  if (b) toggleDiag(b);
});

function renderPerson(r) {
  if (!r) return '<p class="muted">No account has that email.</p>';
  return '<p>Profile <code>' + esc(r.profileId) + '</code></p>' + table([
    { h: 'Install', v: (i) => installLink(i.install) }, { h: 'Heard from', v: (i) => when(i.lastSeen) }, { h: 'Runs', v: (i) => '<small>' + esc([i.os, i.channel, i.runtime].filter(Boolean).join(' · ')) + '</small>' }
  ], r.installs || []);
}

// ---- one organization, at /ops-dashboard/org/<id> --------------------------------------------
async function openOrg(id, push) {
  if (push) history.pushState({ org: id }, '', '/ops-dashboard/org/' + encodeURIComponent(id));
  const box = $('org'); box.hidden = false;
  box.innerHTML = '<div class="head"><h2>Organization</h2><button type="button" id="org-close">Close</button></div>' + skel('lines');
  $('org-close').onclick = closeOrg;
  box.scrollIntoView({ block: 'start' });
  try {
    const s = await api('/ops/api/org/' + encodeURIComponent(id));
    let h = '<div class="head"><div><h2>' + esc((s.data && s.data.name) || id) + '</h2><div class="src"><code>' + esc(id) + '</code></div></div><button type="button" id="org-close">Close</button></div>';
    if (s.state !== 'ok') h += '<p class="' + (s.state === 'error' ? 'bad' : 'muted') + '">' + esc(s.error || s.setup) + '</p>';
    else {
      const o = s.data;
      h += '<div class="stats">' + stat(num(o.pendingRequests), 'join requests waiting', '', NOW) + stat(num(o.openReports), 'open reports', o.openReports ? 'warn' : '', NOW) + stat(num(o.syncErrors.length), 'installs with sync errors', '', LAST_WEEK) + '</div>' +
        '<h3>Members by role</h3>' + table([{ h: 'Role', v: (m) => esc(m.role) }, { h: 'Members', n: true, v: (m) => num(m.n) }], o.membersByRole) +
        '<h3>Languages</h3>' + table([{ h: 'Language', v: (l) => esc(l.name || l.languageId) }, { h: 'Events', n: true, v: (l) => num(l.events) }, { h: 'Projected', n: true, v: (l) => num(l.projectedSeq) + ' · ' + when(l.projectedAt) }, { h: 'Snapshot', n: true, v: (l) => num(l.snapshotSeq) + ' · ' + when(l.snapshotAt) }], o.languages) +
        '<h3>Installs whose syncs failed this week</h3>' + table([{ h: 'Install', v: (i) => installLink(i.install) }, { h: 'Failures', n: true, v: (i) => num(i.n) }, { h: 'Last', v: (i) => '<code>' + esc(i.lastCode) + '</code> ' + when(i.lastAt) }], o.syncErrors) +
        '<h3>Inbox</h3><pre>' + esc(JSON.stringify(o.inbox, null, 2)) + '</pre>' +
        '<p class="muted">Open it in the app as a Global Viewer to see its work.</p>';
    }
    box.innerHTML = h;
    annotate(box);
    $('org-close').onclick = closeOrg;
  } catch (err) { box.innerHTML = '<p class="bad">' + esc(err.message) + '</p>'; }
}
function closeOrg() {
  $('org').hidden = true;
  if (location.pathname !== '/ops-dashboard') history.pushState({}, '', '/ops-dashboard');
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-org]');
  if (b) { e.preventDefault(); openOrg(b.dataset.org, true); }
});
window.addEventListener('popstate', () => {
  const m = /^\/ops-dashboard\/org\/([^/]+)$/.exec(location.pathname);
  if (m) openOrg(decodeURIComponent(m[1]), false); else $('org').hidden = true;
});
`;
