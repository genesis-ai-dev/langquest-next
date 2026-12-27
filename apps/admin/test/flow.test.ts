import { describe, expect, it } from 'vitest';
import { FLOW_CSS, FLOW_LOGIC, FLOW_SCRIPT } from '../src/pageFlow';
import { ISSUE_SCRIPT } from '../src/pageIssues';

/**
 * The agents' lanes on a user issue's card (docs/decisions/2026-12-17-each-issue-card-shows-its-agents-and-tokens.md):
 * which lane each step and each Claude session goes in, what one box holds, and the tokens each box says.
 */

type Row = Record<string, unknown>;
interface Box { lane: string; at: number; titles: string[]; out: string; sessions: Row[]; tok: { own: number; kept: boolean; said: string }; runId: string | null }
interface Model { boxes: Box[]; lanes: { id: string; own: number; kept: boolean }[]; own: number; all: number; sessions: number; notKept: number }
const esc = `const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');`;
const logic = new Function(`${esc} ${FLOW_LOGIC}; return { flowModel, flowSvg, flowSaid, flLaneOf };`)() as {
  flowModel: (f: Row, issue: string) => Model;
  flowSvg: (m: Model, fmt: { time: (ms: number) => string; day: (ms: number) => string }) => string;
  flowSaid: (m: Model) => string;
  flLaneOf: (agent: string) => string;
};
const FMT = { time: (ms: number) => new Date(ms).toISOString().slice(11, 16), day: (ms: number) => new Date(ms).toISOString().slice(0, 10) };
const RUN = (n: number) => `https://github.com/genesis-ai-dev/langquest-next/actions/runs/${n}`;

/** LAN-508, much as it went on 17 December: the watch filed it, the fix team wrote a fix, a merge fixed it, a proof proved it. */
const FLOW = {
  issue: 'LAN-508',
  tokensSince: '2026-12-16T22:18:00Z',
  steps: [
    { at: '2026-12-17T01:40:51Z', kind: 'filed', detail: { family: 'ops' }, run: RUN(1) },
    { at: '2026-12-17T01:41:12Z', kind: 'handed', detail: {}, run: RUN(1) },
    { at: '2026-12-17T01:48:35Z', kind: 'fix', detail: { decision: 'waits', reason: 'touches' }, pr: 1295, run: RUN(1) },
    { at: '2026-12-17T02:17:01Z', kind: 'merged', detail: {}, pr: 1294 },
    { at: '2026-12-17T02:17:01Z', kind: 'state', detail: { state: 'Done' } },
    { at: '2026-12-17T02:17:02Z', kind: 'closed', detail: { state: 'Done' } }
  ],
  checks: [{ pr: 1294, firstAt: '2026-12-17T01:46:10Z', at: '2026-12-17T01:58:50Z', finding: 'fixed', run: RUN(2) }],
  notes: [],
  sessions: [
    { job: 11, run: 1, agent: 'watch', task: 'Claude looks', by: 'run', startedAt: '2026-12-17T01:38:51Z', completedAt: '2026-12-17T01:41:13Z', tokens: 1460584, share: 1, turns: 27, usd: 0.4 },
    { job: 12, run: 1, agent: 'fix team', task: 'LAN-508', by: 'task', startedAt: '2026-12-17T01:41:15Z', completedAt: '2026-12-17T01:46:27Z', tokens: 2066723, share: 1, turns: 30, usd: 1 },
    { job: 21, run: 2, agent: 'merge first look', task: null, by: 'look', startedAt: '2026-12-17T01:45:39Z', completedAt: '2026-12-17T01:46:14Z', tokens: 216779, share: 1, turns: 9, usd: 0.1 },
    { job: 22, run: 2, agent: 'merge proofs', task: 'research LAN-98 LAN-86 LAN-60 LAN-58 LAN-508', by: 'task', startedAt: '2026-12-17T01:46:40Z', completedAt: '2026-12-17T01:58:55Z', tokens: 7223439, share: 6, turns: 15, usd: 4 }
  ]
};

describe('the lanes of an issue', () => {
  it('puts a fault that a tutorial film shows in Claude\'s lane, not a person\'s', () => {
    const m = logic.flowModel({ issue: 'LAN-1', steps: [], notes: [{ at: '2026-12-16T22:26:00Z', claude: true, thread: false }] }, 'LAN-1');
    expect(m.boxes).toMatchObject([{ lane: 'other', titles: ['Claude\'s look at the tutorial films finds a fault of the app'] }]);
  });

  it('put each agent in its own lane, by the name its note gives', () => {
    expect(['watch', 'strategist', 'research team', 'fix team', 'fix team: web researcher', 'fix reviewer', 'merge first look', 'merge proofs', 'card answers'].map(logic.flLaneOf))
      .toEqual(['watch', 'strategist', 'research', 'fix', 'web', 'reviewer', 'firstlook', 'proofs', 'other']);
  });

  it('make one box of a lane\'s steps in one run, with that run\'s session and its tokens', () => {
    const m = logic.flowModel(FLOW, 'LAN-508');
    expect(m.boxes.map((b) => b.lane)).toEqual(['watch', 'fix', 'firstlook', 'proofs', 'github']);
    const fix = m.boxes[1]!;
    expect(fix.titles).toEqual(['Starts a try', 'Writes the fix. It waits for a person']);
    expect(fix.out).toBe('PR 1295');
    expect(fix.tok).toEqual({ own: 2066723, kept: true, said: '2,066,723 tokens' });
    // Linear's state and its close come with the merge: one box.
    expect(m.boxes[4]!.titles).toEqual(['Pull request 1294 merges', 'The issue moves to Done', 'The issue closes as Done']);
    expect(m.boxes[4]!.tok.said).toBe('No Claude');
  });

  it('give a session that checked several items at once only this issue\'s part, and say so', () => {
    const m = logic.flowModel(FLOW, 'LAN-508');
    const proof = m.boxes.find((b) => b.lane === 'proofs')!;
    expect(proof.titles).toEqual(['Proves it fixed']);
    expect(proof.tok.said).toBe('7,223,439 tokens for 6 items, about 1,203,907 for this one');
    expect(Math.round(m.own)).toBe(1460584 + 2066723 + 216779 + 1203907);
    expect(m.all).toBe(1460584 + 2066723 + 216779 + 7223439);
    expect(logic.flowSaid(m)).toContain('this count has only this issue');
  });

  it('say "Tokens not kept" for an agent\'s step from before the notes, and "No count yet" for one after them', () => {
    const old = logic.flowModel({ ...FLOW, sessions: [], steps: [{ at: '2026-12-11T21:03:46Z', kind: 'handed', detail: {}, run: RUN(9) }, { at: '2026-12-17T03:00:00Z', kind: 'handed', detail: {}, run: RUN(10) }], checks: [] }, 'LAN-414');
    expect(old.boxes.map((b) => b.tok.said)).toEqual(['Tokens not kept', 'No count yet']);
    expect(old.notKept).toBe(1);
    expect(logic.flowSaid(old)).toContain('Tokens not kept');
  });

  it('give a session no step names a box of its own, and a research item and an instruction theirs', () => {
    const m = logic.flowModel({
      found: { at: '2026-12-11T18:46:19Z', run: RUN(5) },
      notes: [{ at: '2026-12-16T22:26:00Z', thread: true, kind: 'a request to prove the cause and the merged fix' }],
      steps: [{ at: '2026-12-16T22:26:51Z', kind: 'taken', detail: {}, run: RUN(6) }],
      sessions: [
        { job: 1, run: 6, agent: 'fix team', task: 'LAN-414', startedAt: '2026-12-16T22:26:56Z', completedAt: '2026-12-16T22:36:53Z', tokens: 2992292, share: 1 },
        { job: 1, n: 1, run: 6, agent: 'fix team: web researcher', task: 'LAN-414', startedAt: '2026-12-16T22:26:56Z', completedAt: '2026-12-16T22:36:53Z', tokens: 136963, share: 1 }
      ],
      tokensSince: '2026-12-16T22:18:00Z'
    }, 'LAN-414');
    expect(m.boxes.map((b) => [b.lane, b.titles[0], b.tok.said])).toEqual([
      ['research', 'Finds the problem and files LAN-414', 'Tokens not kept'],
      ['you', 'A Claude thread sends a request to prove the cause and the merged fix', 'On the thread\'s own Claude plan'],
      ['fix', 'Starts on the instruction', '2,992,292 tokens'],
      ['web', 'Answers a question from the web', '136,963 tokens']
    ]);
  });

  it('draw every box, lane and arrow, with each word escaped and each link a run or pull request of this repository', () => {
    const m = logic.flowModel(FLOW, 'LAN-508');
    const svg = logic.flowSvg(m, FMT);
    expect(svg.match(/<foreignObject /g)!.length).toBe(5);
    expect(svg.match(/class="fl-arrow"/g)!.length).toBe(4);
    expect(svg).toContain('href="https://github.com/genesis-ai-dev/langquest-next/actions/runs/1"');
    expect(svg).toContain('>2026-12-17<');
    expect(svg).not.toContain('style=');
    // The lanes' names are a drawing of their own, which stays at the left while the steps scroll; a long name takes two lines.
    const [names, steps] = svg.slice(svg.indexOf('<div class="fl-rows">')).split('</svg>');
    expect(names).toContain('class="fl-svg fl-names"');
    expect(names!.match(/class="fl-lname"/g)!.length).toBe(m.lanes.length);
    expect(names).toContain('>GitHub and the</tspan><tspan x="12" dy="15">issues (no Claude)</tspan>');
    expect(steps).not.toContain('fl-lname');
    expect(FLOW_CSS).toMatch(/\.fl-svg\.fl-names \{ position: sticky; left: 0;[^}]*background: var\(--card\)/);
    const evil = logic.flowModel({ steps: [{ at: '2026-12-17T01:00:00Z', kind: 'state', detail: { state: '<img src=x onerror=alert(1)>' }, run: 'https://evil.example/actions/runs/1' }] }, 'LAN-1');
    const bad = logic.flowSvg(evil, FMT);
    expect(bad).not.toContain('<img');
    expect(bad).not.toContain('evil.example');
  });
});

describe('the dates over the diagram', () => {
  const at = (iso: string) => ({ at: iso, kind: 'state', detail: { state: 'Todo' }, run: null });
  const m = logic.flowModel({ steps: [at('2026-12-15T01:00:00Z'), at('2026-12-15T09:00:00Z'), at('2026-12-16T01:00:00Z'), at('2026-12-18T01:00:00Z')] }, 'LAN-1');
  const svg = logic.flowSvg(m, FMT);
  const [dates, rows] = svg.split('<div class="fl-rows">');

  it('are one row over the lanes: each day once, as wide as its steps, up to the line where the next day starts', () => {
    expect([...dates!.matchAll(/<span>([^<]*)<\/span>/g)].map((x) => x[1])).toEqual(['2026-12-15', '2026-12-16', '2026-12-18']);
    const [corner, ...wide] = [...dates!.matchAll(/ width="(\d+)"/g)].map((x) => Number(x[1]));
    const lines = [...rows!.matchAll(/class="fl-sep" x1="(\d+)"/g)].map((x) => Number(x[1]));
    expect(lines).toEqual([wide[0], wide[0]! + wide[1]!]);
    const [names, steps] = [...rows!.matchAll(/<svg class="fl-svg[^>]* width="(\d+)"/g)].map((x) => Number(x[1]));
    expect(corner).toBe(names);
    expect(wide.reduce((a, b) => a + b, 0)).toBe(steps);
  });

  it('stay at the top while the lanes scroll in their box, and a date stays beside the names while the steps scroll', () => {
    expect(FLOW_CSS).toMatch(/\.fl-scroll \{ overflow: auto; max-height: /);
    expect(FLOW_CSS).toMatch(/\.fl-days \{[^}]*position: sticky; top: 0;[^}]*background: var\(--card\)/);
    expect(FLOW_CSS).toMatch(/\.fl-day > span \{ position: sticky; left: 150px;/);
    expect(dates).toMatch(/<div class="fl-corner"><svg [^>]*width="150"/);
  });
});

describe('the button that shows the diagram', () => {
  /** The page's script on a page with no card. */
  const script = new Function('document', `${esc} ${FLOW_LOGIC}; const api = null; ${FLOW_SCRIPT}; return { flowHtml, flowBody, flowOpen, FLOWS };`)({ addEventListener: () => {} }) as {
    flowHtml: (issue: string | null) => string; flowBody: (issue: string) => string; flowOpen: Set<string>; FLOWS: Map<string, unknown>;
  };

  it('says what a tap does, and a card drawn again while the diagram is open keeps the diagram', () => {
    expect(script.flowHtml('LAN-508')).toContain('aria-expanded="false">Show the agents\' diagram</button>');
    expect(script.flowBody('LAN-508')).toBe('');
    script.flowOpen.add('LAN-508'); script.FLOWS.set('LAN-508', FLOW);
    expect(script.flowHtml('LAN-508')).toContain('aria-expanded="true">Hide the agents\' diagram</button>');
    expect(script.flowBody('LAN-508')).toContain('fl-names');
    expect(script.flowBody('LAN-9')).toBe('');
    expect(script.flowHtml(null)).toBe('');
  });

  it('is on the opened card, before Details, with the diagram under it', () => {
    const face = ISSUE_SCRIPT.slice(ISSUE_SCRIPT.indexOf('function faceCard(c) {'), ISSUE_SCRIPT.indexOf('function foldCard('));
    expect(face).toContain('flowHtml(c.flow) + flowBody(c.flow)');
    expect(face.indexOf('flowHtml(c.flow)')).toBeLessThan(face.indexOf('<summary>Details</summary>'));
  });
});
