import { describe, expect, it } from 'vitest';
import { IX_LOGIC, IX_SCRIPT } from '../src/pageIssueList';
import { IT_LOGIC, IT_SCRIPT } from '../src/pageIssueTable';
import { MORE_LOGIC } from '../src/pageMore';
import { WAITS_LOGIC } from '../src/pageWaits';
import { ISSUE_FILE_PATH, issueFileType, issueNumber } from '../src/sources/issues';
import { WAY_JS } from './ruled';

/** The Issues page (docs/issues-plan.md): every issue of the team, found by number or words, and one open at the side. */
type Row = Record<string, unknown>;
const logic = new Function(`${IX_LOGIC}; return { ixMd, ixMatches, ixRowsOf, ixEvent, ixUploadPath, ixHref, ixLocal, ixKind };`)() as {
  ixMd: (s: string) => string;
  ixMatches: (r: Row, q: string, state: string, label: string) => boolean;
  ixRowsOf: (rows: Row[], q: string, state: string, label: string) => Row[];
  ixEvent: (e: Row) => string;
  ixUploadPath: (u: string) => string | null;
  ixHref: (u: string) => string | null;
  ixLocal: (u: string) => string | null;
  ixKind: (r: Row) => string;
};

/** The drawing code with the page's helpers as plain stand-ins. */
const draw = new Function(`
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const when = (iso) => iso ? 'then' : 'never', num = String, stat = (v, l) => '<b>' + v + ' ' + l + '</b>', NOW = '';
  const RENDER = {}, PAGE_SAY = {}, results = {}, document = { addEventListener() {} }, SENDS = new Map();
  const okData = (r, p) => r[p] || null, userIssuesData = () => ({ ways: { 'LAN-1': { why: 'read' }, 'LAN-3': { why: 'queued' } }, notes: {} }), notesWithSends = (n) => n;
  const yqNow = () => ({ rows: [] }), howLong = () => '2 days', ago = () => 'then';
  ${WAY_JS}
  ${MORE_LOGIC}
  ${WAITS_LOGIC}
  ${IX_LOGIC}
  ${IX_SCRIPT}
  ${IT_LOGIC}
  ${IT_SCRIPT}
  return { html: (d) => { results.issues = d; itKept = null; return issuesHtml(d); }, who: (w) => { itWho = w; }, open: (id, d) => { ixOpen = id; ixDetail[id] = d; }, find: (q, s, l) => { ixQ = q; ixState = s; ixLabel = l; }, actionOf: ixActionOf };
`)() as { html: (d: Row) => string; who: (w: string) => void; open: (id: string | null, d?: Row) => void; find: (q: string, s: string, l: string) => void; actionOf: (kind: string, v: Record<string, string>, d: Row | null) => Row | null };

const row = (n: number, more: Row = {}): Row => ({
  issue: `LAN-${n}`, number: n, title: `Issue ${n}`, state: 'Todo', stateType: 'unstarted', closed: false, priority: 0, assignee: null,
  creator: null, labels: [], parent: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: `2026-12-${String(n % 28 + 1).padStart(2, '0')}T00:00:00Z`,
  startedAt: null, closedAt: null, comments: 0, links: 0, ...more
});

describe('an issue\'s text', () => {
  it('keeps no tag, attribute or script of the text', () => {
    const html = logic.ixMd('<script>alert(1)</script> <img src=x onerror=alert(1)> "quoted" & \'single\'');
    expect(html).not.toMatch(/<script|<img|onerror=alert\(1\)>/);
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&quot;quoted&quot; &amp; &#39;single&#39;');
  });

  it('links only http and https, and never lets an address end its attribute', () => {
    expect(logic.ixMd('[click](javascript:alert(1))')).not.toContain('href');
    expect(logic.ixMd('[mail](mailto:a@b.c)')).not.toContain('href');
    const html = logic.ixMd('[PR](https://github.com/x/y/pull/1?a="b"&c=d)');
    expect(html).toContain('href="https://github.com/x/y/pull/1?a=&quot;b&quot;&amp;c=d"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(logic.ixMd('See https://example.org/a.')).toContain('href="https://example.org/a"');
  });

  it('opens an issue of the team here, by Linear\'s old address or the dashboard\'s, and shows a file the copy kept from Linear', () => {
    expect(logic.ixHref('https://linear.app/frontierrandd/issue/LAN-295/record-button')).toBe('#g/issues/LAN-295');
    expect(logic.ixHref('https://linear.app/frontierrandd/issue/LQ-40')).toBe('https://linear.app/frontierrandd/issue/LQ-40');
    // The dashboard's own address of an issue, as the jobs write it, opens here too, in this tab.
    expect(logic.ixHref('https://app.langquest.org/ops-dashboard#g/issues/LAN-580')).toBe('#g/issues/LAN-580');
    expect(logic.ixLocal('https://next.langquest.org/ops-dashboard#g/userissues/LAN-9')).toBe('#g/userissues/LAN-9');
    expect(logic.ixLocal('https://app.langquest.org/ops-dashboard#g/issues/LAN-5"><script>')).toBeNull();
    expect(logic.ixLocal('https://evil.example/ops-dashboard#g/issues/LAN-5')).toBeNull();
    expect(logic.ixLocal('https://github.com/x/y/pull/1')).toBeNull();
    expect(logic.ixUploadPath('https://uploads.linear.app/org/a1/shot.png?sig=1')).toBe('org/a1/shot.png');
    expect(logic.ixUploadPath('https://uploads.linear.app/org/../x')).toBeNull();
    expect(logic.ixUploadPath('issue-file:lan/ab12/shot.png')).toBe('lan/ab12/shot.png');
    expect(logic.ixUploadPath('https://example.org/x.png')).toBeNull();
    const pic = logic.ixMd('![shot](https://uploads.linear.app/org/a1/shot.png)');
    expect(pic).toContain('<img class="ixpic" data-ixfile="org/a1/shot.png" alt="shot">');
    expect(pic).not.toContain(' src=');
    expect(logic.ixMd('[film.mov](https://uploads.linear.app/org/a2/film.mov)')).toContain('data-ixfile="org/a2/film.mov"');
    // A picture from another host is a link: the page loads nothing from outside.
    expect(logic.ixMd('![x](https://example.org/p.png)')).toBe('<p><a href="https://example.org/p.png" target="_blank" rel="noopener noreferrer">x</a></p>');
  });

  it('draws headings, lists, quotes, code, tables and rules as plain tags', () => {
    const html = logic.ixMd('## Steps\n\n1. Open\n2. Tap **Record**\n\n- [x] done\n- [ ] not done\n\n> quoted `code`\n\n```\n<b>raw</b>\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n---\n~~old~~');
    expect(html).toContain('<p class="ixh">Steps</p>');
    expect(html).toContain('<ol><li>Open</li><li>Tap <strong>Record</strong></li></ol>');
    expect(html).toContain('<ul><li>☑ done</li><li>☐ not done</li></ul>');
    expect(html).toContain('<blockquote><p>quoted <code>code</code></p></blockquote>');
    expect(html).toContain('<pre><code>&lt;b&gt;raw&lt;/b&gt;</code></pre>');
    expect(html).toContain('<table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table>');
    expect(html).toContain('<hr>');
    expect(html).toContain('<s>old</s>');
  });
});

describe('finding an issue', () => {
  const rows = [row(1, { title: 'Record button closes the app', labels: ['Bug'] }), row(2, { state: 'Live', stateType: 'completed', closed: true }),
    row(3, { state: 'Outage', stateType: 'canceled', closed: false, assignee: 'Sam Staff' }), row(12)];

  it('finds by number, with or without LAN-, and by every word of the title, assignee or labels', () => {
    expect(logic.ixRowsOf(rows, 'LAN-1', 'all', '').map((r) => r.issue)).toEqual(['LAN-1']);
    expect(logic.ixRowsOf(rows, '12', 'all', '').map((r) => r.issue)).toEqual(['LAN-12']);
    expect(logic.ixRowsOf(rows, 'record CLOSES', 'all', '').map((r) => r.issue)).toEqual(['LAN-1']);
    expect(logic.ixRowsOf(rows, 'sam', 'all', '').map((r) => r.issue)).toEqual(['LAN-3']);
    expect(logic.ixRowsOf(rows, 'bug record', 'all', '').map((r) => r.issue)).toEqual(['LAN-1']);
  });

  it('lists open, closed, one state or one label, the newest change first', () => {
    expect(logic.ixRowsOf(rows, '', 'open', '').map((r) => r.issue)).toEqual(['LAN-12', 'LAN-3', 'LAN-1']);
    expect(logic.ixRowsOf(rows, '', 'closed', '').map((r) => r.issue)).toEqual(['LAN-2']);
    expect(logic.ixRowsOf(rows, '', 'Outage', '').map((r) => r.issue)).toEqual(['LAN-3']);
    expect(logic.ixRowsOf(rows, '', 'all', 'Bug').map((r) => r.issue)).toEqual(['LAN-1']);
    expect(logic.ixKind(rows[2]!)).toBe('outage');
  });

  it('says each change of the history in words', () => {
    expect(logic.ixEvent({ toState: 'Backlog', toTitle: 'X', added: ['Bug'] })).toBe('Made the issue in Backlog. Added the label Bug');
    expect(logic.ixEvent({ fromState: 'Todo', toState: 'Live', fromAssignee: 'Sam', added: [], removed: ['A', 'B'] }))
      .toBe('Changed the state from Todo to Live. Removed Sam as the assignee. Removed the labels A, B');
    expect(logic.ixEvent({ fromPriority: 0, toPriority: 2, description: true, added: [], removed: [] })).toBe('Changed the priority to High. Changed the text');
    expect(logic.ixEvent({ added: [], removed: [] })).toBe('');
  });
});

describe('the page', () => {
  const data = { issues: [row(1, { labels: ['Bug'] }), row(2, { state: 'Live', stateType: 'completed', closed: true })], states: [{ name: 'Todo', kind: 'unstarted', closed: false }], copiedAt: '2026-12-21T23:55:00Z' };

  it('lists the open issues with their links, and offers New issue with the labels and assignees the issues use', () => {
    draw.find('', 'open', '');
    draw.open(null);
    const html = draw.html({ ...data, issues: [...data.issues, row(3, { assignee: 'Carl Sauder' })] });
    expect(html).toContain('href="#g/issues/LAN-1"');
    expect(html).not.toContain('href="#g/issues/LAN-2"');
    expect(html).not.toContain('Linear');
    expect(html).toContain('data-itwho="all" aria-pressed="false">All open <small>2</small>');
    expect(html).toContain('<details class="ixnew"><summary>New issue</summary><form class="ixform" data-ixnew>');
    expect(html).toContain('<option value="Bug">Bug</option>');
    expect(html).toContain('<datalist id="ix-people"><option value="Carl Sauder"></option></datalist>');
    expect(html).toContain('<button type="submit">File the issue</button>');
  });

  it('changes the open issue\'s state, assignee and priority, and takes a comment, each sending only what changed', () => {
    const d = { ...row(4), state: 'Deploying', stateType: 'started', assignee: 'Sam', priority: 2 };
    draw.open('LAN-4', d);
    const html = draw.html(data);
    expect(html).toContain('<form class="ixform" data-ixchange="LAN-4">');
    // A deploy's state shows as it is, and a person picks only the states a person may set.
    expect(html).toContain('<option value="Deploying" selected>Deploying</option><option value="Backlog">Backlog</option>');
    expect(html).toContain('value="Sam"');
    expect(html).toContain('<option value="2" selected>High</option>');
    expect(html).toContain('<form class="ixform" data-ixcomment="LAN-4">');
    expect(draw.actionOf('change', { state: 'Deploying', assignee: 'Sam', priority: '2' }, d)).toBeNull();
    expect(draw.actionOf('change', { state: 'Live', assignee: ' ', priority: '1' }, d)).toEqual({ kind: 'issue-change', issue: 'LAN-4', state: 'Live', assignee: null, priority: 1 });
    expect(draw.actionOf('comment', { body: '  ' }, d)).toBeNull();
    expect(draw.actionOf('comment', { body: 'Seen again.' }, d)).toEqual({ kind: 'issue-comment', issue: 'LAN-4', body: 'Seen again.' });
    expect(draw.actionOf('new', { title: ' Record closes ', description: 'd', priority: '3', label: 'Bug', assignee: '' }, null))
      .toEqual({ kind: 'issue-new', title: 'Record closes', description: 'd', priority: 3, labels: ['Bug'], assignee: null });
  });

  it('opens an issue at the side with its text, links, comments and history', () => {
    draw.open('LAN-1', { ...row(1), description: 'It **closes**.', links: [{ url: 'https://github.com/x/y/pull/9', title: 'PR 9' }],
      relations: [{ from: 'LAN-1', to: 'LAN-7', type: 'blocks' }], comments: [{ author: 'Sam', body: 'Seen <b>it</b>', at: '2026-12-02T00:00:00Z', parent: null }],
      events: [{ at: '2026-12-01T00:00:00Z', actor: 'Sam', fromState: 'Backlog', toState: 'Todo', added: [], removed: [] }] });
    const html = draw.html(data);
    expect(html).toContain('<aside class="ixpanel" aria-label="Issue LAN-1">');
    expect(html).toContain('It <strong>closes</strong>.');
    expect(html).toContain('>PR 9</a>');
    expect(html).toContain('<div>This issue blocks <a href="#g/issues/LAN-7">LAN-7</a></div>');
    expect(html).toContain('Seen &lt;b&gt;it&lt;/b&gt;');
    expect(html).toContain('Changed the state from Backlog to Todo.');
    draw.open('LAN-9', { error: 'There is no issue LAN-9.' });
    expect(draw.html(data)).toContain('There is no issue LAN-9.');
  });
});

describe('what the dashboard Worker serves of an issue', () => {
  it('reads an issue by its number', () => {
    expect(issueNumber('LAN-295')).toBe(295);
    expect(issueNumber('lan-7')).toBe(7);
    expect(issueNumber('12')).toBe(12);
    expect(issueNumber('LQ-12')).toBeNull();
    expect(issueNumber('0')).toBeNull();
  });

  it('shows a file only as a picture or film, by its own bytes', () => {
    const b = (...x: (number | string)[]) => new Uint8Array(x.flatMap((v) => (typeof v === 'string' ? [...v].map((c) => c.charCodeAt(0)) : [v])));
    expect(issueFileType(b(0x89, 'PNG', 0, 0, 0, 0))).toBe('image/png');
    expect(issueFileType(b(0xff, 0xd8, 0xff, 0))).toBe('image/jpeg');
    expect(issueFileType(b('GIF89a'))).toBe('image/gif');
    expect(issueFileType(b('RIFF', 0, 0, 0, 0, 'WEBP'))).toBe('image/webp');
    expect(issueFileType(b(0, 0, 0, 0x14, 'ftypqt  '))).toBe('video/quicktime');
    expect(issueFileType(b(0, 0, 0, 0x14, 'ftypisom'))).toBe('video/mp4');
    expect(issueFileType(b('<svg xmlns="http://www.w3.org/2000/svg"><script>'))).toBeNull();
    expect(issueFileType(b('%PDF-1.7'))).toBeNull();
    expect(ISSUE_FILE_PATH.test('org/a1/shot.png')).toBe(true);
    expect(ISSUE_FILE_PATH.test('org/a1/shot.png?x=1')).toBe(false);
  });
});
