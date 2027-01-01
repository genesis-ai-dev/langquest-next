/**
 * How the page draws each section of the first dashboard from its data: RENDER, keyed by the section's id. The
 * operations parts add theirs to it (pageOpsRender.ts). Browser code, in the page's one script after page.ts's own
 * helpers (esc, num, ms, table, tidy…), which it uses.
 */
export const RENDER_SCRIPT = `const RENDER = {
  jobs(d, now = {}) {
    const live = Object.keys(now).length > 0;
    return table([
      { h: 'Job', v: (j) => '<b>' + esc(j.job) + '</b><br><small>' + esc(j.runs_on) + '</small>' },
      { h: 'Last run', v: (j) => when(j.last_at) + '<br><small class="' + (j.last_outcome === 'error' ? 'bad' : j.last_outcome === 'partial' ? 'warn' : '') + '">' + esc(j.last_outcome || '–') + (j.last_error_class ? ' · ' + esc(j.last_error_class) : '') + '</small>' },
      { h: 'Runs 2 d', n: true, v: (j) => num(j.runs) },
      { h: 'Failed', n: true, v: (j) => '<span class="' + (j.failures ? 'bad' : '') + '">' + num(j.failures) + '</span>' },
      { h: 'p95', n: true, v: (j) => ms(j.p95_ms) },
      ...(live ? [{ h: 'Now', v: (j) => { const n = now[j.job]; if (!n) return '–'; if (n.error) return '<span class="warn">' + esc(n.error) + '</span>';
        return n.running ? '<span class="good">running</span><br><small>' + when(n.startedAt) + ' · limit ' + ms(n.timeLimitMs) + (n.all ? ' · whole read' : '') + '</small>' : 'idle'; } }] : []),
      { h: '', v: (j) => j.stale ? '<span class="bad nowrap">stopped</span>' : j.streak >= 3 ? '<span class="bad nowrap">failing</span>' : '' },
      ...(live ? [{ h: '', v: (j) => { const n = now[j.job]; return n && !n.running && !n.error ? '<button type="button" data-run="' + esc(n.key) + '">Run now</button>' : ''; } }] : [])
    ], d.jobs);
  },
  clients(c) {
    const sync = c.sync || {};
    const syncs = Object.values(sync).reduce((a, x) => a + x.records, 0);
    const errSync = (sync.error || { records: 0 }).records;
    const errorsDay = c.errors.reduce((a, e) => a + e.day, 0);
    const down = c.transfer.down || {}, up = c.transfer.up || {};
    const fails = (t) => ['failOffline','failHttp4xx','failHttp5xx','failHash','failDisk','failOther','failAuth','failNotFound','failTooLarge','failBadDigest','failGone'].reduce((a, k) => a + (t[k] || 0), 0);
    let h = '<div class="stats">' +
      stat(num(c.installs.day), 'installs reported, last day') + stat(num(c.installs.week), 'this week') +
      stat(num(syncs), 'syncs, last day') + stat(num(errSync), 'syncs ended in error', errSync ? 'warn' : '', LAST_DAY) +
      stat(num(errorsDay), 'errors, last day', errorsDay ? 'bad' : '') +
      stat(num(down.count) + ' / ' + num(fails(down)), 'downloads / failed', fails(down) ? 'warn' : '', LAST_DAY) +
      stat(num(up.count) + ' / ' + num(fails(up)), 'uploads / failed', fails(up) ? 'warn' : '', LAST_DAY) + '</div>';
    h += '<h3>Errors this week (newest first)</h3>' + table([
      { h: 'Error', v: (e) => '<b>' + esc(e.name || 'Error') + '</b>' + (e.fatal ? ' <span class="tag bad">crash</span>' : '') + '<br><small>' + esc(e.where || '') + (e.code ? ' · ' + esc(e.code) : '') + '</small>' },
      { h: 'Last', v: (e) => when(e.lastAt) },
      { h: 'Day', n: true, v: (e) => num(e.day) },
      { h: 'Week', n: true, v: (e) => num(e.records) },
      { h: 'Installs', n: true, v: (e) => num(e.installs) },
      { h: 'Latest code', v: (e) => e.errorId ? '<button class="link" data-q="' + esc(e.errorId) + '">' + esc(e.errorId) + '</button>' : '–' }
    ], c.errors);
    const outcomes = Object.entries(sync).sort((a, b) => b[1].records - a[1].records);
    h += '<h3>Sync outcomes, last day</h3>' + table([
      { h: 'Outcome', v: (r) => '<span class="' + (r[0] === 'ok' ? 'good' : r[0] === 'offline' ? '' : 'warn') + '">' + esc(r[0]) + '</span>' },
      { h: 'Syncs', n: true, v: (r) => num(r[1].records) },
      { h: 'Installs', n: true, v: (r) => num(r[1].installs) }
    ], outcomes);
    if (c.syncErrors.length) h += table([{ h: 'Sync error (phase:code)', v: (r) => '<code>' + esc(r.code) + '</code>' }, { h: 'Syncs', n: true, v: (r) => num(r.records) }, { h: 'Installs', n: true, v: (r) => num(r.installs) }], c.syncErrors);
    const d = c.device;
    const latest = 'latest of each, ' + LAST_WEEK;
    h += '<h3>Phones (latest state of each, this week)</h3><div class="stats">' + stat(num(d.reporting), 'reporting', '', LAST_WEEK) +
      stat(num(d.lostRecordings), 'lost recordings', d.lostRecordings ? 'bad' : '', latest) + stat(num(d.unsentOverDay), 'recording unsent > 1 day', d.unsentOverDay ? 'warn' : '', latest) +
      stat(num(d.downloadStuckOverDay), 'download stuck > 1 day', d.downloadStuckOverDay ? 'warn' : '', latest) + stat(num(d.lowDisk), 'under 500 MB free', d.lowDisk ? 'warn' : '', latest) + '</div>';
    // Trouble is what the server or the app failed at, and each row is a line on the Overview; the rest is no fault of either (diag.sign_in_class).
    const signIn = [{ h: 'Step', v: (a) => esc(a.op || '?') }, { h: 'Ended', v: (a) => esc(a.outcome || '?') + (a.code ? ' <code>' + esc(a.code) + '</code>' : '') },
      { h: 'Times', n: true, v: (a) => num(a.records) }, { h: 'Installs', n: true, v: (a) => num(a.installs) }, { h: 'Last', v: (a) => when(a.lastAt) }];
    const noFault = c.auth.filter((a) => a.class === 'no_fault'), trouble = c.auth.filter((a) => a.class !== 'no_fault');
    if (trouble.length) h += '<h3>Sign-in trouble this week</h3>' + table(signIn, trouble);
    if (noFault.length) h += '<h3>Sign-in steps refused or with no connection, this week</h3>' + table(signIn, noFault);
    if (c.expected.length) h += '<h3>Failures already shown to people, this week</h3>' + table([
      { h: 'Where', v: (x) => esc(x.where || '?') + '<br><small>' + esc(x.name || '') + (x.code ? ' · ' + esc(x.code) : '') + '</small>' },
      { h: 'Times', n: true, v: (x) => num(x.count) }, { h: 'Installs', n: true, v: (x) => num(x.installs) }, { h: 'Last', v: (x) => when(x.lastAt) }
    ], c.expected);
    const a = c.audio || {};
    h += '<h3>Recording, last day</h3><div class="stats">' + stat(num(a.takes), 'takes', '', LAST_DAY) + stat(num((a.saveFail || 0) + (a.startFail || 0) + (a.stopFail || 0) + (a.encodeFail || 0)), 'failed', (a.saveFail || a.startFail || a.stopFail || a.encodeFail) ? 'warn' : '', LAST_DAY) +
      stat(num(a.micRefused), 'microphone refused', '', LAST_DAY) + stat(num(a.playFail), 'playback failed', a.playFail ? 'warn' : '', LAST_DAY) + '</div>';
    h += '<p class="muted">Seen this week: ' + c.platforms.map((p) => esc(p.os) + ' ' + num(p.installs)).join(' · ') + ' · ' + num(c.installs.all) + ' installs known in all time</p>';
    return h;
  },
  code(d) {
    const live = d.live.build ? '<code>' + esc(d.live.build.slice(0, 8)) + '</code>' : '<span class="bad">no answer</span>';
    // Commits that change nothing the web app is built from leave it on an older commit, as they should.
    const stale = d.behind !== 0 && d.appChanged !== false;
    let h = '<div class="stats">' + stat('<code>' + esc(d.main.sha.slice(0, 8)) + '</code>', 'main, ' + ago(d.main.at)) +
      stat(live, new URL(d.live.url).host + ' serves', stale ? 'bad' : '', NOW) +
      (d.appChanged === false && d.behind ? stat(num(d.behind), 'commits since, none for the web app')
        : stat(d.behind === null ? '?' : num(d.behind), 'commits not deployed', d.behind ? 'bad' : '')) + '</div>';
    h += '<p class="muted">' + esc(d.main.title) + '</p>';
    h += '<h3>Latest run of each workflow on main</h3>' + table([
      { h: 'Workflow', v: (r) => '<a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.workflow) + '</a><br><small>' + esc(r.event) + ' · <code>' + esc(r.sha) + '</code></small>' },
      { h: 'Result', v: (r) => '<span class="' + (r.conclusion === 'success' ? 'good' : r.conclusion === 'failure' ? 'bad' : 'warn') + '">' + esc(r.conclusion || r.status) + '</span>' },
      { h: 'When', v: (r) => when(r.at) }
    ], d.runs);
    return h;
  },
  cloudflare(d) {
    let h = table([
      { h: 'Worker', v: (w) => '<b>' + esc(w.name) + '</b>' },
      { h: 'Requests', n: true, v: (w) => num(w.requests) },
      { h: 'Errors', n: true, v: (w) => '<span class="' + (w.errors ? 'bad' : '') + '">' + num(w.errors) + '</span><br><small>' + pct(w.errorRate) + '</small>' },
      { h: 'CPU p99', n: true, v: (w) => w.cpuP99 === null ? '–' : ms(w.cpuP99 / 1000) },
      { h: 'Last build', v: (w) => w.lastBuild ? '<span class="' + (w.lastBuild.outcome === 'success' ? 'good' : w.lastBuild.outcome === 'fail' || w.lastBuild.outcome === 'failure' ? 'bad' : 'warn') + '">' + esc(w.lastBuild.outcome || w.lastBuild.status || '?') + '</span><br><small>' + when(w.lastBuild.at) + (w.lastBuild.commit ? ' · <code>' + esc(w.lastBuild.commit.slice(0, 8)) + '</code>' : '') + '</small>' : '–' }
    ], d.workers);
    h += '<p class="muted">Requests, errors and CPU over the last 24 h; the last build as it stands now.</p>';
    const statuses = d.workers.flatMap((w) => Object.entries(w.statuses || {}).filter(([s]) => s !== 'success').map(([s, n]) => esc(w.name) + ': ' + esc(s) + ' ' + num(n)));
    if (statuses.length) h += '<p class="muted">Not successful: ' + statuses.join(' · ') + '</p>';
    if (d.notes && d.notes.length) h += '<p class="muted">' + d.notes.map(esc).join('<br>') + '</p>';
    return h;
  },
  supabase(d) {
    return d.projects.map((p) => {
      let h = '<h3>' + esc(p.name) + ' <code>' + esc(p.ref) + '</code> · <span class="' + (p.status === 'ACTIVE_HEALTHY' ? 'good' : 'bad') + '">' + esc(p.status || '?') + '</span></h3>';
      if (p.error) return h + '<p class="bad">' + esc(p.error) + '</p>';
      if (p.health && p.health.length) h += '<p>' + p.health.map((s) => '<span class="tag ' + (s.healthy ? 'good' : 'bad') + '">' + esc(s.name) + ' ' + (s.healthy ? 'ok' : esc(s.status || 'unhealthy')) + '</span>').join('') + '</p>';
      if (p.logs) {
        h += '<div class="stats">' + stat(num(p.logs.gatewayTotal), 'API requests', '', LAST_DAY) + stat(num(p.logs.gateway5xx), 'API 5xx', p.logs.gateway5xx ? 'warn' : '', LAST_DAY) +
          stat(num(p.logs.function5xx), 'Edge Function 5xx', p.logs.function5xx ? 'warn' : '', LAST_DAY) + stat(num(p.logs.postgresErrors), 'Postgres errors', p.logs.postgresErrors ? 'warn' : '', LAST_DAY) +
          stat(num(p.logs.authErrors), 'Auth errors', p.logs.authErrors ? 'warn' : '', LAST_DAY) + '</div>';
        // What the errors were, by code and what raised them; never a log message, which can quote what someone typed.
        if (p.logs.errors && p.logs.errors.length) h += '<h3>Errors, last 24 h</h3>' + table([
          { h: 'Where', v: (e) => esc(e.source) },
          { h: 'Error', v: (e) => '<code>' + esc(e.code) + '</code>' + (SQLSTATE[e.code] ? '<br><small>' + esc(SQLSTATE[e.code]) + '</small>' : '') },
          { h: 'Raised by', v: (e) => '<code>' + esc(e.what) + '</code>' },
          { h: 'Times', n: true, v: (e) => num(e.n) }, { h: 'Last', v: (e) => when(e.lastAt) }
        ], p.logs.errors);
      }
      if (p.logsError) h += '<p class="muted">Logs: ' + esc(p.logsError) + '</p>';
      if (p.functions && p.functions.length) h += table([
        { h: 'Edge Function', v: (f) => esc(f.slug) }, { h: 'Status', v: (f) => '<span class="' + (f.status === 'ACTIVE' ? 'good' : 'warn') + '">' + esc(f.status) + '</span>' },
        { h: 'Version', n: true, v: (f) => num(f.version) }, { h: 'Updated', v: (f) => when(f.updatedAt) }
      ], p.functions);
      return h;
    }).join('');
  },
  database(d) {
    const s = d.stats || {};
    let h = '<div class="stats">' +
      stat(num(d.connections) + ' / ' + num(d.maxConnections), 'connections', d.connections >= d.maxConnections * 0.8 ? 'warn' : '', NOW) +
      stat(s.hitRatio === null || s.hitRatio === undefined ? '–' : pct(s.hitRatio), 'cache hits', '', since(s.since)) + stat(num(s.deadlocks), 'deadlocks', s.deadlocks ? 'warn' : '', since(s.since)) + '</div>';
    // The timings count from pg_stat_statements' own reset, not the database's.
    h += '<h3>RPCs by total time</h3><p class="muted">' + (d.rpcSince ? 'Counted ' + esc(since(d.rpcSince)) + ' (' + esc(ago(d.rpcSince)) + '), when the timings were last reset.' : 'Counted since the timings were last reset (date not known).') + '</p>' + table([
      { h: 'RPC', v: (r) => '<code>' + esc(r.rpc) + '</code>' }, { h: 'Calls', n: true, v: (r) => num(r.calls) },
      { h: 'Mean', n: true, v: (r) => '<span class="' + (r.mean_ms > 500 ? 'bad' : '') + '">' + ms(r.mean_ms) + '</span>' },
      { h: 'Max', n: true, v: (r) => ms(r.max_ms) }, { h: 'Total', n: true, v: (r) => num(r.total_s) + ' s' }
    ], d.rpc.slice(0, 12));
    return h;
  },
  expo(d) {
    let h = '<h3>Latest builds</h3>' + table([
      { h: 'Build', v: (b) => esc(b.platform) + ' · ' + esc(b.profile || '?') + '<br><small>' + esc(b.appVersion || '') + (b.runtime ? ' · runtime ' + esc(b.runtime) : '') + '</small>' },
      { h: 'Status', v: (b) => '<span class="' + (b.status === 'FINISHED' ? 'good' : b.status === 'ERRORED' ? 'bad' : 'warn') + '">' + esc(b.status) + '</span>' },
      { h: 'When', v: (b) => when(b.at) }
    ], d.builds);
    if (d.submissions && d.submissions.length) h += '<h3>Store submissions</h3>' + table([
      { h: 'Submission', v: (x) => esc(x.platform) + (x.error ? '<br><small class="bad">' + esc(x.error) + '</small>' : '') },
      { h: 'Status', v: (x) => '<span class="' + (x.status === 'FINISHED' ? 'good' : x.status === 'ERRORED' ? 'bad' : 'warn') + '">' + esc(x.status) + '</span>' },
      { h: 'When', v: (x) => when(x.at) }
    ], d.submissions);
    h += '<h3>Latest updates</h3>' + table([
      { h: 'Branch', v: (u) => esc(u.branch) + '<br><small>' + esc(u.platform || '') + (u.runtime ? ' · runtime ' + esc(u.runtime) : '') + '</small>' },
      { h: 'Group', v: (u) => short(u.group) }, { h: 'When', v: (u) => when(u.at) }
    ], d.updates);
    return h;
  },
  googleplay(d) {
    const rate = (m, line) => m ? '<span class="' + (m.userPerceived >= line ? 'bad' : m.userPerceived >= line / 2 ? 'warn' : '') + '">' + pct(m.userPerceived) + '</span>' : '–';
    let h = '<div class="stats">' + stat(rate(d.crash, 0.0109), 'user-perceived crashes, 7 days') + stat(rate(d.anr, 0.0047), 'user-perceived ANRs, 7 days') +
      stat(d.reviews ? num(d.reviews.lowWeek) : '–', '1–2 star reviews, 7 days', d.reviews && d.reviews.lowWeek ? 'warn' : '') +
      stat(d.reviews && d.reviews.average !== null ? d.reviews.average.toFixed(1) + ' ★' : '–', 'average of recent reviews', '', reviewSpan(d.reviews)) + '</div>';
    if (d.freshThrough) h += '<p class="muted">Vitals from Play run through ' + esc(d.freshThrough) + '. Bad behaviour starts at 1.09% crashes and 0.47% ANRs.</p>';
    if (d.issues && d.issues.length) h += '<h3>Top crashes and ANRs, 7 days</h3>' + table([
      { h: 'Issue', v: (i) => '<span class="tag ' + (i.type === 'CRASH' || i.type === 'ANR' ? 'bad' : '') + '">' + esc(i.type) + '</span>' + (i.uri ? '<a href="' + esc(i.uri) + '" target="_blank" rel="noopener">' + esc(i.cause || 'issue') + '</a>' : esc(i.cause || 'issue')) + '<br><small>' + esc(i.location || '') + '</small>' },
      { h: 'Reports', n: true, v: (i) => num(i.reports) }, { h: 'Users', n: true, v: (i) => num(i.users) }, { h: 'Last', v: (i) => when(i.lastAt) }
    ], d.issues);
    if (d.reviews && d.reviews.recent.length) h += '<h3>Recent reviews</h3>' + d.reviews.recent.map((r) => '<p><b>' + '★'.repeat(r.stars) + '</b> <small>' + when(r.at) + (r.version ? ' · ' + esc(r.version) : '') + '</small><br>' + esc(r.text) + '</p>').join('');
    if (d.notes && d.notes.length) h += '<p class="muted">' + d.notes.map(esc).join('<br>') + '</p>';
    return h;
  },
  appstore(d) {
    let h = '<h3>App Store versions</h3>' + table([
      { h: 'Version', v: (v) => esc(v.version) + ' <small>' + esc(v.platform || '') + '</small>' },
      { h: 'State', v: (v) => '<span class="' + (/REJECTED|INVALID/.test(v.state) ? 'bad' : v.state === 'READY_FOR_SALE' || v.state === 'READY_FOR_DISTRIBUTION' ? 'good' : 'warn') + '">' + esc(String(v.state).toLowerCase().replace(/_/g, ' ')) + '</span>' },
      { h: 'Created', v: (v) => when(v.at) }
    ], d.versions);
    h += '<h3>Latest builds</h3>' + table([
      { h: 'Build', v: (b) => esc(b.version || '?') + (b.build ? ' (' + esc(b.build) + ')' : '') },
      { h: 'Processing', v: (b) => '<span class="' + (b.state === 'VALID' ? 'good' : b.state === 'PROCESSING' ? '' : 'bad') + '">' + esc(String(b.state).toLowerCase()) + '</span>' + (b.expired ? ' <small>expired</small>' : '') },
      { h: 'Uploaded', v: (b) => when(b.uploadedAt) }
    ], d.builds);
    if (d.testflightCrashes) {
      h += '<h3>TestFlight crash reports</h3><div class="stats">' + stat(num(d.testflightCrashes.week), 'from testers, 7 days', d.testflightCrashes.week ? 'warn' : '') + '</div>';
      if (d.testflightCrashes.recent.length) h += table([{ h: 'Device', v: (c) => esc(c.device || '?') + ' <small>' + esc(c.os || '') + '</small>' }, { h: 'When', v: (c) => when(c.at) }], d.testflightCrashes.recent);
    }
    if (d.reviews) {
      h += '<div class="stats">' + stat(num(d.reviews.lowWeek), '1–2 star reviews, 7 days', d.reviews.lowWeek ? 'warn' : '') +
        stat(d.reviews.average !== null ? d.reviews.average.toFixed(1) + ' ★' : '–', 'average of recent reviews', '', reviewSpan(d.reviews)) + '</div>';
      if (d.reviews.recent.length) h += d.reviews.recent.map((r) => '<p><b>' + '★'.repeat(r.stars) + '</b> <small>' + when(r.at) + (r.territory ? ' · ' + esc(r.territory) : '') + '</small><br>' + (r.title ? '<b>' + esc(r.title) + '</b> ' : '') + esc(r.text) + '</p>').join('');
    }
    if (d.notes && d.notes.length) h += '<p class="muted">' + d.notes.map(esc).join('<br>') + '</p>';
    return h;
  },
  v2(d) {
    const st = d.states || {};
    // Projects, each by its latest transfer: a state now, not a count over time.
    const each = 'projects, latest transfer';
    let h = '<div class="stats">' + stat(num(st.done || 0), 'done', '', each) + stat(num(st.running || 0), 'running', '', each) +
      stat(num(st.error || 0), 'failed', st.error ? 'warn' : '', each) + stat(num(st.cut_off || 0), 'stopped part way', st.cut_off ? 'warn' : '', each) + '</div>';
    h += table([
      { h: 'Project', v: (p) => short(p.project_id) }, { h: 'State', v: (p) => '<span class="' + (p.state === 'done' ? 'good' : p.state === 'running' ? '' : 'warn') + '">' + esc(p.state) + '</span>' + (p.step ? '<br><small>' + esc(p.step) + '</small>' : '') },
      { h: 'Progress', n: true, v: (p) => p.total ? num(p.done) + ' / ' + num(p.total) : '–' },
      { h: 'Started', v: (p) => when(p.started_at) }, { h: 'Failed 7 d', n: true, v: (p) => num(p.failed_7d) }
    ], d.projects);
    return h;
  },
  feedback(d) {
    if (!d.items.length) return '<p class="muted">No feedback in the last 30 days.</p>';
    // What still waits leads; what is done folds to one line, so the list is as long as the work left (docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md).
    // Each message is a card folded to its line, as a user issue's (pageIssues.ts foldCard): its words, when and from where, its kind and its state.
    const item = (f) => {
      const key = 'fb:' + f.id, status = f.status || 'new';
      const meta = when(f.created_at) + (f.context && f.context.screen ? ' · ' + esc(f.context.screen) : '') + (f.context ? ' · ' + esc([f.context.os, f.context.appVersion, f.context.channel].filter(Boolean).join(' ')) : '');
      const body = '<div class="fb">' +
        (f.voice_format ? '<p><button class="link" data-voice="' + esc(f.id) + '">Play the voice note' + (f.voice_ms ? ' (' + ms(f.voice_ms) + ')' : '') + '</button></p>' : '') +
        (f.shared_name || f.shared_email ? '<p><small>From ' + esc([f.shared_name, f.shared_email].filter(Boolean).join(', ')) + ' (shared by them)</small></p>' : '') +
        (f.install_id ? '<p><button type="button" class="link" data-install="' + esc(f.install_id) + '" data-fb-id="' + esc(f.id) + '">Diagnostics</button></p><div class="diag-inline" id="diag-' + esc(f.id) + '" hidden></div>' : '') +
        (f.has_screenshot ? '<p><button class="link" data-shot="' + esc(f.id) + '" data-what="screenshot">Show screenshot</button></p>' : '') +
        (f.has_picture ? '<p><button class="link" data-shot="' + esc(f.id) + '" data-what="picture">Show picture</button></p>' : '') +
        '<p>' + (status !== 'seen' && status !== 'done' ? '<button type="button" data-fb="' + esc(f.id) + '" data-status="seen">Seen</button> ' : '') +
        (status !== 'done' ? '<button type="button" data-fb="' + esc(f.id) + '" data-status="done">Done</button>' : '<button type="button" data-fb="' + esc(f.id) + '" data-status="new">Open again</button>') + '</p></div>';
      return foldCard({ fold: { key, open: issueOpen.has(key), num: null, area: f.kind === 'bug' ? 'Problem' : f.kind === 'idea' ? 'Idea' : f.kind }, title: f.body ? String(f.body).trim() : 'A voice note', meta }, '',
        '<span class="ipill ' + (status === 'done' ? 'done' : status === 'seen' ? '' : 'you') + '">' + esc(status === 'done' ? 'Done' : status === 'seen' ? 'Seen' : status === 'new' ? 'New' : status) + '</span>', body);
    };
    const open = d.items.filter((f) => f.status !== 'done'), done = d.items.filter((f) => f.status === 'done');
    return (open.length ? '<div class="icards">' + open.map(item).join('') + '</div>' : '<p class="muted">Every message is marked done.</p>') +
      (done.length ? '<details class="nfold"><summary>' + num(done.length) + ' done</summary>' + openList('<div class="icards">' + done.map(item).join('') + '</div>') + '</details>' : '');
  }
};`;
