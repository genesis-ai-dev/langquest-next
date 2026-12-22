/**
 * The Issues page (docs/issues-plan.md): every issue of the team, those Linear kept before 2026-12-22 and those the
 * team and its jobs file since. A box finds an issue by its number or by words of its title; a list picks open,
 * closed or one state, and a label. A tap on an issue opens it at the side with its text, pictures, links, related
 * issues, comments and history; its address (#g/issues/LAN-123) opens it from anywhere. An admin files a new issue,
 * changes an issue's state, assignee or priority, and adds a comment here, by their own name (the app Worker's
 * actions issue-new, issue-change and issue-comment, apps/web/worker/opsActions.ts). Plain JavaScript inside
 * page.ts's script, like pageRoadmap.ts; everything shown is escaped, and an issue's text is drawn by ixMd, which
 * makes only plain tags and https links. Names start with ix so they never meet another page's.
 */

/** The page's look, inside page.ts's style element. */
export const IX_CSS = String.raw`
.ixtop { display: flex; gap: 8px; flex-wrap: wrap; align-items: end; margin: 0 0 10px; }
.ixtop label { display: grid; gap: 3px; font-size: 12px; font-weight: 600; color: var(--muted); }
.ixtop input { min-width: min(320px, 100%); min-height: 40px; }
.ixtop select { min-height: 40px; width: auto; max-width: 240px; }
.ixnote { color: var(--muted); font-size: 13px; margin: 0 0 10px; }
.ixlist { width: 100%; border-collapse: collapse; font-size: 14px; }
.ixlist th { text-align: start; font-size: 12px; font-weight: 600; color: var(--muted); padding: 6px 8px; border-bottom: 1px solid var(--line); }
.ixlist td { padding: 0; border-bottom: 1px solid var(--line); vertical-align: top; }
.ixlist tr[aria-current="true"] td { background: var(--soft); }
.ixlist a.ixrow { display: block; padding: 9px 8px; min-height: 48px; color: inherit; text-decoration: none; }
.ixlist a.ixrow:hover, .ixlist a.ixrow:focus-visible { background: var(--soft); }
.ixnum { white-space: nowrap; font-variant-numeric: tabular-nums; color: var(--muted); }
.ixlab { display: inline-block; font-size: 11.5px; padding: 0 7px; margin: 0 4px 2px 0; border-radius: 999px; background: var(--soft); color: var(--ink2); }
.ixst { display: inline-block; font-size: 12px; font-weight: 600; padding: 2px 9px; border-radius: 999px; white-space: nowrap; color: var(--ink2); background: var(--soft); }
.ixst.ixk-unstarted { color: var(--blue); background: var(--soft); } .ixst.ixk-started { color: var(--amber); background: var(--amberbg); }
.ixst.ixk-completed { color: var(--green); background: var(--greenbg); } .ixst.ixk-outage { color: var(--red); background: var(--redbg); }
.ixst.ixk-canceled, .ixst.ixk-duplicate { color: var(--muted); background: var(--bg); text-decoration: line-through; }
.ixmore { margin: 10px 0 0; }
.ixpanel { position: fixed; top: 0; bottom: 0; inset-inline-end: 0; width: min(640px, 100%); overflow-y: auto; z-index: 60; background: var(--card); border-inline-start: 1px solid var(--line); box-shadow: -8px 0 30px rgb(0 0 0 / .18); padding: 16px 18px 40px; }
.ixpanel .ixhead { display: flex; gap: 10px; align-items: start; justify-content: space-between; }
.ixpanel h4 { margin: 0; font-size: 18px; line-height: 1.3; }
.ixpanel h5 { margin: 18px 0 6px; font-size: 12px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
.ixmeta { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 14px; margin: 12px 0 0; font-size: 14px; }
.ixmeta dt { color: var(--muted); } .ixmeta dd { margin: 0; }
.ixmd { font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
.ixmd p { margin: 0 0 8px; } .ixmd ul, .ixmd ol { margin: 0 0 8px; padding-inline-start: 22px; }
.ixmd pre { background: var(--soft); padding: 8px 10px; border-radius: 8px; overflow-x: auto; font-size: 12.5px; white-space: pre; }
.ixmd code { background: var(--soft); padding: 0 4px; border-radius: 4px; font-size: 12.5px; }
.ixmd pre code { background: none; padding: 0; }
.ixmd blockquote { margin: 0 0 8px; padding: 2px 10px; border-inline-start: 3px solid var(--line); color: var(--ink2); }
.ixmd .ixh { font-weight: 700; margin: 10px 0 4px; }
.ixmd table { border-collapse: collapse; margin: 0 0 8px; font-size: 13px; } .ixmd td, .ixmd th { border: 1px solid var(--line); padding: 3px 6px; }
.ixmd img.ixpic, .ixmd video.ixpic { display: block; max-width: 100%; max-height: 480px; border-radius: 8px; margin: 4px 0; background: var(--soft); }
.ixcom { border-top: 1px solid var(--line); padding: 10px 0; }
.ixcom > small, .ixev small { color: var(--muted); }
.ixcom.ixreply { margin-inline-start: 22px; }
.ixev { padding: 4px 0; font-size: 13.5px; border-top: 1px solid var(--line); }
.ixlinks > a, .ixlinks > div { display: block; padding: 4px 0; overflow-wrap: anywhere; }
.ixnew { margin: 0 0 12px; }
.ixnew > summary { display: inline-flex; align-items: center; min-height: 48px; padding: 0 16px; border-radius: 10px; background: var(--ink); color: var(--card); font-weight: 600; cursor: pointer; list-style: none; }
.ixnew > summary::-webkit-details-marker { display: none; }
.ixform { display: grid; gap: 10px; margin: 10px 0 0; max-width: 640px; }
.ixform label { display: grid; gap: 3px; font-size: 12px; font-weight: 600; color: var(--muted); }
.ixform input, .ixform select { min-height: 48px; }
.ixform textarea { min-height: 96px; font: inherit; }
.ixform .ixrowf { display: flex; flex-wrap: wrap; gap: 10px; }
.ixform .ixrowf label { flex: 1 1 160px; }
.ixform button { justify-self: start; min-height: 48px; }
`;

/** Pure: apps/admin/test/issueList.test.ts runs these with new Function. */
export const IX_LOGIC = String.raw`
const IX_PRIORITY = ['No priority', 'Urgent', 'High', 'Medium', 'Low'];
/** At most this many rows until a tap shows them all: the page stays fast with every issue Linear had. */
const IX_ROWS = 300;
/**
 * The path of a file the database keeps: one the copy from Linear kept, from its uploads.linear.app address as the
 * copy reads it, or one kept since, written issue-file:<path>. Else null.
 */
function ixUploadPath(url) {
  const m = /^(?:https:\/\/uploads\.linear\.app\/|issue-file:)([A-Za-z0-9._~%\/-]+)/.exec(String(url || ''));
  return m && m[1].length <= 300 && !m[1].includes('..') ? m[1] : null;
}
/**
 * The place on this page an address opens, or null: the dashboard's own address (as the jobs write an issue's,
 * https://app.langquest.org/ops-dashboard#g/issues/LAN-12), and Linear's old address of a LAN issue, which no
 * longer opens since the issues left Linear.
 */
function ixLocal(url) {
  const u = String(url || '');
  const own = /^https:\/\/(?:app|next)\.langquest\.org\/ops-dashboard(#g\/[A-Za-z0-9\/_%.-]+)$/.exec(u);
  if (own) return own[1];
  const lan = /^https:\/\/linear\.app\/[^\/]+\/issue\/(LAN-[0-9]{1,9})(?:[\/?#]|$)/i.exec(u);
  return lan ? '#g/issues/' + lan[1].toUpperCase() : null;
}
/** An address to open from an issue's text: an issue of this team opens here; only http and https go out. */
function ixHref(url) {
  const u = String(url || '');
  return ixLocal(u) || (/^https?:\/\/[^\s]+$/i.test(u) ? u : null);
}
/** The words of a state's kind for its pill's colour: Outage waits for a fix, so it is red, not grey. */
function ixKind(row) { return row.state === 'Outage' ? 'outage' : String(row.stateType || 'backlog'); }
/** Whether an issue matches the box (its number, or every word in its title or its assignee) and the lists. */
function ixMatches(row, q, state, label) {
  if (state === 'open' && row.closed) return false;
  if (state === 'closed' && !row.closed) return false;
  if (state && state !== 'open' && state !== 'closed' && state !== 'all' && row.state !== state) return false;
  if (label && !(row.labels || []).includes(label)) return false;
  const words = String(q || '').trim().toLowerCase();
  if (!words) return true;
  const n = /^(?:lan-)?([1-9][0-9]{0,8})$/.exec(words);
  if (n) return row.number === Number(n[1]);
  const hay = (String(row.title || '') + ' ' + String(row.assignee || '') + ' ' + (row.labels || []).join(' ')).toLowerCase();
  return words.split(/\s+/).every((w) => hay.includes(w));
}
/** The issues to list: those that match, the newest change first. */
function ixRowsOf(issues, q, state, label) {
  return (issues || []).filter((r) => ixMatches(r, q, state, label))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || b.number - a.number);
}
/** One line of an issue's history in words, or '' when it says nothing a person needs. */
function ixEvent(e) {
  const parts = [];
  if (!e.fromState && e.toState && e.toTitle) parts.push('Made the issue in ' + e.toState);
  else if (e.toState) parts.push('Changed the state from ' + (e.fromState || 'none') + ' to ' + e.toState);
  if (e.fromTitle && e.toTitle) parts.push('Changed the title to "' + e.toTitle + '"');
  if (e.toAssignee) parts.push('Assigned it to ' + e.toAssignee);
  else if (e.fromAssignee) parts.push('Removed ' + e.fromAssignee + ' as the assignee');
  if (e.toPriority != null && e.fromPriority != null && e.toPriority !== e.fromPriority) parts.push('Changed the priority to ' + (IX_PRIORITY[e.toPriority] || e.toPriority));
  if ((e.added || []).length) parts.push('Added the label' + (e.added.length > 1 ? 's ' : ' ') + e.added.join(', '));
  if ((e.removed || []).length) parts.push('Removed the label' + (e.removed.length > 1 ? 's ' : ' ') + e.removed.join(', '));
  if (e.description) parts.push('Changed the text');
  return parts.join('. ');
}

/** Inline parts of a line of text: code, pictures, links, addresses, bold and struck words. Everything else is escaped. */
const IX_INLINE = /(\x60+)([^\x60]+?)\1|!\[([^\]\n]*)\]\(([^)\s]+)(?:\s+"[^"\n]*")?\)|\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"[^"\n]*")?\)|<?(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"*])>?|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~/g;
function ixLink(url, text) {
  const href = ixHref(url);
  if (!href) return ixEsc(text);
  const inside = href.startsWith('#') ? '' : ' target="_blank" rel="noopener noreferrer"';
  return '<a href="' + ixEsc(href) + '"' + inside + '>' + ixEsc(text) + '</a>';
}
const ixEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function ixInline(text) {
  let out = '', at = 0, m;
  IX_INLINE.lastIndex = 0;
  while ((m = IX_INLINE.exec(text))) {
    out += ixEsc(text.slice(at, m.index));
    at = IX_INLINE.lastIndex;
    if (m[1]) out += '<code>' + ixEsc(m[2]) + '</code>';
    else if (m[4] !== undefined) {
      const path = ixUploadPath(m[4]);
      out += path ? '<img class="ixpic" data-ixfile="' + ixEsc(path) + '" alt="' + ixEsc(m[3] || 'A picture') + '">' : ixLink(m[4], m[3] || m[4]);
    } else if (m[6] !== undefined) {
      const path = ixUploadPath(m[6]);
      out += path ? '<a href="#" data-ixfile="' + ixEsc(path) + '" data-ixname="' + ixEsc(m[5]) + '">' + ixEsc(m[5]) + '</a>' : ixLink(m[6], m[5]);
    } else if (m[7]) {
      const path = ixUploadPath(m[7]);
      out += path ? '<a href="#" data-ixfile="' + ixEsc(path) + '" data-ixname="' + ixEsc(path.split('/').pop()) + '">' + ixEsc(path.split('/').pop()) + '</a>' : ixLink(m[7], m[7]);
    } else if (m[8]) out += '<strong>' + ixEsc(m[8]) + '</strong>';
    else if (m[9]) out += '<s>' + ixEsc(m[9]) + '</s>';
  }
  return out + ixEsc(text.slice(at));
}
/**
 * An issue's or a comment's text (Linear's Markdown) as plain HTML: paragraphs, headings, lists, quotes, code,
 * tables, rules, and the inline parts above. No tag or attribute of the text itself is ever kept.
 */
function ixMd(src) {
  const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let para = [], list = null, i = 0;
  const flush = () => {
    if (para.length) out.push('<p>' + para.map(ixInline).join('<br>') + '</p>');
    para = [];
    if (list) out.push('<' + list.tag + '>' + list.items.map((x) => '<li>' + x + '</li>').join('') + '</' + list.tag + '>');
    list = null;
  };
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s*(\x60{3,}|~{3,})/.exec(line);
    if (fence) {
      flush();
      const code = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i++]);
      i++;
      out.push('<pre><code>' + ixEsc(code.join('\n')) + '</code></pre>');
      continue;
    }
    if (!line.trim()) { flush(); i++; continue; }
    const h = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) { flush(); out.push('<p class="ixh">' + ixInline(h[1]) + '</p>'); i++; continue; }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(line)) {
      flush();
      const quote = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push('<blockquote>' + ixMd(quote.join('\n')) + '</blockquote>');
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flush();
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = rows.filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r));
      out.push('<table>' + body.map((r, n) => '<tr>' + cells(r).map((c) => (n === 0 && rows.length > 1 && body.length < rows.length ? '<th>' : '<td>') + ixInline(c) + (n === 0 && rows.length > 1 && body.length < rows.length ? '</th>' : '</td>')).join('') + '</tr>').join('') + '</table>');
      continue;
    }
    const item = /^\s*(?:([-*+])|([0-9]{1,9})[.)])\s+(?:\[( |x|X)\]\s+)?(.*)$/.exec(line);
    if (item) {
      if (para.length) { out.push('<p>' + para.map(ixInline).join('<br>') + '</p>'); para = []; }
      const tag = item[1] ? 'ul' : 'ol';
      if (list && list.tag !== tag) flush();
      if (!list) list = { tag, items: [] };
      list.items.push((item[3] ? (item[3] === ' ' ? '☐ ' : '☑ ') : '') + ixInline(item[4]));
      i++;
      continue;
    }
    if (list && /^\s{2,}\S/.test(line)) { list.items[list.items.length - 1] += '<br>' + ixInline(line.trim()); i++; continue; }
    if (list) flush();
    para.push(line);
    i++;
  }
  flush();
  return out.join('');
}
`;

/** Drawing the page; uses the page's helpers (esc, num, when, stat, api, say, results, show). */
export const IX_SCRIPT = String.raw`
/** The box, the lists, whether every row shows, the issue open at the side, and each issue read whole. */
let ixQ = '', ixState = 'open', ixLabel = '', ixAll = false, ixOpen = null;
const ixDetail = {};
const ixRedraw = () => { if (results.issues) show('issues', results.issues); };
const ixPill = (r) => '<span class="ixst ixk-' + esc(ixKind(r)) + '">' + esc(r.state) + '</span>';
/** The states a person may set (apps/web/worker/opsActions.ts ISSUE_STATE_NAMES): a deploy sets Deploying, Verifying and Outage. */
const IX_SET_STATES = ['Backlog', 'Todo', 'In Progress', 'Live', 'Canceled', 'Duplicate'];
const ixOpts = (list, now) => list.map(([v, t]) => '<option value="' + esc(v) + '"' + (String(v) === String(now) ? ' selected' : '') + '>' + esc(t) + '</option>').join('');
/** The form for a new issue, closed until a tap on New issue. labels: the labels the issues use. */
function ixNewForm(labels) {
  return '<details class="ixnew"><summary>New issue</summary><form class="ixform" data-ixnew>' +
    '<label for="ix-new-title">Title<input id="ix-new-title" name="title" required maxlength="250" placeholder="What is wrong, or what to make"></label>' +
    '<label for="ix-new-text">Text<textarea id="ix-new-text" name="description" rows="6" maxlength="20000" placeholder="What people see, the steps, and where"></textarea></label>' +
    '<div class="ixrowf"><label for="ix-new-priority">Priority<select id="ix-new-priority" name="priority">' + ixOpts(IX_PRIORITY.map((t, i) => [i, t]), 0) + '</select></label>' +
    '<label for="ix-new-label">Label<select id="ix-new-label" name="label"><option value="">No label</option>' + ixOpts(labels.map((l) => [l, l]), '') + '</select></label>' +
    '<label for="ix-new-assignee">Assignee<input id="ix-new-assignee" name="assignee" list="ix-people" maxlength="100" placeholder="Nobody"></label></div>' +
    '<button type="submit">File the issue</button></form></details>';
}
/** The form that changes an open issue's state, assignee and priority, and the box for a comment. */
function ixEditForms(d) {
  const id = esc(d.issue);
  const states = IX_SET_STATES.includes(d.state) ? IX_SET_STATES : [d.state].concat(IX_SET_STATES);
  return '<h5>Change</h5><form class="ixform" data-ixchange="' + id + '"><div class="ixrowf">' +
    '<label for="ix-state-' + id + '">State<select id="ix-state-' + id + '" name="state">' + ixOpts(states.map((s) => [s, s]), d.state) + '</select></label>' +
    '<label for="ix-assignee-' + id + '">Assignee<input id="ix-assignee-' + id + '" name="assignee" list="ix-people" maxlength="100" placeholder="Nobody" value="' + esc(d.assignee || '') + '"></label>' +
    '<label for="ix-priority-' + id + '">Priority<select id="ix-priority-' + id + '" name="priority">' + ixOpts(IX_PRIORITY.map((t, i) => [i, t]), d.priority || 0) + '</select></label></div>' +
    '<button type="submit">Save the change</button></form>';
}
function ixCommentForm(d) {
  const id = esc(d.issue);
  return '<form class="ixform" data-ixcomment="' + id + '"><label for="ix-comment-' + id + '">Your comment<textarea id="ix-comment-' + id + '" name="body" rows="3" maxlength="20000" required></textarea></label>' +
    '<button type="submit">Add the comment</button></form>';
}
/**
 * What a form sends (apps/web/worker/opsActions.ts parseAction), from its fields and the issue as the page read it:
 * a change sends only the fields that changed, and null when none did.
 */
function ixActionOf(kind, v, d) {
  if (kind === 'new') return { kind: 'issue-new', title: v.title.trim(), description: v.description, priority: Number(v.priority) || 0, labels: v.label ? [v.label] : [], assignee: v.assignee.trim() || null };
  if (kind === 'comment') return v.body.trim() ? { kind: 'issue-comment', issue: d.issue, body: v.body } : null;
  const a = { kind: 'issue-change', issue: d.issue };
  if (v.state && v.state !== d.state) a.state = v.state;
  if (v.assignee.trim() !== (d.assignee || '')) a.assignee = v.assignee.trim() || null;
  if ((Number(v.priority) || 0) !== (d.priority || 0)) a.priority = Number(v.priority) || 0;
  return Object.keys(a).length > 2 ? a : null;
}
const ixIssueLink = (id) => /^LAN-[0-9]{1,9}$/.test(String(id || '')) ? '<a href="#g/issues/' + esc(id) + '">' + esc(id) + '</a>' : esc(id || '');
function ixRow(r) {
  return '<tr' + (ixOpen === r.issue ? ' aria-current="true"' : '') + '><td><a class="ixrow ixnum" href="#g/issues/' + esc(r.issue) + '" data-ixopen="' + esc(r.issue) + '">' + esc(r.issue) + '</a></td>' +
    '<td><a class="ixrow" href="#g/issues/' + esc(r.issue) + '" data-ixopen="' + esc(r.issue) + '"><b>' + esc(r.title) + '</b><br>' +
    (r.labels || []).map((l) => '<span class="ixlab">' + esc(l) + '</span>').join('') + '</a></td>' +
    '<td><a class="ixrow" href="#g/issues/' + esc(r.issue) + '" data-ixopen="' + esc(r.issue) + '">' + ixPill(r) + '</a></td>' +
    '<td><a class="ixrow" href="#g/issues/' + esc(r.issue) + '" data-ixopen="' + esc(r.issue) + '">' + esc(r.assignee || '') + '</a></td>' +
    '<td><a class="ixrow ixnum" href="#g/issues/' + esc(r.issue) + '" data-ixopen="' + esc(r.issue) + '">' + when(r.updatedAt) + '</a></td></tr>';
}
function ixPanel() {
  if (!ixOpen) return '';
  const d = ixDetail[ixOpen];
  const close = '<button type="button" data-ixclose>Close</button>';
  if (!d) return '<aside class="ixpanel" aria-label="Issue"><div class="ixhead"><h4>' + esc(ixOpen) + '</h4>' + close + '</div><p class="muted">Loading…</p></aside>';
  if (d.error) return '<aside class="ixpanel" aria-label="Issue"><div class="ixhead"><h4>' + esc(ixOpen) + '</h4>' + close + '</div><p class="bad">' + esc(d.error) + '</p></aside>';
  const meta = [['State', ixPill(d)], ['Priority', esc(IX_PRIORITY[d.priority] || '')], ['Assignee', esc(d.assignee || 'Nobody')], ['Made by', esc(d.creator || '')],
    ['Labels', (d.labels || []).map((l) => '<span class="ixlab">' + esc(l) + '</span>').join('') || 'None'], ['Parent', d.parent ? ixIssueLink(d.parent) : 'None'],
    ['Made', when(d.createdAt)], ['Changed', when(d.updatedAt)]].concat(d.closedAt ? [['Closed', when(d.closedAt)]] : []);
  const links = d.links || [], rel = d.relations || [], coms = d.comments || [], evs = (d.events || []).map((e) => [e, ixEvent(e)]).filter(([, t]) => t);
  const relWords = { blocks: 'blocks', duplicate: 'is a copy of', related: 'is related to', similar: 'is like' };
  return '<aside class="ixpanel" aria-label="Issue ' + esc(d.issue) + '"><div class="ixhead"><h4><span class="ixnum">' + esc(d.issue) + '</span> ' + esc(d.title) + '</h4>' + close + '</div>' +
    '<dl class="ixmeta">' + meta.map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + v + '</dd>').join('') + '</dl>' +
    '<h5>Text</h5><div class="ixmd">' + (d.description ? ixMd(d.description) : '<p class="muted">No text.</p>') + '</div>' +
    (links.length ? '<h5>Links (' + num(links.length) + ')</h5><div class="ixlinks">' + links.map((l) => ixLink(l.url, l.title || l.url)).join('') + '</div>' : '') +
    (rel.length ? '<h5>Related issues</h5><div class="ixlinks">' + rel.map((r) => '<div>' + (r.from === d.issue ? 'This issue ' + esc(relWords[r.type] || r.type) + ' ' + ixIssueLink(r.to)
      : ixIssueLink(r.from) + ' ' + esc(relWords[r.type] || r.type) + ' this issue') + '</div>').join('') + '</div>' : '') +
    ixEditForms(d) +
    '<h5>Comments (' + num(coms.length) + ')</h5>' + (coms.length ? coms.map((c) => '<div class="ixcom' + (c.parent ? ' ixreply' : '') + '"><small>' + esc(c.author || 'Someone') + ' · ' + when(c.at) + '</small><div class="ixmd">' + ixMd(c.body) + '</div></div>').join('') : '<p class="muted">No comments.</p>') +
    ixCommentForm(d) +
    (evs.length ? '<h5>History</h5>' + evs.map(([e, t]) => '<div class="ixev"><small>' + when(e.at) + (e.actor ? ' · ' + esc(e.actor) : '') + '</small><br>' + esc(t) + '.</div>').join('') : '') + '</aside>';
}
function issuesHtml(d) {
  const all = d.issues || [];
  const rows = ixRowsOf(all, ixQ, ixState, ixLabel);
  const labels = [...new Set(all.flatMap((r) => r.labels || []))].sort((a, b) => a.localeCompare(b));
  const open = all.filter((r) => !r.closed).length;
  const states = [['open', 'Open'], ['closed', 'Closed'], ['all', 'All']].concat((d.states || []).map((s) => [s.name, s.name]));
  const shown = ixAll ? rows : rows.slice(0, IX_ROWS);
  const people = [...new Set(all.map((r) => r.assignee).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return '<div class="stats">' + stat(num(open), 'open issues', '', NOW) + stat(num(all.length - open), 'closed issues', '', NOW) + '</div>' +
    ixNewForm(labels) + '<datalist id="ix-people">' + people.map((n) => '<option value="' + esc(n) + '"></option>').join('') + '</datalist>' +
    '<div class="ixtop"><label for="ix-q">Find<input type="search" id="ix-q" data-ixq placeholder="LAN-123, or words of the title" value="' + esc(ixQ) + '"></label>' +
    '<label for="ix-state">State<select id="ix-state" data-ixstate>' + states.map(([v, t]) => '<option value="' + esc(v) + '"' + (v === ixState ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></label>' +
    '<label for="ix-label">Label<select id="ix-label" data-ixlabel><option value="">All labels</option>' + labels.map((l) => '<option value="' + esc(l) + '"' + (l === ixLabel ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></label></div>' +
    (rows.length ? '<table class="ixlist"><thead><tr><th>Issue</th><th>Title</th><th>State</th><th>Assignee</th><th>Changed</th></tr></thead><tbody>' + shown.map(ixRow).join('') + '</tbody></table>' +
      (shown.length < rows.length ? '<div class="ixmore"><button type="button" data-ixall>Show all ' + num(rows.length) + ' issues</button></div>' : '')
      : '<p class="muted">No issue matches.</p>') + ixPanel();
}
RENDER.issues = (d) => issuesHtml(d);
/** Opens an issue at the side, from a tap or an address (pageCards.ts focusCard), and reads it whole once. */
function ixShow(issue) {
  const id = String(issue || '').trim().toUpperCase().replace(/^([0-9])/, 'LAN-$1');
  if (!/^LAN-[0-9]{1,9}$/.test(id)) return;
  ixOpen = id;
  if (!ixDetail[id] || ixDetail[id].error) {
    ixDetail[id] = null;
    api('/ops/api/issue/' + encodeURIComponent(id))
      .then((d) => { ixDetail[id] = d; }, (err) => { ixDetail[id] = { error: err.message === 'No such issue' ? 'There is no issue ' + id + '.' : 'Could not read ' + id + ': ' + err.message }; })
      .then(ixRedraw);
  }
  ixRedraw();
}
/**
 * Any link on the page to an issue's address (ixLocal) opens it here, in this tab, not in a new one: the cards
 * keep each issue's address as the jobs wrote it. A tap with a key held still opens a new tab.
 */
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest && e.target.closest('a[href]');
  const hash = a && ixLocal(a.getAttribute('href'));
  if (!hash) return;
  e.preventDefault();
  location.hash = hash;
});
/** Reads an open issue again after a change, and keeps the old one on the screen until the new one comes. */
function ixReload(id) {
  return api('/ops/api/issue/' + encodeURIComponent(id)).then((d) => { ixDetail[id] = d; ixRedraw(); }, () => {});
}
/** A form's fields by name. */
const ixFields = (f) => Object.fromEntries([...f.elements].filter((x) => x.name).map((x) => [x.name, x.value]));
/** New issue, Save the change and Add the comment: each tap goes through perform (pageOpsActions.ts), which says how it went. */
document.addEventListener('submit', async (e) => {
  const f = e.target.closest && e.target.closest('form[data-ixnew], form[data-ixchange], form[data-ixcomment]');
  if (!f) return;
  e.preventDefault();
  const button = f.querySelector('button[type="submit"]');
  const kind = f.hasAttribute('data-ixnew') ? 'new' : f.hasAttribute('data-ixchange') ? 'change' : 'comment';
  const id = f.dataset.ixchange || f.dataset.ixcomment || null;
  const action = ixActionOf(kind, ixFields(f), id ? ixDetail[id] || { issue: id } : null);
  if (!action) { say(kind === 'change' ? 'Nothing changed. Pick a new state, assignee or priority first.' : 'Write the comment first.', 'red'); return; }
  const body = await perform(action, button);
  if (!body) return;
  if (kind === 'new') {
    const form = document.querySelector('form[data-ixnew]');
    if (form) { form.reset(); form.closest('details').open = false; }
    if (/^LAN-[0-9]{1,9}$/.test(String(body.result))) { history.replaceState(null, '', '#g/issues/' + body.result); ixShow(body.result); }
    return;
  }
  if (kind === 'comment') { const box = document.getElementById('ix-comment-' + id); if (box) box.value = ''; }
  ixReload(id);
});
function ixClose() {
  ixOpen = null;
  if (/^#g\/issues\//.test(location.hash)) history.replaceState(null, '', '#g/issues');
  ixRedraw();
}
document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target;
  if (!t) return;
  const open = t.closest('[data-ixopen]');
  if (open && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); history.replaceState(null, '', '#g/issues/' + open.dataset.ixopen); return ixShow(open.dataset.ixopen); }
  if (t.closest('[data-ixclose]')) return ixClose();
  if (t.closest('[data-ixall]')) { ixAll = true; return ixRedraw(); }
  const file = t.closest('a[data-ixfile]');
  if (file) { e.preventDefault(); ixDownload(file); }
});
document.addEventListener('keydown', (e) => {
  const p = document.querySelector('.ixpanel');
  if (e.key === 'Escape' && ixOpen && p && p.getClientRects().length) ixClose();
});
document.addEventListener('input', (e) => {
  const q = e.target.closest && e.target.closest('[data-ixq]');
  if (q) { ixQ = q.value; ixAll = false; ixRedraw(); }
});
document.addEventListener('change', (e) => {
  const s = e.target.closest && e.target.closest('[data-ixstate]');
  if (s) { ixState = s.value; ixAll = false; return ixRedraw(); }
  const l = e.target.closest && e.target.closest('[data-ixlabel]');
  if (l) { ixLabel = l.value; ixAll = false; ixRedraw(); }
});
/** The files an issue shows, fetched once as the signed-in admin and kept while the page is open: a picture or film shows, anything else downloads. */
const ixFiles = {};
function ixFetch(path) {
  if (!ixFiles[path]) {
    ixFiles[path] = token().then((t) => fetch('/ops/api/issue-file?path=' + encodeURIComponent(path), { headers: { authorization: 'Bearer ' + t } }))
      .then((res) => { if (!res.ok) throw new Error(res.status === 404 ? 'This file was not kept when the issues left Linear' : 'HTTP ' + res.status); return res.blob(); })
      .then((blob) => ({ url: URL.createObjectURL(blob), type: blob.type }))
      .catch((err) => { delete ixFiles[path]; throw err; });
  }
  return ixFiles[path];
}
function wireIssueFiles() {
  for (const img of document.querySelectorAll('img[data-ixfile]')) {
    if (img.dataset.wired) continue;
    img.dataset.wired = '1';
    ixFetch(img.dataset.ixfile).then(({ url, type }) => {
      if (type.startsWith('image/')) { img.src = url; return; }
      const el = type.startsWith('video/') ? Object.assign(document.createElement('video'), { controls: true, src: url, className: 'ixpic' }) : Object.assign(document.createElement('a'), { href: url, download: img.dataset.ixfile.split('/').pop(), textContent: img.alt + ' (download)' });
      img.replaceWith(el);
    }, (err) => { img.replaceWith(Object.assign(document.createElement('span'), { className: 'muted', textContent: img.alt + ': ' + err.message + '.' })); });
  }
}
async function ixDownload(a) {
  try {
    const { url } = await ixFetch(a.dataset.ixfile);
    Object.assign(document.createElement('a'), { href: url, download: a.dataset.ixname || 'file' }).click();
  } catch (err) { say(err.message + '.', 'red'); }
}
`;
