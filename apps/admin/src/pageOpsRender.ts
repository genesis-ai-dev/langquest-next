/**
 * The operations parts' renderers (pageOps.ts GROUPS), added to the page's RENDER (pageRender.ts), and the small
 * helpers they share: links to an organization, an install and an account, shares, hours and ages. Browser code.
 */
import { EMAIL_KINDS } from '../../../server/teamEmails';

export const OPS_RENDER_SCRIPT = String.raw`
/** The kinds of email the team can get, one checkmark each (server/teamEmails.ts). */
const EMAIL_KINDS = ${JSON.stringify(EMAIL_KINDS)};
const emailKind = (id) => (EMAIL_KINDS.find((k) => k.id === id) || { label: id }).label;
const orgLink = (id, name) => '<button class="link" data-org="' + esc(id) + '">' + esc(name || String(id).slice(0, 8)) + '</button>';
const installLink = (id) => id ? '<button class="link" data-q="' + esc(id) + '"><code>' + esc(String(id).slice(0, 8)) + '</code></button>' : '–';
/** Quiet installs by account (decisions.md 162): which accounts the warning counts, and the ones a person marked not an issue. */
function silentPhones(q) {
  if (!q) return '<p class="muted">Could not read them (the database lacks diag.ops_quiet_accounts).</p>';
  const devices = (a) => Object.entries(a.devices || {}).sort((x, y) => y[1] - x[1]).map(([k, n]) => num(n) + ' ' + esc(k)).join(', ');
  let h = '<p>' + num(q.count) + ' sent no diagnostics for 3 days while their work still arrives and another device of the same person reports.' +
    (q.markedCount ? ' ' + num(q.markedCount) + ' more on accounts marked not an issue.' : '') + '</p>';
  if (q.accounts.length) {
    h += table([
      { h: 'Account', v: (a) => accountLink(a.profile) }, { h: 'Quiet', n: true, v: (a) => num(a.quiet) }, { h: 'Reporting', n: true, v: (a) => num(a.reporting) },
      { h: 'Quiet devices', v: devices }, { h: 'Last heard', v: (a) => ageOf(a.lastSeen) },
      { h: '', v: (a) => '<button type="button" data-quiet="' + esc(a.profile) + '" data-ok="yes">Not an issue</button>' }
    ], q.accounts);
  }
  if (q.marked.length) {
    h += '<details><summary>Marked not an issue (' + num(q.marked.length) + ')</summary>' + table([
      { h: 'Account', v: (a) => accountLink(a.profile) }, { h: 'Quiet', n: true, v: (a) => num(a.quiet) },
      { h: 'Marked by', v: (a) => short(a.by) }, { h: 'When', v: (a) => when(a.at) },
      { h: '', v: (a) => '<button type="button" data-quiet="' + esc(a.profile) + '" data-ok="no">Undo</button>' }
    ], q.marked) + '</details>';
  }
  return h;
}
const accountLink = (id) => '<button class="link" data-q="' + esc(id) + '"><code>' + esc(id) + '</code></button>';
const share = (a, b) => b ? ((a / b) * 100).toFixed(1) + '%' : '–';
const hours = (msv) => msv === null || msv === undefined ? '–' : ms(Number(msv));
// What rooms that stayed on battery used of it (2026-11-30, docs/decisions/2026-11-30-share-nearby-records-the-battery.md): the
// percent over the time on battery, and an hour once ten minutes are summed, since one run's whole percents say little.
const batteryLine = (what, r) => {
  const sec = Number(r.batterySec || 0);
  const used = Number(r.batteryUsed || 0);
  const power = r.plugged ? ' ' + num(r.plugged) + ' on power at the start or end.' : '';
  if (!sec) return what + ': no run stayed on battery.' + power;
  const rate = sec >= 600 ? ', about ' + (Math.round((used / sec) * 36000) / 10).toFixed(1) + '% an hour' : '';
  return what + ': ' + num(used) + '% over ' + num(Math.round(sec / 60)) + ' min on battery in ' + num(r.onBattery) + ' runs' + rate + '.' + power;
};
const ageOf = (iso) => iso ? ago(iso) : '–';
/** An app language's name in English ('zh-Hans', Simplified Chinese), from the browser. */
// Intl names tl Filipino; the team and the app call it Tagalog.
const languageName = (code) => { if (code === 'tl') return 'Tagalog'; try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code; } catch { return code; } };

/**
 * The line of all chapters timed since the verse timings run began (Caleb 2026-12-21): diag.ops_timings' chapters of
 * each hour, added up hour by hour from 'before'. The line is flat where the run stopped. Pointing at a day gives its
 * numbers. SVG with classes only: the page's policy allows no style attribute (admin.test.ts).
 */
function timingsLine(d) {
  const HR = 3600000, now = Date.now();
  const hrs = (d.hours || []).map((x) => ({ t: Date.parse(x.at), n: Number(x.n) || 0 })).filter((x) => isFinite(x.t)).sort((a, b) => a.t - b.t);
  if (!hrs.length) return '';
  const t0 = hrs[0].t, last = Math.max(hrs[hrs.length - 1].t, Math.floor(now / HR) * HR);
  const by = new Map(hrs.map((x) => [x.t, x.n]));
  let sum = Number(d.before) || 0;
  const pts = [{ t: t0, v: sum }];
  for (let t = t0; t <= last; t += HR) { sum += by.get(t) || 0; pts.push({ t: Math.max(t + 1, Math.min(t + HR, now)), v: sum }); }
  const tEnd = pts[pts.length - 1].t, total = sum;
  const W = 1000, H = 250, L = 64, R = 24, T = 14, B = 34;
  const raw = Math.max(1, total) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((k) => k >= raw) || mag * 10;
  const top = Math.max(step, Math.ceil(total * 1.08 / step) * step);
  const x = (t) => (L + (t - t0) / Math.max(1, tEnd - t0) * (W - L - R)).toFixed(1);
  const y = (v) => (T + (1 - v / top) * (H - T - B)).toFixed(1);
  let g = '';
  for (let v = 0; v <= top; v += step) g += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text class="yl" x="' + (L - 8) + '" y="' + (Number(y(v)) + 4) + '">' + num(v) + '</text>';
  // A mark and a name at each day's start (the browser's clock), fewer when the run is long.
  const first = new Date(t0); first.setHours(0, 0, 0, 0);
  const days = [];
  for (let a = new Date(first); a.getTime() < tEnd; a.setDate(a.getDate() + 1)) days.push(a.getTime());
  const every = Math.max(1, Math.ceil(days.length / 12));
  const dayName = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  days.forEach((a, i) => {
    if (a < t0 || i % every) return;
    g += '<line class="tick" x1="' + x(a) + '" x2="' + x(a) + '" y1="' + (H - B) + '" y2="' + (H - B + 5) + '"/><text class="xl" x="' + x(a) + '" y="' + (H - 12) + '">' + esc(dayName(a)) + '</text>';
  });
  const line = pts.map((p) => x(p.t) + ',' + y(p.v)).join(' ');
  const area = '<path class="area" d="M' + x(t0) + ',' + y(0) + ' L' + line.split(' ').join(' L') + ' L' + x(tEnd) + ',' + y(0) + ' Z"/>';
  // Each day, a box to point at: the chapters of that day and all chapters at its end.
  const hits = days.map((a) => {
    const b = new Date(a); b.setDate(b.getDate() + 1);
    const s = Math.max(a, t0), e = Math.min(b.getTime(), tEnd);
    if (e <= s) return '';
    let inDay = 0, upTo = Number(d.before) || 0;
    for (const h of hrs) { if (h.t < b.getTime()) upTo += h.n; if (h.t >= a && h.t < b.getTime()) inDay += h.n; }
    return '<rect class="hit" x="' + x(s) + '" y="' + T + '" width="' + Math.max(1, Number(x(e)) - Number(x(s))).toFixed(1) + '" height="' + (H - T - B) + '"><title>' +
      esc(dayName(a)) + ': ' + num(inDay) + ' chapters timed on this day, ' + num(upTo) + ' in all at its end</title></rect>';
  }).join('');
  const ex = x(tEnd), ey = y(total);
  return '<h3>All chapters timed since the run started</h3><svg class="tmline" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' +
    esc('Chapters timed over time: ' + num(total) + ' now') + '">' + g + area + '<polyline class="ln" points="' + line + '"/>' + hits +
    '<circle class="end" cx="' + ex + '" cy="' + ey + '" r="5"/><text class="endl" x="' + (Number(ex) - 10) + '" y="' + (Number(ey) - 10) + '">' + num(total) + ' now</text></svg>' +
    '<p class="muted">The line adds the chapters of each hour. A flat part shows a time when no chapter was timed. Point at a day to see its numbers.</p>';
}

Object.assign(RENDER, {
  safety(d) {
    const today = d.rejected[d.rejected.length - 1] || {};
    const arr = d.arrivals[d.arrivals.length - 1] || {};
    const p = d.pipeline;
    let h = '<div class="stats">' + stat(num(today.rejected || 0), 'events refused, latest day', today.rejected ? 'warn' : '') +
      stat(num(today.invalid || 0), 'refused as invalid', today.invalid ? 'bad' : '', today.day ? 'on ' + day(today.day) : 'latest day') +
      stat(hours(arr.p95Ms), 'p95 upload delay', '', arr.day ? 'on ' + day(arr.day) : 'not sampled yet') +
      stat(num(arr.futureStamped || 0), 'stamped ahead of the clock', arr.futureStamped ? 'warn' : '', arr.day ? 'on ' + day(arr.day) : 'not sampled yet') +
      (p ? stat(num(p.lagging), 'languages behind the pass', p.lag.some((l) => l.left) ? 'warn' : '', NOW) + stat(num(p.snapshots.overdue), 'snapshots overdue', p.snapshots.overdue ? 'warn' : '', NOW) : '') + '</div>';
    h += '<h3>Refused work, by reason</h3>' + table([
      { h: 'Day', v: (r) => esc(r.day) }, { h: 'Events', n: true, v: (r) => num(r.rejected) }, { h: 'Installs', n: true, v: (r) => num(r.installs) },
      { h: 'Invalid', n: true, v: (r) => '<span class="' + (r.invalid ? 'bad' : '') + '">' + num(r.invalid) + '</span>' },
      { h: 'Not member', n: true, v: (r) => num(r.notMember) }, { h: 'Not allowed', n: true, v: (r) => num(r.notAllowed) },
      { h: 'Clock ahead', n: true, v: (r) => num(r.clockAhead) }, { h: 'Other', n: true, v: (r) => num(r.other) + num(r.notListed) }
    ], d.rejected.slice().reverse());
    h += '<h3>What arrived (the projection pass\'s sample)</h3>' + table([
      { h: 'Day', v: (r) => esc(r.day) }, { h: 'New events', n: true, v: (r) => num(r.newEvents) }, { h: 'Sampled', n: true, v: (r) => num(r.sampled) },
      { h: 'Delay p50', n: true, v: (r) => hours(r.p50Ms) }, { h: 'p95', n: true, v: (r) => hours(r.p95Ms) }, { h: 'Longest', n: true, v: (r) => hours(r.maxMs) },
      { h: 'Ahead of clock', n: true, v: (r) => num(r.futureStamped) + (r.futureInstalls ? ' <small>(' + num(r.futureInstalls) + ' installs)</small>' : '') }
    ], d.arrivals.slice().reverse());
    h += '<h3>Fold canary (nightly)</h3>' + table([
      { h: 'When', v: (c) => when(c.at) }, { h: 'Outcome', v: (c) => '<span class="' + (c.outcome === 'error' ? 'bad' : c.outcome === 'partial' ? 'warn' : 'good') + '">' + esc(c.outcome) + '</span>' },
      { h: 'Languages', n: true, v: (c) => num(c.languages) }, { h: 'Mismatched', n: true, v: (c) => '<span class="' + (c.mismatched ? 'bad' : '') + '">' + num(c.mismatched) + '</span>' },
      { h: 'First mismatch', v: (c) => c.stream ? short(c.stream) + ' in ' + (c.org ? orgLink(c.org) : '?') : '–' }
    ], d.canary);
    if (!p) return h + '<p class="muted">Projection lag and snapshots need migration 20261023100000_ops_dashboard.sql.</p>';
    h += '<h3>Furthest behind the projection pass</h3>' + table([
      { h: 'Language', v: (l) => esc(l.name || l.languageId) + ' <small>' + orgLink(l.orgId, 'org') + '</small>' },
      { h: 'Behind', n: true, v: (l) => num(l.behind) }, { h: 'Head', n: true, v: (l) => num(l.head) }, { h: 'Projected', v: (l) => when(l.projectedAt) },
      { h: 'Waiting since', v: (l) => l.waitingSince ? when(l.waitingSince) : '–' },
      { h: 'Passes since', n: true, v: (l) => '<span class="' + (l.left ? 'warn' : '') + '">' + num(l.passesSince) + '</span>' }
    ], p.lag);
    h += '<h3>Snapshots</h3><p>' + num(p.snapshots.overdue) + ' overdue (decision 88) · ' + num(p.snapshots.oldReducer) + ' on an older reducer · ' + num(p.snapshots.noCut) + ' not cut by passage yet</p>' +
      table([{ h: 'Language', v: (l) => esc(l.name || l.languageId) + ' <small>' + orgLink(l.orgId, 'org') + '</small>' }, { h: 'Events past it', n: true, v: (l) => num(l.behind) }, { h: 'Age', n: true, v: (l) => l.ageMinutes === null ? '–' : ms(l.ageMinutes * 60000) }], p.snapshots.worst);
    if (d.copies) {
      h += '<h3>Snapshot copies</h3><p>' + num(d.copies.total.snapshots) + ' copies of ' + num(d.copies.total.languages) + ' languages on ' + num(d.copies.total.versions) + ' reducer versions, ' + num(d.copies.total.pieces) + ' pieces, ' + bytes(d.copies.total.chars) + ' before compression</p>' + table([
        { h: 'Reducer', v: (v) => esc(String(v.reducer)) }, { h: 'Languages', n: true, v: (v) => num(v.languages) }, { h: 'Copies', n: true, v: (v) => num(v.snapshots) },
        { h: 'Pieces', n: true, v: (v) => num(v.pieces) }, { h: 'Size', n: true, v: (v) => bytes(v.chars) }, { h: 'Newest', v: (v) => when(v.newestAt) }, { h: 'Oldest', v: (v) => when(v.oldestAt) }
      ], d.copies.byVersion) +
      '<h3>Languages with the most copies</h3>' + table([
        { h: 'Language', v: (l) => esc(l.name || l.languageId) + ' <small>' + orgLink(l.orgId, 'org') + '</small>' }, { h: 'Copies', n: true, v: (l) => num(l.snapshots) },
        { h: 'Per reducer', v: (l) => l.perVersion.map((p) => esc(String(p.reducer)) + ': ' + num(p.snapshots)).join(' · ') }, { h: 'Size', n: true, v: (l) => bytes(l.chars) }
      ], d.copies.languages);
    }
    h += '<h3>Largest languages</h3>' + table([
      { h: 'Language', v: (l) => esc(l.name || l.languageId) + ' <small>' + orgLink(l.orgId, 'org') + '</small>' }, { h: 'Events', n: true, v: (l) => num(l.events) }, { h: 'Snapshot', n: true, v: (l) => bytes(l.snapshotBytes) }
    ], p.largest);
    return h;
  },
  fleet(d) {
    let h = '<h3>Phones by build</h3>' + table([
      { h: 'Platform', v: (b) => esc(b.platform) }, { h: 'Version', v: (b) => '<code>' + esc(b.version) + '</code>' }, { h: 'Reducer', v: (b) => esc(b.reducers || '–') },
      { h: 'Last day', n: true, v: (b) => num(b.day) }, { h: 'Last 7 days', n: true, v: (b) => num(b.week) }, { h: 'Last 14 days', n: true, v: (b) => num(b.fortnight) }
    ], d.builds || []);
    h += '<h3>Updates in the field, 14 days</h3>' + table([
      { h: 'Update', v: (u) => '<code>' + esc(u.update) + '</code>' }, { h: 'Channel', v: (u) => esc(u.channel || '–') }, { h: 'Runtime', v: (u) => '<small>' + esc(u.runtime || '–') + '</small>' },
      { h: 'Installs', n: true, v: (u) => num(u.installs) }, { h: 'Crashed', n: true, v: (u) => '<span class="' + (u.crashed ? 'warn' : '') + '">' + num(u.crashed) + '</span>' },
      { h: 'Crash-free', n: true, v: (u) => share(u.installs - u.crashed, u.installs) }, { h: 'First seen', v: (u) => when(u.firstSeen) }
    ], d.updates);
    if (d.floors && d.floors.length) h += '<h3>Lowest version that may sync</h3>' + table([
      { h: 'Platform', v: (f) => esc(f.platform) }, { h: 'Now', v: (f) => '<code>' + esc(f.minVersion) + '</code>' },
      { h: 'Next', v: (f) => f.nextMinVersion ? '<code>' + esc(f.nextMinVersion) + '</code>' : '–' }, { h: 'From', v: (f) => f.nextMinAt ? esc(String(f.nextMinAt).slice(0, 10)) : '–' },
      { h: 'Waits at', v: (f) => f.heldBy ? '<code>' + esc(f.heldBy) + '</code> <span class="warn">needs ' + esc(f.heldOs || '?') + '</span>' : '–' }
    ], d.floors);
    h += '<h3>Reducer and protocol, installs this week</h3>' + table([{ h: 'Reducer', v: (v) => esc(v.reducer || '?') }, { h: 'Protocol', v: (v) => esc(v.protocol || '?') }, { h: 'Installs', n: true, v: (v) => num(v.installs) }], d.versions);
    h += '<h3>Browsers by web commit, this week</h3>' + table([{ h: 'Commit', v: (w) => '<code>' + esc(String(w.commit || '?').slice(0, 8)) + '</code>' }, { h: 'Installs', n: true, v: (w) => num(w.installs) }], d.web);
    h += '<h3>Time to a usable Map</h3><p class="muted">open: a language\'s first full download, without the wait for a connection; fill: a big language, until its Map shows.</p>' + table([
      { h: 'Day', v: (r) => esc(r.day) }, { h: 'Kind', v: (r) => esc(r.kind) }, { h: 'Count', n: true, v: (r) => num(r.count) }, { h: 'p50', n: true, v: (r) => hours(r.p50Ms) }, { h: 'p95', n: true, v: (r) => hours(r.p95Ms) },
      { h: 'Waited', n: true, v: (r) => r.kind === 'open' && r.waited !== null && r.waited !== undefined ? num(r.waited) : '–' }, { h: 'Longest wait', n: true, v: (r) => hours(r.waitMaxMs) }
    ], d.toMap.slice().reverse().slice(0, 14));
    h += '<h3>First downloads that fell back or started over</h3>' + table([
      { h: 'Day', v: (r) => esc(r.day) },
      { h: 'What went wrong', v: (r) => (r.what === 'fallback' ? 'Took the whole snapshot' : r.what === 'restart' ? 'Started over' : 'No snapshot for reducer') + ' <code>' + esc(r.reason) + '</code>' },
      { h: 'Count', n: true, v: (r) => num(r.count) }, { h: 'Installs', n: true, v: (r) => num(r.installs) }
    ], (d.firstDownloads || []).slice(0, 20));
    h += '<h3>Stuck phones</h3>' + table([
      { h: 'Install', v: (s) => installLink(s.install) }, { h: 'Unsent for', n: true, v: (s) => s.unsentMin ? ms(s.unsentMin * 60000) : '–' },
      { h: 'Download stuck', n: true, v: (s) => s.stuckMin ? ms(s.stuckMin * 60000) : '–' }, { h: 'Free', n: true, v: (s) => s.freeMb === null ? '–' : num(s.freeMb) + ' MB' },
      { h: 'Lost', n: true, v: (s) => '<span class="' + (s.lostRecordings ? 'bad' : '') + '">' + num(s.lostFiles || 0) + (s.lostRecordings ? ' (' + num(s.lostRecordings) + ' rec.)' : '') + '</span>' },
      { h: 'Reported', v: (s) => when(s.at) }
    ], d.stuck);
    return h + '<h3>Silent phones</h3>' + silentPhones(d.quiet);
  },
  pipeline(d) {
    // Each store build sits in the stage it is in now, an arrow to the next; inside it, the over-the-air updates it takes.
    const PHONES = { ios: 'iPhones', android: 'Android phones' };
    // A pull request shows in each build that has it: from main in the newer build, and as a copy in an older
    // build through its release branch (decisions.md 155), first as a copy that waits, then as the update it sent.
    // A copy that catches a build up on several shows each, the first few, then how many more.
    const CAUGHT_UP = 3;
    const update = (u, platform) => {
      const phones = u.phones ? ' · ' + num(u.phones.on) + ' of ' + num(u.phones.of) + ' ' + PHONES[platform] + ' run it' : '';
      // Plain words for an admin who follows a fix to the phones (LAN-564): "pull request", never "PR", and a copy
      // that waits says first that no phone has it yet.
      const how = u.waiting ? 'Not on phones yet: copy pull request ' + u.copy + ' ' + u.waiting + ' · ' : u.copy ? 'copied by pull request ' + u.copy + ' · ' : '';
      const small = esc(how) + esc(ago(u.at)) + esc(phones);
      const cls = 'pu' + (u.waiting ? ' pend' : '') + (u.needsPerson ? ' stuck' : '') + (u.copy ? ' cp' : '');
      const link = (n, name, body) => '<a class="' + cls + '" href="https://github.com/' + esc(d.repo) + '/pull/' + encodeURIComponent(n) + '" target="_blank" rel="noopener" title="' + esc(name) + '">' + body + '</a>';
      if (u.rollBack || (!u.pr && !u.copy)) {
        // An update with no pull request is named by when EAS sent it, not by its id.
        const name = u.rollBack ? 'Back to the build\'s own code' : 'Update of ' + new Date(u.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        return '<div class="' + cls + '" title="' + esc(name) + '"><b>' + esc(name) + '</b><small>' + small + '</small></div>';
      }
      if (!u.pr) { const name = 'Copy pull request ' + u.copy + (u.title ? ' · ' + u.title : ''); return link(u.copy, name, '<b>' + esc(name) + '</b><small>' + small + '</small>'); }
      const prs = [{ pr: u.pr, title: u.title }].concat(u.also || []);
      const shown = prs.slice(0, prs.length > CAUGHT_UP + 1 ? CAUGHT_UP : prs.length);
      const more = prs.length - shown.length + (u.more || 0);
      const moreName = num(more) + ' more ' + (more === 1 ? 'pull request' : 'pull requests') + ' in copy pull request ' + u.copy;
      return shown.map((p) => { const name = 'Pull request ' + p.pr + (p.title ? ' · ' + p.title : ''); return link(p.pr, name, '<b>' + esc(name) + '</b><small>' + small + '</small>'); }).join('') +
        (more ? link(u.copy, moreName, '<b>' + esc(moreName) + '</b><small>' + small + '</small>') : '');
    };
    const card = (c, platform) => '<div class="pc ' + esc(c.tone) + '" data-card="' + esc(storeCardId(platform, c.title)) + '"><b>' + esc(c.title) + '</b>' + (c.version ? ' <small>' + esc(c.version) + '</small>' : '') +
      '<span>' + esc(c.state) + '</span>' + (c.at ? '<small>' + when(c.at) + '</small>' : '') +
      (c.updates.length ? '<div class="pus"><div class="puh">Over-the-air updates</div>' + c.updates.map((u) => update(u, platform)).join('') + '</div>' : '') + '</div>';
    const arrow = '<div class="pa" aria-hidden="true"></div>';
    const lane = (l) => '<div class="lane"><h3>' + esc(l.title) + '</h3><div class="flow">' + l.stages.map((s, i) => (i ? arrow : '') +
      '<div class="stage"><div class="st" data-help-key="' + esc(s.title) + '">' + esc(s.title) + '</div>' +
      (s.cards.length ? s.cards.map((c) => card(c, l.id)).join('') : '<div class="pc none">' + esc(s.unseen || 'none') + '</div>') + '</div>').join('') + '</div>' +
      l.notes.map((n) => '<p class="muted">' + esc(n) + '</p>').join('') + '</div>';
    return '<div class="legend"><span class="pc busy">on its way</span><span class="pc wait">waiting</span><span class="pc bad">needs a person</span><span class="pc live">what people get</span></div>' +
      d.lanes.map(lane).join('') +
      '<p class="muted"><small>Phones: active in the last ' + num(d.activeDays) + ' days, with diagnostics on.</small></p>';
  },
  adoption(d) {
    // Each row: one channel, platform and runtime the phones run. Newest is what EAS published last for exactly that.
    const cell = (n, of, tone) => num(n) + (of ? ' <small class="' + (tone || '') + '">' + share(n, of) + '</small>' : '');
    return table([
      { h: 'Channel', v: (r) => esc(r.channel) + ' <small>' + esc(r.platform) + '</small>' },
      { h: 'Runtime', v: (r) => '<code title="' + esc(r.runtime) + '">' + esc(String(r.runtime).slice(0, 8)) + '</code>' },
      { h: 'Newest update', v: (r) => r.newest ? '<code title="' + esc(r.newest.id) + '">' + esc(r.newest.id.slice(0, 8)) + '</code>' + (r.newest.rollBackToEmbedded ? ' <small>roll back to embedded</small>' : '') + '<br><small>' + when(r.newest.at) + '</small>' : '<span class="muted">none published</span>' },
      { h: 'Installs', n: true, v: (r) => num(r.installs) },
      { h: 'On newest', n: true, v: (r) => cell(r.onNewest, r.installs, r.newest && r.onNewest < r.installs / 2 ? 'warn' : 'good') },
      { h: 'Older update', n: true, v: (r) => cell(r.older, r.installs) },
      { h: 'Embedded', n: true, v: (r) => cell(r.embedded, r.installs) }
    ], d.rows) + '<p class="muted">Installs that reported in the last ' + num(d.activeDays) + ' days, by what they ran then; phones with diagnostics off are not counted, and browsers have no updates. A phone takes an update on its next launch after it downloads.</p>';
  },
  releases(d) {
    const m = d.migrations;
    let h = '<div class="stats">' + stat(m.behind === null ? '?' : num(m.behind), 'migrations behind main', m.behind ? 'bad' : '', NOW) + '</div>';
    if (m.error) h += '<p class="muted">' + esc(m.error) + '</p>';
    h += '<h3>Errors phones reported</h3>' + table([{ h: 'Day', v: (r) => esc(r.day) }, { h: 'Errors', n: true, v: (r) => num(r.errors) }, { h: 'Crashes', n: true, v: (r) => '<span class="' + (r.crashes ? 'warn' : '') + '">' + num(r.crashes) + '</span>' }, { h: 'Installs', n: true, v: (r) => num(r.installs) }], d.errorsByDay.slice().reverse());
    h += '<h3>What shipped, 14 days</h3>' + table([{ h: 'When', v: (e) => when(e.at) }, { h: 'What', v: (e) => '<span class="tag">' + esc(e.kind) + '</span> ' + esc(e.text) }], d.timeline.slice(0, 40));
    for (const n of d.notes || []) h += '<p class="muted">' + esc(n) + '</p>';
    return h;
  },
  nearby(d) {
    const s = d.screen || {}, o = d.open || {}, c = d.deliver || {};
    // Sums as numbers (pageBlocks.ts nearbyTotals): num() formats as text, and text added joins.
    const t = nearbyTotals(d);
    const share = (pct) => pct === null ? '–' : pct + '%';
    let h = '<div class="stats">' + stat(num(d.installs), 'phones that used it') +
      stat(num(s.rooms), 'times Share nearby ran', '', 'synced with a teammate in ' + share(t.screenSynced)) +
      stat(num(o.runs), 'times it ran while open', '', 'synced with a teammate in ' + share(t.openSynced)) +
      stat(num(t.finished), 'sessions finished', t.notFinished ? 'warn' : '', num(t.notFinished) + ' did not') +
      stat(num(c.taken), 'carried events the server took', c.refused ? 'warn' : '', num(c.refused) + ' refused') + '</div>';
    // nearby covers sharing while open (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md), and joining offline is
    // set apart (docs/decisions/2026-11-30-joining-offline-is-set-apart-again.md): the view's old open flag is not shown.
    const on = (r) => [r.nearby ? 'nearby' : '', r.join ? (r.nearby ? 'joining offline' : 'joining offline (waits for nearby)') : ''].filter(Boolean).join(', ') || 'off';
    h += '<h3>Organizations with nearby sync</h3>' + table([
      { h: 'Organization', v: (r) => orgLink(r.orgId, r.name) }, { h: 'Turned on', v: (r) => esc(on(r)) },
      { h: 'Phones', n: true, v: (r) => num(r.installs) }, { h: 'Share nearby ran', n: true, v: (r) => num(r.rooms) }, { h: 'Ran while open', n: true, v: (r) => num(r.runs) },
      { h: 'Synced with a teammate', n: true, v: (r) => num(r.met) },
      { h: 'Revoked phones', n: true, v: (r) => '<span class="' + (r.revoked ? 'warn' : '') + '">' + num(r.revoked) + '</span>' },
      { h: 'Last record', v: (r) => r.lastAt ? ago(r.lastAt) : '–' }
    ], d.orgs || []);
    h += '<h3>While LangQuest was open</h3><p>' + num(o.openMin) + ' min on the air, ' + num(o.pauseMin) + ' paused at Up to date, ' + num(o.scanMin) + ' scanning, ' + num(o.syncMin) + ' syncing; ' +
      num(o.events) + ' events and ' + num(o.files) + ' recordings in; ' + num(o.viaDirect) + ' of ' + num(o.done) + ' finished sessions over Wi-Fi Direct.</p>';
    // What sharing cost the battery, on rooms that stayed on battery (docs/decisions/2026-11-30-share-nearby-records-the-battery.md).
    h += '<h3>Battery</h3><p>' + esc(batteryLine('While LangQuest was open', o)) + ' ' + esc(batteryLine('On Share nearby', d.screen || {})) + '</p>';
    const pairs = (m) => Object.entries(m || {}).sort((a, b) => num(b[1]) - num(a[1]));
    const words = { window: 'Past the two weeks', revoked: 'Revoked key', org: 'Another organization', expired: 'Certificate expired', 'pass-expired': 'Newcomer past their 90 days or pass', other: 'Did not check' };
    h += '<h3>Phones turned away, by reason</h3>' + table([{ h: 'Reason', v: (x) => esc(words[x[0]] || x[0]) }, { h: 'Times', n: true, v: (x) => num(x[1]) }], pairs(d.refusals));
    h += '<h3>Sessions that did not finish</h3>' + table([{ h: 'How it ended', v: (x) => '<code>' + esc(x[0]) + '</code>' }, { h: 'Times', n: true, v: (x) => num(x[1]) }], pairs(d.unfinished));
    h += '<h3>Teammates\' work carried to the server</h3><p>' + num(c.times) + ' deliveries from ' + num(c.installs) + ' phones: ' + num(c.taken) + ' of ' + num(c.sent) + ' events new to the server, ' +
      num(c.refused) + ' refused (' + num(c.farAhead) + ' stamped too far ahead, ' + num(c.keyRefused) + ' a revoked key\'s).</p>';
    return h;
  },
  cron(d) {
    return table([
      { h: 'Job', v: (j) => '<b>' + esc(j.jobname) + '</b><br><small>' + esc(j.schedule) + (j.active ? '' : ' · off') + '</small>' },
      { h: 'Last run', v: (j) => when(j.lastRunAt) + '<br><small class="' + (j.lastStatus === 'failed' ? 'bad' : '') + '">' + esc(j.lastStatus || '–') + '</small>' },
      { h: 'Runs 24 h', n: true, v: (j) => num(j.runs24h) }, { h: 'Failed', n: true, v: (j) => '<span class="' + (j.failures24h ? 'bad' : '') + '">' + num(j.failures24h) + '</span>' }
    ], d.jobs);
  },
  dbdetail(d) {
    // Whose each one is (role, client, kind), never its text; background work that always runs is left out of both.
    const who = (a, extra) => a ? [a.role || '?', a.client, a.kind !== 'client backend' ? a.kind : null, extra].filter(Boolean).join(' · ') : '';
    const q = d.longestQuery, x = d.oldestXact;
    const bg = (d.background || []).map((b) => esc(b.kind) + ' ' + num(b.n) + (b.seconds === null ? '' : ', ' + ms(b.seconds * 1000)));
    return '<div class="stats">' +
      stat(d.longestQueryS === null ? '–' : ms(d.longestQueryS * 1000), 'longest query', q && q.waitingOn === 'Lock' ? 'warn' : '', 'running now' + (q ? ' · ' + who(q, q.waitingOn ? 'waiting on ' + q.waitingOn : null) : '')) +
      stat(d.oldestXactS === null ? '–' : ms(d.oldestXactS * 1000), 'oldest transaction', '', 'open now' + (x ? ' · ' + who(x, x.state && x.state !== 'active' ? x.state : null) : '')) + '</div>' +
      (bg.length ? '<p class="muted">Left out as background work that always runs: ' + bg.join(' · ') + '.</p>' : '') +
      '<h3>Largest tables</h3>' + table([{ h: 'Table', v: (t) => '<code>' + esc(t.name) + '</code>' }, { h: 'Size', n: true, v: (t) => bytes(t.bytes) }, { h: 'Rows', n: true, v: (t) => num(t.rows) }, { h: 'Dead', n: true, v: (t) => t.deadRatio === null ? '–' : '<span class="' + (t.deadRatio >= 0.3 ? 'warn' : '') + '">' + (t.deadRatio * 100).toFixed(0) + '%</span>' }], d.tables) +
      '<h3>Largest indexes</h3>' + table([{ h: 'Index', v: (i) => '<code>' + esc(i.name) + '</code>' }, { h: 'Table', v: (i) => '<small>' + esc(i.table) + '</small>' }, { h: 'Size', n: true, v: (i) => bytes(i.bytes) }], d.indexes);
  },
  push(d) {
    const r = d.runs || {};
    return '<div class="stats">' + stat(num(d.pending), 'waiting', d.pending ? 'warn' : '', oldest(d.oldestPendingAt)) + (d.inboxOnly === undefined ? '' : stat(num(d.inboxOnly), 'Inbox only', '', NOW)) +
      stat(num(d.tokens), 'push tokens', '', NOW) + stat(num(d.membersWithoutToken), 'members without a token', '', NOW) + '</div>' +
      '<p class="muted">Push delivery, last 24 h: ' + esc(Object.entries(r).map(([k, v]) => k + ' ' + num(v)).join(' · ') || 'no runs') + '</p>' +
      '<h3>Failures, last 24 h</h3>' + table([{ h: 'Code', v: (e) => '<code>' + esc(e.code) + '</code>' }, { h: 'Count', n: true, v: (e) => num(e.n) }], d.errors24h);
  },
  worker(d) {
    return table([
      { h: 'Route', v: (r) => '<code>' + esc(r.route) + '</code>' }, { h: 'Requests', n: true, v: (r) => num(r.requests) },
      { h: '5xx', n: true, v: (r) => '<span class="' + (r.s5xx ? 'bad' : '') + '">' + num(r.s5xx) + '</span>' }, { h: '429', n: true, v: (r) => '<span class="' + (r.s429 ? 'warn' : '') + '">' + num(r.s429) + '</span>' },
      { h: '<100 ms', n: true, v: (r) => num(r.lt100ms) }, { h: '<1 s', n: true, v: (r) => num(r.lt1s) }, { h: '<10 s', n: true, v: (r) => num(r.lt10s) }, { h: '10 s+', n: true, v: (r) => '<span class="' + (r.over10s ? 'warn' : '') + '">' + num(r.over10s) + '</span>' }
    ], d.routes) + '<p class="muted">Counted by the app Worker\'s isolates (requestTally.ts), each flushing at most once a minute.</p>';
  },
  integrations(d) {
    return '<div class="stats">' + stat(num(d.tokens.total), 'access tokens', '', 'live now') + stat(num(d.deviceGrants.pending), 'device grants waiting', '', NOW) + stat(num(d.webhooks.active), 'webhooks on', '', NOW) +
      stat(num(d.reviewLinks.active), 'review links live', '', NOW) + stat(num(d.api.agentApi + d.api.mcp), 'API calls, 24 h') + '</div>' +
      '<h3>Tokens by scope</h3>' + table([{ h: 'Scope', v: (s) => '<code>' + esc(s.scope) + '</code>' }, { h: 'Tokens', n: true, v: (s) => num(s.n) }], d.tokens.byScope) +
      '<h3>Webhooks switched off</h3>' + table([{ h: 'Why', v: (w) => esc(w.reason || '–') }, { h: 'Count', n: true, v: (w) => num(w.n) }], d.webhooks.disabled) +
      '<p class="muted">Deliveries, last 24 h: ' + esc(Object.entries(d.dispatch || {}).map(([k, v]) => k + ' ' + num(v)).join(' · ') || 'none') + ' · new this week: ' + num(d.tokens.createdWeek) + ' tokens, ' + num(d.deviceGrants.createdWeek) + ' device grants asked (' + num(d.deviceGrants.approvedWeek) + ' approved), ' + num(d.reviewLinks.createdWeek) + ' review links</p>';
  },
  storage(d) {
    const b = d.backups, r = d.r2;
    let h = '<div class="stats">' +
      (b ? stat(b.error ? '?' : b.pitr ? 'on' : 'off', 'point-in-time recovery', b.pitr ? '' : 'warn', NOW) + stat(b.error ? '?' : ageOf(b.latest), 'latest backup') : stat('–', 'backups (needs ADMIN_SUPABASE_TOKEN)')) +
      (r ? stat(r.error ? '?' : num(r.objects), 'R2 objects', '', 'latest daily count') : stat('–', 'R2 (needs ADMIN_CLOUDFLARE_TOKEN)')) + '</div>';
    if (b && b.error) h += '<p class="bad">' + esc(b.error) + '</p>';
    if (r && r.error) h += '<p class="bad">' + esc(r.error) + '</p>';
    const c = d.secondCopy;
    h += c ? '<h3>Second copy at Backblaze</h3><p>' + when(c.at) + ' · ' + esc(num((c.n.there || 0) + (c.n.copied || 0))) + ' of ' + esc(num(c.n.objects)) + ' files have a second copy · ' + esc(num(c.n.read_back)) + ' read back, ' + esc(num(c.n.read_back_bad)) + ' bad</p>'
      : '<p class="notice">R2 holds the only copy of recordings: there is no second copy yet.</p>';
    h += '<h3>Nightly R2 check</h3>' + (d.reconcile ? '<p>' + when(d.reconcile.at) + ' · ' + esc(d.reconcile.outcome) + ' · ' + esc(Object.entries(d.reconcile.n).map(([k, v]) => k + ' ' + num(v)).join(' · ')) + '</p>' : '<p class="muted">Not run yet.</p>');
    h += '<h3>Files lost on phones (decision 92)</h3>' + table([{ h: 'Day', v: (x) => esc(x.day) }, { h: 'Installs', n: true, v: (x) => num(x.installs) }, { h: 'Files', n: true, v: (x) => num(x.files) }], d.lostFiles.slice().reverse());
    return h;
  },
  people(d) {
    let h = '<div class="stats">' + stat(num(d.accounts.total), 'accounts', '', ALL_TIME) + stat(num(d.activeProfiles.day), 'active today', '', LAST_DAY) + stat(num(d.activeProfiles.week), 'active this week', '', LAST_WEEK) +
      stat(num(d.orgs.total), 'organizations', '', ALL_TIME) + stat(num(d.languages.total), 'languages', '', ALL_TIME) +
      stat(num(d.joining.pendingRequests), 'join requests waiting', d.joining.pendingRequests ? 'warn' : '', oldest(d.joining.oldestRequestAt)) +
      stat(num(d.accounts.suspended), 'suspended', '', NOW) + stat(num(d.accounts.managed), 'looked after', '', NOW) + '</div>';
    h += '<h3>Most recently active organizations</h3>' + table([
      { h: 'Organization', v: (o) => orgLink(o.orgId, o.name) }, { h: 'Members', n: true, v: (o) => num(o.members) }, { h: 'Languages', n: true, v: (o) => num(o.languages) },
      { h: 'Events', n: true, v: (o) => num(o.events) }, { h: 'Requests', n: true, v: (o) => num(o.pendingRequests) }, { h: 'Last projected', v: (o) => when(o.lastProjectedAt) }
    ], d.orgs.top || []);
    h += '<h3>By day</h3>' + table([
      { h: 'Day', v: (x) => esc(x.day) }, { h: 'New accounts', n: true, v: (x) => num(x.n) },
      { h: 'Invites issued', n: true, v: (x) => num((d.joining.invitesByDay.find((i) => i.day === x.day) || {}).issued || 0) },
      { h: 'Redeemed', n: true, v: (x) => num((d.joining.invitesByDay.find((i) => i.day === x.day) || {}).redeemed || 0) },
      // A day before the projection pass counted arrivals has no entry: unknown, not none.
      { h: 'Events', n: true, v: (x) => { const e = (d.eventsByDay || []).find((y) => y.day === x.day); return e ? num(e.events) : '–'; } }
    ], d.accounts.newByDay.slice().reverse());
    return h;
  },
  support(d) {
    // What people sent is on User reports, its one home, not counted here too.
    return '<div class="stats">' + stat(num(d.reports.open), 'open reports', d.reports.open ? 'warn' : '', oldest(d.reports.oldestAt, 'none open')) +
      stat(num(d.reports.staffOnly), 'only staff can act on', d.reports.staffOnly ? 'warn' : '', NOW) + stat(num(d.reports.resolvedWeek), 'resolved this week', '', LAST_WEEK) +
      stat(num(d.suspended.total), 'suspended', '', NOW) + '</div>' +
      '<p class="muted">Act on reports with npm run moderation -- --hosted (decision 48).</p>' +
      // An organization's own content for us to bring in (pageContentRequests.ts, docs/own-content.md).
      contentRequestsHtml(d.contentRequests) +
      // What the assistant cost each organization today, and its limit (pageAssistantUse.ts).
      assistantUseHtml(d.assistant) +
      // Blue checks (decisions.md 173): an admin confirmed an address at the domain; staff check the domain is this organization.
      '<h3>Blue check requests</h3>' + (d.verifications === null ? '<p class="muted">Could not read them (the database lacks diag.org_verification_requests).</p>'
        : '<p class="muted">An admin of each confirmed an email address at the domain. Open the website first: is it this organization? npm run org-verification -- list --hosted shows the address.</p>' +
        table([
          { h: 'Organization', v: (v) => esc(v.orgName || v.orgId) + '<br><small>' + short(v.orgId) + '</small>' },
          { h: 'Website', v: (v) => '<a href="https://' + esc(v.domain) + '" target="_blank" rel="noopener noreferrer">' + esc(v.domain) + '</a>' + (v.emailDomain !== v.domain ? '<br><small>address at ' + esc(v.emailDomain) + '</small>' : '') },
          { h: 'Asked', v: (v) => when(v.createdAt) },
          { h: 'Status', v: (v) => '<span class="' + (v.status === 'waiting' ? 'warn' : v.status === 'granted' ? 'good' : 'bad') + '">' + esc(v.status) + '</span>' + (v.decidedAt ? '<br><small>' + when(v.decidedAt) + '</small>' : '') },
          { h: '', v: (v) => v.status === 'waiting' ? '<button data-ver="' + esc(v.id) + '" data-decision="grant">Grant</button> <button data-ver="' + esc(v.id) + '" data-decision="decline">Decline</button>' : '' }
        ], d.verifications)) +
      // Languages someone asked to add (docs/languoids.md): in the list at once, pending; search it first, it may be there under another name.
      '<h3>Language requests</h3>' + (!d.languageRequests ? '<p class="muted">Could not read them (the database lacks diag.languoid_requests).</p>'
        : '<p class="muted">Each is in the language list already, marked pending, and teams may link to it. Search the list at /languages by each name first. When it is there under another name, npm run language-requests -- found &lt;request&gt; &lt;code&gt; --hosted merges it into that one, and the apps link to that one. Add confirms it as sent. Decline takes it out of the list, and the apps unlink it.</p>' +
        table([
          { h: 'Language', v: (r) => esc(r.name) + (r.languoidCode ? ' <code>' + esc(r.languoidCode) + '</code>' : '') + (r.otherNames.length ? '<br><small>also ' + esc(r.otherNames.join(', ')) + '</small>' : '') },
          { h: 'Where', v: (r) => esc(r.place || '–') + (r.country ? ' <small>' + esc(r.country) + '</small>' : '') },
          { h: 'Linked', n: true, v: (r) => num(r.links) },
          { h: 'Asked', v: (r) => when(r.createdAt) },
          { h: 'Status', v: (r) => '<span class="' + (r.status === 'waiting' ? 'warn' : r.status === 'declined' ? 'bad' : 'good') + '">' + esc(r.status === 'waiting' ? 'pending' : r.status) + '</span>' + (r.foundCode ? ' into <code>' + esc(r.foundCode) + '</code>' : '') + (r.decidedAt ? '<br><small>' + when(r.decidedAt) + '</small>' : '') },
          { h: '', v: (r) => r.status === 'waiting' ? '<button data-langreq="' + esc(r.id) + '" data-decision="add">Add</button> <button data-langreq="' + esc(r.id) + '" data-decision="decline">Decline</button>' : '' }
        ], d.languageRequests)) +
      '<h3>Accounts deleted, by week</h3>' + table([{ h: 'Week of', v: (w) => esc(w.week) }, { h: 'Deleted', n: true, v: (w) => num(w.n) }], d.deletions.slice().reverse()) +
      '<h3>Done from this page</h3>' + table([{ h: 'When', v: (a) => when(a.at) }, { h: 'Who', v: (a) => short(a.profileId) }, { h: 'What', v: (a) => esc(a.action) + ' <code>' + esc(String(a.target).slice(0, 12)) + '</code>' },
        { h: 'Result', v: (a) => '<span class="' + (a.result === 'ok' ? 'good' : a.result === 'error' ? 'bad' : 'warn') + '">' + esc(a.result) + (a.detail ? ' · ' + esc(a.detail) : '') + '</span>' }], d.actions || []);
  },
  security(d) {
    const g = d.globalViewers || {}, l = d.limits;
    return '<div class="stats">' + stat(num(g.active || 0), 'Global Viewers', '', NOW) + stat(num(g.signedInAal2 || 0), 'signed in with a code', '', 'last 12 h') + stat(num(g.revoked || 0), 'revoked', '', ALL_TIME) + '</div>' +
      '<h3>Limits hit</h3>' + table([{ h: 'Limit', v: (x) => esc(x[0]) }, { h: 'Count', n: true, v: (x) => num(x[1]) }], [
        ['Device-code refusals, 24 h', l.deviceRefused], ['Review-link refusals, 24 h', l.linksRefused], ['Failed v2 sign-ins, 24 h', l.v2SignInFailures24h], ['Installs at the diagnostics cap today', l.installsAtDiagCap]
      ]);
  },
  expiry(d) {
    const left = (iso) => iso ? Math.ceil((Date.parse(iso) - Date.now()) / 86400000) : null;
    return table([
      { h: 'What', v: (i) => esc(i.what) + (i.note ? '<br><small>' + esc(i.note) + '</small>' : '') }, { h: 'Source', v: (i) => '<small>' + esc(i.source) + '</small>' },
      { h: 'Expires', v: (i) => i.expires ? esc(i.expires.slice(0, 10)) : '<span class="muted">no date</span>' },
      { h: 'Days', n: true, v: (i) => { const n = left(i.expires); return n === null ? '–' : '<span class="' + (n <= 7 ? 'bad' : n <= 30 ? 'warn' : '') + '">' + n + '</span>'; } }
    ], d.items) + (d.notes || []).map((n) => '<p class="muted">' + esc(n) + '</p>').join('');
  },
  capacity(d) {
    const u = d.usage;
    // Growth is over the nightly sizes the fold canary kept (60 days at most) and R2's last 8 daily counts; it needs a week of them.
    const firstSize = (d.history || [])[0];
    let h = '<div class="stats">' + stat(d.now ? bytes(d.now.dbBytes) : '–', 'database of ' + bytes(d.limitBytes), d.now && d.now.dbBytes >= d.limitBytes * 0.9 ? 'warn' : '', d.limitFrom === 'setting' ? 'disk size from the setting: Supabase did not say' : NOW) +
      stat(d.dbGrowthPerDay === null ? '–' : bytes(d.dbGrowthPerDay * 7), 'database growth a week', '', d.dbGrowthPerDay === null ? 'needs a week of nightly sizes' : since(firstSize && firstSize.at)) +
      stat(d.weeksLeft === null ? '–' : Math.round(d.weeksLeft), 'weeks left at that rate', d.weeksLeft !== null && d.weeksLeft < 12 ? 'warn' : '') +
      (d.now ? stat(bytes(d.now.eventsBytes), 'event log (' + num(d.now.eventsRows) + ' rows)', '', NOW) : '') +
      (d.r2 ? stat(bytes(d.r2.bytes), 'R2', '', 'latest daily count') + stat(d.r2.growthPerDay === null ? '–' : bytes(d.r2.growthPerDay * 7), 'R2 growth a week', '', LAST_WEEK) : '') + '</div>';
    if (u) {
      h += u.error ? '<p class="bad">' + esc(u.error) + '</p>' : '<h3>Cloudflare this month, against the plan</h3>' + (u.since ? '<p class="muted">Counted ' + esc(since(u.since)) + ', the start of the billing month (UTC).</p>' : '') + table([{ h: 'What', v: (x) => esc(x[0]) }, { h: 'Used', n: true, v: (x) => num(x[1]) }, { h: 'Included', n: true, v: (x) => num(x[2]) }, { h: 'Share', n: true, v: (x) => '<span class="' + (x[1] > x[2] ? 'warn' : '') + '">' + share(x[1], x[2]) + '</span>' },
        { h: 'Extra cost', n: true, v: (x) => x[3] === undefined || x[1] <= x[2] ? '–' : '$' + (Math.max(0, x[1] - x[2]) * x[3]).toFixed(2) }], [
        ['Workers requests', u.workersRequests, u.allowance.workersRequests, u.price && u.price.workersRequests], ['Durable Object requests', u.doRequests, u.allowance.doRequests, u.price && u.price.doRequests],
        ['R2 class A operations', u.r2ClassA, u.allowance.r2ClassA, u.price && u.price.r2ClassA], ['R2 class B operations', u.r2ClassB, u.allowance.r2ClassB, u.price && u.price.r2ClassB]
      ]) + '<p class="muted">Container time is not in the analytics this page reads: see the Cloudflare dashboard.</p>';
    }
    return h;
  },
  // The tutorial videos (sources/videos.ts) as tabs, opening on what waits on an admin: pageVideos.ts videosHtml.
  videos(d) {
    VIDEOS = d;
    return videosHtml(d);
  },
  tutorials(d) {
    const connected = d.channels.filter((c) => c.connectedAt).length;
    const ready = d.waiting.filter((w) => !w.chosenAt);
    const up = d.channels.reduce((n, c) => n + c.videos, 0);
    let h = '<div class="stats">' + stat(connected + ' of ' + d.channels.length, 'channels connected', connected < d.channels.length ? 'warn' : '', NOW) +
      stat(num(ready.length), 'ready to publish', ready.length ? 'warn' : '', NOW) + stat(num(d.waiting.length - ready.length), 'chosen, going up', '', 'YouTube takes 100 a day') +
      stat(num(up), 'videos on YouTube', '', ALL_TIME) + '</div>';
    h += '<h3>Channels</h3><p class="muted">Connect opens Google\'s page: sign in with the account that owns the channels and choose that language\'s channel.</p>' + table([
      { h: 'Language', v: (c) => esc(languageName(c.language)) },
      { h: 'Channel', v: (c) => '<a href="https://www.youtube.com/channel/' + esc(c.channelId) + '" target="_blank" rel="noopener noreferrer">' + esc(c.title || 'Open on YouTube') + '</a>' },
      { h: 'Connected', v: (c) => c.connectedAt ? when(c.connectedAt) + (c.section && c.section !== 'made' && c.section !== 'updated' ? '<br><small class="warn">Other channels list: ' + esc(c.section) + '</small>' : '') : '<span class="muted">not yet</span>' },
      { h: 'Description and banner', v: (c) => c.branded ? 'on' + (c.brandFailed ? '<br><small class="warn">Last change: ' + esc(c.brandFailed) + '</small>' : '') : c.brandFailed ? '<span class="warn">' + esc(c.brandFailed) + '</span>' : c.connectedAt ? '<span class="muted">at the next publish run</span>' : '' },
      { h: 'Videos up', n: true, v: (c) => num(c.videos) },
      { h: 'Held comments', n: true, v: (c) => c.held ? '<a class="warn" href="https://studio.youtube.com/channel/' + esc(c.channelId) + '/comments/inbox" target="_blank" rel="noopener noreferrer">' + num(c.held) + '</a>' : c.held === 0 ? '0' : '' },
      { h: '', v: (c) => '<button data-yt-connect="' + esc(c.language) + '">' + (c.connectedAt ? 'Connect again' : 'Connect') + '</button>' }
    ], d.channels);
    h += '<h3>Not on YouTube yet</h3>';
    if (ready.length) h += '<p><label><input type="checkbox" data-yt-all> All ' + num(ready.length) + ' ready</label> <button data-yt-publish disabled>Publish</button></p>';
    h += table([
      { h: '', v: (w) => w.chosenAt ? '' : '<input type="checkbox" data-yt-item data-t="' + esc(w.tutorial) + '" data-l="' + esc(w.language) + '" data-s="' + esc(w.sha256) + '" aria-label="Choose ' + esc(w.title) + '">' },
      { h: 'Language', v: (w) => esc(languageName(w.language)) },
      { h: 'Video', v: (w) => videoName(w.title, w.tutorial, w.language) + '<br><small>' + esc(w.playlist) + (w.replaces ? ' · replaces <a href="https://youtu.be/' + esc(w.replaces) + '" target="_blank" rel="noopener noreferrer">' + esc(w.replaces) + '</a>' : '') + '</small>' },
      { h: 'Length', n: true, v: (w) => Math.floor(w.seconds / 60) + ':' + String(w.seconds % 60).padStart(2, '0') },
      { h: 'Made', v: (w) => when(w.madeAt) },
      { h: 'State', v: (w) => !w.chosenAt ? '<span class="warn">ready</span>' : w.failed ? '<span class="bad">' + esc(w.failed) + '</span><br><small>' + when(w.failedAt) + '</small>' : 'chosen ' + when(w.chosenAt) },
      { h: '', v: (w) => '<a href="/api/tutorials/' + esc(w.language) + '/' + esc(w.tutorial) + '/' + esc(w.sha256) + '.mp4" target="_blank" rel="noopener">Watch</a>' }
    ], d.waiting);
    return h;
  },
  // What came in about the videos and what Claude's nightly look suggests (decisions.md 186): a person accepts, edits or rejects each.
  videofeedback(d) {
    const out = (href, text) => '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + text + '</a>';
    const titles = new Map(d.videos.map((v) => [v.tutorial, v.title]));
    // A video's name links to it on YouTube in the language of what came in (pageVideos.ts videoName); a note has none, so English.
    const video = (t, l) => t ? videoName(titles.get(t) || t, t, l || 'en') : '';
    // server/tutorialFeedback.ts inputLink
    const link = (i) => i.kind === 'comment' ? (i.youtubeId && i.ref ? 'https://www.youtube.com/watch?v=' + i.youtubeId + '&lc=' + i.ref : 'https://studio.youtube.com')
      : i.kind === 'code' ? (i.pr ? 'https://github.com/genesis-ai-dev/langquest-next/pull/' + i.pr : i.ref ? 'https://github.com/genesis-ai-dev/langquest-next/commit/' + i.ref : null) : null;
    const where = (i) => i.kind === 'comment' ? 'Comment' + (i.language ? ', ' + esc(languageName(i.language)) : '') : i.kind === 'code' ? 'Code change' + (i.pr ? ' #' + i.pr : '') : 'Note';
    const said = (i) => esc(i.english || i.text) + (i.kind === 'comment' && i.english && i.language !== 'en' ? '<details><summary>As written</summary>' + esc(i.text) + '</details>' : '');
    let h = '<div class="stats">' + stat(num(d.open), 'suggestions waiting', d.open ? 'warn' : '', NOW) + stat(num(d.waiting), 'not looked at yet', '', 'Claude looks at 10:00 UTC') +
      stat(num(d.unfiled), 'not issues yet', d.unfiled ? 'warn' : '', NOW) +
      stat(d.last ? when(d.last.at) : 'never', 'last look', '', d.last ? num(d.last.looked) + ' looked at, ' + num(d.last.suggested) + ' suggested' : '') + '</div>';
    if (d.last) h += '<p class="muted">' + out(d.last.runUrl, 'The last look\'s run on GitHub') + ', up to ' + out('https://github.com/genesis-ai-dev/langquest-next/commit/' + d.last.sha, '<code>' + esc(d.last.sha.slice(0, 8)) + '</code>') + '.</p>';
    h += '<p class="muted">Suggestions waiting for a yes or no are under Waits on you, above.</p>';
    h += '<h3>What came in</h3>' + table([
      { h: 'When', v: (i) => when(i.at) },
      { h: 'Kind', v: (i) => where(i) },
      { h: 'Video', v: (i) => video(i.tutorial, i.language) },
      { h: 'What it says', v: (i) => said(i) },
      { h: 'Reply suggested', v: (i) => i.reply ? esc(i.replyEnglish || i.reply) + (i.language !== 'en' ? '<details><summary>In ' + esc(languageName(i.language)) + '</summary>' + esc(i.reply) + '</details>' : '') : '' },
      { h: 'Claude\'s answer', v: (i) => i.lookedAt ? esc(i.outcome || '') : '<span class="muted">at the next look</span>' },
      { h: '', v: (i) => link(i) ? out(link(i), i.kind === 'comment' ? 'Reply on YouTube' : 'Open') : '' }
    ], d.inputs);
    h += '<h3>Add a note</h3><label for="note-video">Video</label><select id="note-video"><option value="">None: a new video, or all of them</option>' +
      d.videos.map((v) => '<option value="' + esc(v.tutorial) + '">' + esc(v.title) + '</option>').join('') + '</select>' +
      '<label for="note-text">Note</label><textarea id="note-text" maxlength="2000" rows="3"></textarea><p><button type="button" data-note>Add note</button></p>';
    return h;
  },
  // What the watch for user issues filed, closed or found already fixed, with the pull request (decisions.md 202).
  // As the live check says it now: a closed issue whose line shows again (pageFixes.ts liveIssues).
  userissues(d) { return userIssuesHtml(liveIssues(d)); },
  // What people sent from help mode, each with its Linear issue (pageReports.ts).
  userreports(d) { return userReportsHtml(d); },
  // The emails sent to contact@langquest.org, each with who sent it, its text, its files' names, what Claude decided and
  // staff's marks (pageReports.ts contactEmailsHtml). Staff answer from the mailbox.
  contactemails(d) { return contactEmailsHtml(d); },
  // The addresses that get emails to the team, each with a checkmark for each kind (server/teamEmails.ts), Add and
  // Remove (docs/decisions/2026-12-29-each-address-chooses-which-emails-it-gets.md); the emails of the last 7 days.
  forwarding(d) {
    const kinds = (a) => EMAIL_KINDS.map((k) => '<label><input type="checkbox" data-fwd-kind="' + k.id + '" data-fwd-to="' + esc(a.email) + '"' + (a.kinds.includes(k.id) ? ' checked' : '') + '> ' + esc(k.label) + '</label>').join('');
    let h = d.to.length ? '<ul class="fwdlist">' + d.to.map((a) => '<li><div class="fwdwho"><b>' + esc(a.email) + '</b> <small class="muted">added ' + when(a.addedAt) + (a.kinds.length ? '' : ', gets no emails') + '</small> ' +
        '<button type="button" class="ghost" data-fwd-remove="' + esc(a.email) + '" aria-label="Remove ' + esc(a.email) + '">Remove</button></div>' +
        '<fieldset class="fwdkinds" aria-label="Emails to ' + esc(a.email) + '">' + kinds(a) + '</fieldset></li>').join('') + '</ul>'
      : '<p class="muted">No address gets emails yet.</p>';
    h += '<form class="fwdadd" data-fwd-form><label for="fwdnew">Add an address</label> <input id="fwdnew" type="email" autocomplete="off" maxlength="254" placeholder="name@example.org" required> <button type="submit">Add</button></form>';
    h += '<h3>When an email goes</h3><dl class="fwdsaid">' + EMAIL_KINDS.map((k) => '<dt>' + esc(k.label) + '</dt><dd>' + esc(k.said) + '.</dd>').join('') + '</dl>';
    const said = (f) => esc(emailKind(f.kind)) + ', ' + when(f.at) + ': ' + (f.partly ? 'some addresses did not get it' : 'no address got it') + (f.error ? ' (' + esc(f.error) + ')' : '');
    h += '<p class="muted">' + num(d.sent) + (d.sent === 1 ? ' email' : ' emails') + ' went in the last 7 days.' + (d.failed.length ? '' : ' None failed.') + '</p>';
    if (d.failed.length) h += '<ul class="bad">' + d.failed.map((f) => '<li>' + said(f) + '</li>').join('') + '</ul>';
    return h;
  },
  // The research team's report of each day and what it found (pageResearch.ts, docs/research-team.md).
  research(d) { return researchHtml(d); },
  // Last night's tests, every suite together (sources/nightly.ts, decisions.md 209): counts and issues; the detail is in each issue.
  nightly(d) {
    const issue = (i) => /^LAN-[0-9]{1,9}$/.test(String(i.id || '')) ? '<a href="#g/issues/' + esc(i.id) + '">' + esc(i.id) + '</a>' : esc(i.id);
    const said = (s) => s.detail ? '<br><small>' + esc(s.detail) + '</small>' : '';
    const result = (s) => (s.broke ? '<span class="bad">broke: ' + esc(s.broke) + '</span>'
      : '<span class="' + (s.failed ? 'warn' : 'good') + '">' + (s.ran !== null ? num(s.passed) + ' of ' + num(s.ran) + ' passed' : s.failed ? 'failed' : 'passed') + '</span>') + said(s);
    const rows = d.runs.flatMap((r) => r.run ? r.suites.map((s) => ({ r, s })) : [{ r, s: null }]);
    return table([
      { h: 'Suite', v: (x) => x.s ? esc(x.s.suite) + '<br><small>' + esc(x.r.title) + '</small>' : esc(x.r.title) },
      { h: 'Last night', v: (x) => x.r.run ? '<a href="' + esc(x.r.run.url) + '" target="_blank" rel="noopener">' + when(x.r.run.at) + '</a><br><small><code>' + esc(x.r.run.sha) + '</code></small>' : '<span class="muted">no scheduled run on main yet</span>' },
      { h: 'Result', v: (x) => x.s ? result(x.s) : '' },
      { h: 'Issues', v: (x) => x.s ? x.s.issues.map(issue).join(', ') : '' }
    ], rows) + '<p class="muted">Each failure, with its error and screen, is in its issue.</p>';
  },
  // The Frontier Claude plan this week (sources/claudePlan.ts): the same words as the Overview's monitor (pageOverview.ts planOf), with the run they came from.
  claudeplan(d) {
    const p = planOf({ claudeplan: { state: 'ok', alerts: [], data: d } }, Date.now());
    const pct = (x) => x === null ? '–' : Math.round(x * 100) + '%';
    return table([{ h: 'Used', v: () => pct(p.used) }, { h: 'Week gone', v: () => pct(p.gone) }, { h: 'Starts again', v: () => p.resetsAt ? esc(new Date(p.resetsAt).toLocaleString()) : '–' },
      { h: 'Read', v: () => d.run ? '<a href="' + esc(d.run.url) + '" target="_blank" rel="noopener">' + when(p.readAt || d.run.at) + '</a>' : 'never' }], [d]) +
      '<p>' + esc(p.said) + (p.runsOut ? ' At this speed it runs out ' + esc(new Date(p.runsOut).toLocaleString()) + '.' : '') + '</p>' +
      '<p class="muted">The automatic jobs and the agent team use this plan. A reading every hour.</p>';
  },
  // The batch run of verse timings (sources/timings.ts, timings.yml): how far it is and about when it ends, at the pace of the last 6 hours.
  timings(d) {
    const done = d.chapters.passed + d.chapters.failed, all = done + d.remaining;
    const share = all ? Math.round(done / all * 1000) / 10 : 0;
    const days = !d.remaining ? 0 : d.perHour > 0 ? d.remaining / d.perHour / 24 : null;
    const end = days === null ? 'no pace yet' : days === 0 ? 'done' : 'about ' + new Date(Date.now() + days * 86400000).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
    const r = d.reviews || {}, checked = (r.good || 0) + (r.close || 0) + (r.off || 0);
    let h = '<div class="stats">' +
      stat(share + '%', 'of chapters timed', '', num(done) + ' of about ' + num(all)) +
      stat(days === null ? '–' : days === 0 ? 'done' : (days < 2 ? Math.round(days * 24) + ' h' : Math.round(days) + ' days'), 'left at this pace', '', end) +
      stat(num(d.perHour), 'chapters an hour', d.jobs.running && !d.lastHour ? 'warn' : '', num(d.lastHour) + ' in the last hour') +
      stat(num(d.chapters.passed), 'chapters passed the check', d.chapters.failed ? '' : 'good', num(d.chapters.failed) + ' failed it') +
      stat(num(d.jobs.running), 'aligners at work', '', num(d.jobs.waiting) + ' jobs wait') +
      stat(num(d.jobs.finished), 'jobs finished', '', num(d.jobs.failed) + ' failed, of ' + num(d.jobs.total)) +
      stat(num(d.languagesDone) + ' of ' + num(d.languages), 'languages complete', '', num(d.bibles) + ' Bibles') +
      stat(num(checked), 'samples checked by ear', r.off ? 'warn' : '', num(r.good || 0) + ' good, ' + num(r.close || 0) + ' close, ' + num(r.off || 0) + ' off') + '</div>';
    // SVG, not a style attribute: the page's policy allows none (admin.test.ts).
    h += '<svg class="tmbar" viewBox="0 0 1000 14" preserveAspectRatio="none" role="img" aria-label="' + share + '% of chapters timed"><rect class="tmbg" width="1000" height="14" rx="7"/><rect class="tmfg" width="' + Math.round(Math.min(100, share) * 10) + '" height="14" rx="7"/></svg>';
    h += timingsLine(d);
    const top = Math.max(1, ...d.days.map((x) => x.n));
    if (d.days.length) h += '<h3>Chapters timed each day</h3><svg class="tmdays" viewBox="0 0 ' + (d.days.length * 40) + ' 84" role="img" aria-label="Chapters timed each day">' + d.days.map((x, i) => {
      const bh = Math.max(2, Math.round(x.n / top * 60));
      return '<g><title>' + esc(x.day) + ': ' + num(x.n) + ' chapters</title><rect x="' + (i * 40 + 11) + '" y="' + (64 - bh) + '" width="18" height="' + bh + '" rx="2"/><text x="' + (i * 40 + 20) + '" y="80">' + esc(x.day.slice(5)) + '</text></g>';
    }).join('') + '</svg>';
    h += '<p class="tmlinks"><a class="button" href="/timings-review">Check samples by ear</a> <a href="https://github.com/genesis-ai-dev/langquest-next/actions/workflows/timings.yml" target="_blank" rel="noopener">The runs on GitHub</a></p>';
    if (d.failedJobs.length) h += '<h3>Jobs that failed</h3><p class="muted">Nothing to do: these recordings have no verse timings for the chapters named here, and the audio still plays. 10 or more in a day show as a problem.</p>' + table([
      { h: 'Bible', v: (j) => esc(j.bibleName || j.bibleId) + '<br><small>' + esc(j.language) + ' · ' + esc(j.fileset) + ' · ' + num(j.books) + ' books</small>' },
      { h: 'Why', v: (j) => esc(j.error) }, { h: 'When', v: (j) => j.at ? when(j.at) : '–' }
    ], d.failedJobs);
    return h + '<p class="muted">The end date assumes the pace of the last 6 hours. GitHub starts the aligners each hour while jobs wait, and adds new Bibles each Monday.</p>';
  }
});
`;
