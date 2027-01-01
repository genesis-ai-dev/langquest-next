import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import flow from '../../../scripts/flow.json';
import { answersOf, isOpen, issueWay, type FactPull, type IssueFacts } from '../../../server/issueWay';

/** The one rule: where an issue is and who acts next (server/issueWay.ts, docs/dashboard-truth.md "One rule"). */
const NOW = 1_800_000_000, HOUR = 3600;
const issue = (more: Partial<IssueFacts> = {}): IssueFacts => ({ n: 7, state: 'Backlog', type: 'backlog', made: NOW - 90 * 24 * HOUR, ...more });
const pull = (more: Partial<FactPull> = {}): FactPull => ({ n: 40, state: 'open', ...more });
const said = (more: Partial<IssueFacts>) => { const w = issueWay(issue(more), NOW); return `${w.who} ${w.stage}/${w.why}${w.pr ? ` ${w.pr}` : ''}`; };

describe('a closed issue', () => {
  it('waits on nobody, whatever its records say', () => {
    const left = { asked: 'person', fix: { decision: 'waits', pr: 40, at: NOW }, pulls: [pull()], next: NOW, queue: 'plan' } as const;
    expect(said({ ...left, pulls: [pull()], state: 'Live', type: 'completed' })).toBe('done closed/closed');
    expect(said({ ...left, pulls: [pull()], state: 'Canceled', type: 'canceled' })).toBe('done canceled/canceled');
    expect(said({ ...left, pulls: [pull()], state: 'Duplicate', type: 'duplicate' })).toBe('done canceled/canceled');
  });
  it('is not one whose deploy failed: a person looks at that', () => expect(said({ state: 'Outage', type: 'canceled' })).toBe('person live/outage'));
});

describe('an open pull request', () => {
  it('merges by itself, or at the end of its day', () => {
    expect(said({ pulls: [pull({ auto: true, checks: 'running' })] })).toBe('itself merge/merges 40');
    expect(said({ pulls: [pull({ team: true, mergesAt: NOW + HOUR })] })).toBe('itself day/day 40');
  });
  it('waits on a person when nothing merges it, also as a draft', () => {
    expect(said({ pulls: [pull()] })).toBe('person yes/read 40');
    expect(said({ pulls: [pull({ draft: true, mergesAt: NOW + HOUR })] })).toBe('person yes/read 40');
  });
  it('that cannot merge is the team\'s to repair, or the one who made it (1756, 2026-12-31: a conflict that nobody was told of)', () => {
    expect(said({ pulls: [pull({ auto: true, conflict: true, team: true })] })).toBe('claude merge/repairs 40');
    expect(said({ pulls: [pull({ mergesAt: NOW + HOUR, checks: 'failed', team: true })] })).toBe('claude day/repairs 40');
    expect(said({ pulls: [pull({ auto: true, checks: 'failed' })] })).toBe('person yes/stuck 40');
    // The team decided that it merges, and GitHub took it out of the merge queue.
    expect(said({ fix: { decision: 'merge', pr: 40, at: NOW }, pulls: [pull({ team: true })] })).toBe('claude merge/repairs 40');
  });
  it('that a person stopped in its day waits on a person, before GitHub says that it is a draft', () => {
    expect(said({ fix: { decision: 'waits', reason: 'instruction', pr: 40, at: NOW }, pulls: [pull({ team: true, mergesAt: NOW + HOUR })] })).toBe('person yes/read 40');
  });
  it('that Claude writes again is Claude\'s for 12 hours', () => {
    expect(said({ pulls: [pull({ draft: true, again: NOW - HOUR })] })).toBe('claude fix/again 40');
    expect(said({ pulls: [pull({ draft: true, again: NOW - 13 * HOUR })] })).toBe('person yes/read 40');
  });
  it('is the one of the team\'s record, else the newest', () => {
    const pulls = [pull({ n: 40 }), pull({ n: 41, auto: true })];
    expect(said({ pulls })).toBe('itself merge/merges 41');
    expect(said({ pulls, fix: { decision: 'waits', pr: 40, at: NOW } })).toBe('person yes/read 40');
  });
  it('of another change does not hold an issue whose own fix waits on its deploy (LAN-552, 2026-12-27)', () => {
    expect(said({ state: 'Deploying', type: 'started', fix: { decision: 'merge', pr: 40, at: NOW - HOUR }, pulls: [pull({ state: 'merged', ended: NOW - 2 * HOUR }), pull({ n: 41, draft: true })] })).toBe('itself live/deploys 40');
  });
  it('waits on Claude while a person\'s message has no answer', () => expect(said({ asked: 'person', pulls: [pull()] })).toBe('claude fix/told 40'));
});

describe('a pull request that ended', () => {
  const merged = (ago: number) => [pull({ state: 'merged', ended: NOW - ago })];
  it('goes live, also in the hour before the issue\'s state says so', () => {
    expect(said({ pulls: merged(0.5 * HOUR) })).toBe('itself live/deploys 40');
    expect(said({ state: 'Deploying', type: 'started', pulls: merged(5 * HOUR) })).toBe('itself live/deploys 40');
  });
  it('asks a person when the issue is open and no agent takes it (LAN-423 and LAN-629, 2026-12-31)', () => {
    expect(said({ pulls: merged(5 * HOUR) })).toBe('person answer/over 40');
    expect(said({ reopened: NOW - 14 * 24 * HOUR, fix: { decision: 'merge', pr: 40, at: NOW - 16 * 24 * HOUR }, pulls: merged(15 * 24 * HOUR) })).toBe('person answer/over 40');
    expect(said({ fix: { decision: 'waits', reason: 'mode', pr: 40, at: NOW - 9 * HOUR }, pulls: [pull({ state: 'closed', ended: NOW - HOUR })] })).toBe('person answer/over 40');
  });
  it('is an old story when an agent takes the issue again, or answered since', () => {
    expect(said({ pulls: merged(5 * HOUR), queue: 'back' })).toBe('claude fix/queued');
    expect(said({ pulls: merged(5 * HOUR), next: NOW + HOUR })).toBe('claude fix/plan');
    expect(said({ pulls: merged(5 * HOUR), fix: { decision: 'none', reason: 'decision', at: NOW - HOUR } })).toBe('person answer/choice');
  });
});

describe('an issue with no pull request', () => {
  it('is Claude\'s only when an agent has it: a run now, a planned try, or the agents\' own order', () => {
    expect(said({ tried: NOW - HOUR })).toBe('claude fix/working');
    expect(said({ next: NOW + 5 * HOUR, fix: { decision: 'none', reason: 'unconfirmed', at: NOW - HOUR } })).toBe('claude fix/plan');
    expect(said({ next: NOW + 5 * HOUR, fix: { decision: 'none', reason: 'reviewer', at: NOW - HOUR } })).toBe('claude fix/writesAgain');
    expect(issueWay(issue({ queue: 'research' }), NOW)).toEqual({ stage: 'fix', who: 'claude', why: 'queued', queue: 'research' });
    // LAN-221 was "Claude's" for months, and no run ever takes it.
    expect(said({ title: 'User issue', kinds: ['error'] })).toBe('person start/new');
  });
  it('asks a person when Claude stopped, asked a question, or its run ended with no word', () => {
    const none = (reason: string) => ({ fix: { decision: 'none', reason, at: NOW - HOUR } });
    expect(said(none('decision'))).toBe('person answer/choice');
    expect(said(none('not_a_bug'))).toBe('person answer/noBug');
    expect(said(none('unconfirmed'))).toBe('person answer/stopped');
    expect(said({ next: 'never', ...none('reviewer') })).toBe('person answer/stopped');
    expect(said({ tried: NOW - 5 * HOUR })).toBe('person answer/noAnswer');
    expect(said({ ask: true })).toBe('person answer/choice');
  });
  it('is in the agents\' line when only Claude\'s look at the films wrote the instruction: that is no person\'s message (LAN-677, 2026-12-31)', () => {
    const film = { decision: 'accepted', app: true };
    expect(issueWay(issue({ asked: 'claude', title: 'Tutorial feedback', film }), NOW)).toEqual({ stage: 'fix', who: 'claude', why: 'queued', queue: 'film' });
    expect(said({ asked: 'claude', taken: true, film })).toBe('claude fix/working');
    // The app must change, not the video: once the team answered, a person has it, not "Claude changes the video".
    expect(said({ title: 'Tutorial feedback', film, fix: { decision: 'none', reason: 'decision', at: NOW - HOUR } })).toBe('person answer/choice');
  });
  it('is a developer\'s while they work on it: the agents leave it alone', () => expect(said({ state: 'In Progress', type: 'started', next: NOW, queue: 'plan' })).toBe('person start/developer'));
  it('that opened again does not keep what Claude said before', () => {
    expect(said({ reopened: NOW - HOUR, fix: { decision: 'none', reason: 'not_a_bug', at: NOW - 9 * HOUR } })).toBe('person start/new');
  });
});

it('a video\'s problem waits on a person until they answer, then Claude changes the video', () => {
  const film = (f: NonNullable<IssueFacts['film']>) => said({ title: 'Tutorial feedback', film: f });
  expect(film({})).toBe('person vperson/video');
  expect(film({ decision: 'accepted' })).toBe('claude change/video-change');
  expect(film({ decision: 'accepted', waits: true })).toBe('person vperson/video');
  expect(film({ decision: 'accepted', fix: 'merged' })).toBe('itself live/deploys');
});

it('one pull request for five issues is one answer (LAN-694 to LAN-698, 2026-12-31)', () => {
  const five = [1, 2, 3, 4, 5].map((n) => issueWay(issue({ n, pulls: [pull()] }), NOW));
  expect(answersOf([...five, issueWay(issue({ n: 6, ask: true }), NOW), issueWay(issue({ n: 7, asked: 'person' }), NOW)])).toBe(2);
});

describe('for every set of facts', () => {
  const at = fc.integer({ min: NOW - 40 * 24 * HOUR, max: NOW });
  const pulls = fc.uniqueArray(fc.record({ n: fc.integer({ min: 1, max: 9 }), state: fc.constantFrom('open' as const, 'merged' as const, 'closed' as const), draft: fc.boolean(), team: fc.boolean(), auto: fc.boolean(),
    conflict: fc.boolean(), checks: fc.constantFrom('running' as const, 'failed' as const, 'passed' as const), mergesAt: at, again: at }, { requiredKeys: ['n', 'state'] }), { maxLength: 3, selector: (p) => p.n })
    .map((list) => list.map((p): FactPull => (p.state === 'open' ? p : { n: p.n, state: p.state, ended: NOW - p.n * HOUR })));
  const fix = fc.record({ decision: fc.constantFrom('merge', 'waits', 'none'), reason: fc.constantFrom('decision', 'not_a_bug', 'checks', 'mode'), pr: fc.integer({ min: 1, max: 9 }), at }, { requiredKeys: ['decision', 'at'] });
  const facts: fc.Arbitrary<IssueFacts> = fc.record({
    n: fc.integer({ min: 1, max: 999 }), made: at, reopened: at, asked: fc.constantFrom('person' as const, 'claude' as const), taken: fc.boolean(), tried: at, ask: fc.boolean(), next: fc.oneof(at, fc.constant('never' as const)), queue: fc.constantFrom('plan', 'back', 'research'), fix, pulls
  }, { requiredKeys: ['n', 'made'] }).chain((f) => fc.constantFrom<[string, string]>(['Backlog', 'backlog'], ['Todo', 'unstarted'], ['In Progress', 'started'], ['Deploying', 'started'], ['Live', 'completed'], ['Canceled', 'canceled'], ['Outage', 'canceled'])
    .map(([state, type]) => ({ ...f, state, type })));
  const stages = new Set(flow.stages.map((s) => s.id));

  it('answers one stage of the approved flow, and nobody acts on an issue exactly when it is closed', () => {
    fc.assert(fc.property(facts, (f) => {
      const w = issueWay(f, NOW);
      expect(stages.has(w.stage)).toBe(true);
      expect(w.who === 'done').toBe(!isOpen(f));
    }));
  });
  it('says Claude only when something in the facts starts Claude, and "by itself" only when nothing is in its way', () => {
    fc.assert(fc.property(facts, (f) => {
      const w = issueWay(f, NOW), pr = f.pulls?.find((p) => p.n === w.pr);
      if (w.who === 'claude') expect(!!f.asked || !!f.queue || typeof f.next === 'number' || f.tried !== undefined || !!pr?.team || pr?.again !== undefined).toBe(true);
      if (w.why === 'merges' || w.why === 'day') expect(!!pr && !pr.conflict && pr.checks !== 'failed' && !pr.draft).toBe(true);
      if (w.why === 'read' || w.why === 'stuck') expect(pr?.state).toBe('open');
      if (w.why === 'over') expect(pr?.state).not.toBe('open');
    }));
  });
});
