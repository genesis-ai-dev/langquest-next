import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  ACTS, APPROVED_MARK, causeProven, cut, changesOf, claimStops, decisionLines, DEFAULT_PLAN, EFFORTS, gate as gateOf, isJpeg, isTest, LABELS, logTail, MERGE_MARK, mergeSaidAt, MODELS, filmsMergeAlone, MERGE_TRIES, nextStep, OPEN_HOURS,
  ENDED, NEXT_HOURS, READS_LIMITS, READS_LOGS, runEnd, NEXT_LIMITS, nextOf, pathRefusal, smallBudgetRaise, PICTURES, PLAN_TRIES, planNext, planOf, PROBE_DIRS, REASONS, reviewNeeded as reviewNeededOf, RETRY_REASONS, retryOf, fixTryOf, saysAskFirst, saysMerge, TEAM_WORKS, TRIES, triesOf, VERDICTS, verdictOf, waitingBody, withTry
} from './agent-team.mjs';
import { FLOW } from './flow.mjs';
import type { Flow } from './flow-code.mjs';
import * as model from '../server/userIssues';

// The limits and the rules of a flow that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('./flow.mjs', () => import('./testFlow'));
vi.mock('./flow.json', () => import('./testFlow.json'));

/** The agent team's rule, in code (docs/agent-team.md, docs/decisions/2026-11-19-an-agent-team-fixes-user-issues.md). */

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

const verdict = (over: Record<string, unknown> = {}) => verdictOf({
  verdict: 'fix', cause: 'save() closes the file before the last part is written.', proof: 'recorder.test.ts fails without the change.', why: '', ...over
});
const CHANGES = [{ file: 'apps/mobile/src/recording/recorder.ts', lines: 6 }, { file: 'apps/mobile/test/recorder.test.ts', lines: 20 }];
const PASSED = { typecheck: 'passed', tests: 'passed' };
const AGREES = { ok: true, why: 'The change does what it says.' };
/** What a simulated phone showed of a fix for phones, as these changes to the recorder are (phoneFirst.test.ts). */
const ON_PHONE = { seen: { id: 1, phones: ['Android emulator'], run: null }, picture: true, before: true, why: null };
const all = (over: Record<string, unknown> = {}) => ({ mode: 'on', verdict: verdict(), changes: CHANGES, checks: PASSED, vet: AGREES, phone: ON_PHONE, ...over });

/** The approved flow with another end for a good fix: `mode` on, it merges alone when no rule sends it to a person; `films` off, a film fault too waits. */
function flowWith({ mode = 'ask', films }: { mode?: unknown; films?: unknown }): Flow {
  const flow = structuredClone(FLOW);
  const may = flow.stages.find((s) => s.id === 'may')!;
  if (mode === 'on') may.otherwise = 'alone';
  if (films !== 'on') may.rules = may.rules!.map((g) => ({ ...g, any: g.any.filter((r) => r.is !== 'film') }));
  return flow;
}
type Input = Record<string, unknown> & { mode?: unknown; films?: unknown };
const gate = ({ mode, films, ...input }: Input) => gateOf(input, flowWith({ mode, films }));
const reviewNeeded = ({ mode, films, ...input }: Input) => reviewNeededOf(input, flowWith({ mode, films }));

describe('the flow', () => {
  it('is a file no draft fix may change, nor the rule itself', async () => {
    const { fixRefusal } = await import('./user-issues.mjs');
    for (const p of ['scripts/flow.json', 'scripts/flow.mjs', 'scripts/flow-code.mjs', 'scripts/flow-code.d.mts', 'scripts/agent-team.mjs', '.github/workflows/user-issues.yml']) expect(fixRefusal([p], 10), p).toMatch(/which a draft fix may not$/);
  });

  it('says where a change goes, and the limits', () => {
    // As approved on main: a good fix waits for a person, a plain film fault merges alone.
    expect(gateOf(all({ mode: undefined })).reason).toBe('mode');
    expect(filmsMergeAlone()).toBe(true);
    expect(filmsMergeAlone(flowWith({ films: 'off' }))).toBe(false);
    expect([TEAM_WORKS, TRIES, PLAN_TRIES, MERGE_TRIES, OPEN_HOURS]).toEqual([true, 3, 3, 3, 24]);
    const change = (to: (flow: Flow) => void) => { const flow = flowWith({ mode: 'on' }); to(flow); return flow; };
    const stage = (flow: Flow, id: string) => flow.stages.find((s) => s.id === id)!;
    // A rule that leaves the flow holds nothing any more.
    const noClaim = change((f) => { stage(f, 'may').rules![0]!.any = stage(f, 'may').rules![0]!.any.filter((r) => r.is !== 'claimed'); });
    expect(gateOf({ ...all(), claimed: true }, noClaim).merge).toBe(true);
    // With no check "May it merge", each good fix goes to a person.
    const noMay = change((f) => { stage(f, 'tests').exits.find((e) => e.id === 'yes')!.to = 'yes'; f.stages = f.stages.filter((s) => s.id !== 'may'); });
    expect(gateOf(all(), noMay)).toMatchObject({ merge: false, reason: 'mode' });
    // Whatever the flow says, a change to what keeps the teams' data safe does not merge alone.
    const open = change((f) => { stage(f, 'may').rules = []; });
    expect(gateOf({ ...all(), changes: [...CHANGES, { file: 'supabase/migrations/1_x.sql', lines: 3 }] }, open).reason).toBe('paths');
    // A fix that did not pass goes where the line goes.
    const toPerson = change((f) => { stage(f, 'tests').exits.find((e) => e.id === 'no')!.to = 'yes'; });
    const refused = { decision: { merge: false, reason: 'reviewer', why: 'x' }, verdict: verdict() };
    expect(retryOf(refused, toPerson)).toBeNull();
    expect(retryOf(refused)).not.toBeNull();
    expect(retryOf({ ...refused, tryNo: 3 }, change((f) => { stage(f, 'fix').settings['tries'] = '5'; }))).not.toBeNull();
  });
});

describe('a text cut to its column', () => {
  it('ends at the last whole sentence that fits, never in a word', () => {
    expect(cut('Short.', 600)).toBe('Short.');
    expect(cut('One two three. Four five six. Seven eight nine.', 35)).toBe('One two three. Four five six.');
    expect(cut('x'.repeat(50), 20)).toBe(`${'x'.repeat(19)}…`);
    expect(cut('A. ' + 'y'.repeat(40), 20)).toBe(`A. ${'y'.repeat(16)}…`);
  });
});

describe('the manager', () => {
  it('runs on the model and effort the coordinator chose, or the default', () => {
    expect(planOf({ model: 'sonnet', effort: 'low' })).toEqual({ model: 'sonnet', effort: 'low' });
    expect(planOf({ model: 'gpt', effort: 'max' })).toEqual(DEFAULT_PLAN);
    expect(planOf(null)).toEqual(DEFAULT_PLAN);
    expect(planOf({ model: 'opus; rm -rf', effort: ['low'] })).toEqual(DEFAULT_PLAN);
    expect(MODELS).toEqual([...model.FIX_MODELS]);
    expect(EFFORTS).toEqual([...model.FIX_EFFORTS]);
  });

  it('gives a verdict the script checks: an odd one waits for a developer', () => {
    expect(VERDICTS).toEqual([...model.FIX_VERDICTS]);
    expect(verdictOf({ verdict: 'merge it now' }).verdict).toBe('review');
    expect(verdictOf(null)).toEqual({ verdict: 'review', cause: '', proof: '', why: '', twins: '', display: false, looks: false, onPhone: false, noPhone: '', askFirst: false, next: null });
    expect(verdictOf({ display: 'yes' }).display).toBe(false);
    expect(verdictOf({ verdict: 'fix', cause: ' a\nb ', twins: 'x'.repeat(5000) })).toMatchObject({ cause: 'a b', twins: expect.stringMatching(/^x{999}…$/) });
    expect(causeProven(verdict())).toBe(true);
    expect(causeProven(verdict({ proof: '' }))).toBe(false);
    expect(causeProven(verdict({ cause: 'A race.' }))).toBe(false);
  });
});

describe('when the cause is not proven yet', () => {
  it('reads what the manager does next, cut, with its hours held between the next run and a week', () => {
    expect(nextOf(null)).toBeNull();
    expect(nextOf({ do: '  ' })).toBeNull();
    expect(nextOf({ do: ' Run a probe\nof the sync. ', steps: 'x'.repeat(900), inHours: 0.01, probeAt: 'packages/sync/test' }))
      .toEqual({ do: 'Run a probe of the sync.', steps: expect.stringMatching(/^x{599}…$/), inHours: NEXT_HOURS.min, probeAt: 'packages/sync/test', reads: [] });
    // The reads the next try starts with: read-only statements only, the same limits as the server.
    expect(nextOf({ do: 'Read.', reads: ['select 1', 'update x set y = 1', 'x'.repeat(10), 'select ' + 'x'.repeat(2000), 7] })?.reads).toEqual(['select 1']);
    // Logs, as prod-read.mjs takes them; never a second command or a value with a space.
    expect(nextOf({ do: 'Read.', reads: ['--logs worker-logs worker=langquest-next minutes=120', '--logs eas-builds', '--logs x; rm -rf /', '--logs supabase-logs sql=select 1', '--logs'] })?.reads)
      .toEqual(['--logs worker-logs worker=langquest-next minutes=120', '--logs eas-builds']);
    expect(READS_LIMITS).toEqual({ ...model.PLAN_READS });
    expect(READS_LOGS.source).toBe(model.PLAN_READS_LOGS.source);
    expect(nextOf({ do: 'Read production.', inHours: 9999 })).toMatchObject({ inHours: NEXT_HOURS.max, probeAt: null });
    expect(nextOf({ do: 'Read production.', inHours: 'soon' })).toMatchObject({ inHours: 1 });
    // A probe runs only in a folder of tests: never a path a manager makes up.
    expect(nextOf({ do: 'Probe.', probeAt: '../.github' })?.probeAt).toBeNull();
    expect(nextOf({ do: 'x'.repeat(500) })?.do).toHaveLength(NEXT_LIMITS.do);
    expect(verdictOf({ verdict: 'unconfirmed', next: { do: 'Probe.', inHours: 2 } }).next).toMatchObject({ do: 'Probe.', inHours: 2 });
  });

  it('never leaves an unproven cause without a next step', () => {
    expect(planNext(verdictOf({ verdict: 'unconfirmed' }))).toMatchObject({ do: expect.stringMatching(/^Claude tries again/), inHours: 1 });
    expect(planNext({ ...verdictOf({}), ended: true })).toBe(ENDED.next);
    expect(planNext(verdictOf({ verdict: 'unconfirmed', next: { do: 'Probe.', inHours: 3 } }))).toMatchObject({ do: 'Probe.', inHours: 3 });
    // A timing the plan needs is a change a developer reads: it keeps its next step.
    expect(planNext(verdictOf({ verdict: 'review', next: { do: 'After the merge, read 50 records.', inHours: 48 } }))).toMatchObject({ inHours: 48 });
    expect(planNext(verdictOf({ verdict: 'fix' }))).toBeNull();
    expect(gate({ verdict: verdictOf({ verdict: 'unconfirmed' }) })).toMatchObject({ reason: 'unconfirmed', why: expect.stringMatching(/not proven yet/) });
  });

  it('holds the same numbers as the server and the folders the job check runs a probe in', () => {
    expect(NEXT_HOURS).toEqual({ ...model.PLAN_HOURS });
    expect(NEXT_LIMITS.do).toBe(model.PLAN_TEXT.next);
    expect(NEXT_LIMITS.steps).toBe(model.PLAN_TEXT.steps);
    expect(PLAN_TRIES).toBe(model.PLAN_TRIES);
    const workflow = read('.github/workflows/user-issues.yml');
    expect(workflow).toContain(`const ok=${JSON.stringify(PROBE_DIRS)};`);
  });
});

describe('how the manager\'s run ended', () => {
  it('says only names and numbers: its end, turns, refused tools, workers in the background and fix.json', () => {
    const tool = (bg?: boolean) => ({ type: 'tool_use', name: 'Agent', input: { prompt: 'secret words', ...(bg === undefined ? {} : { run_in_background: bg }) } });
    const messages = [
      { type: 'assistant', message: { content: [tool(), tool(true), tool(false), { type: 'text', text: 'people wrote this' }] } },
      { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: {} }] } },
      { type: 'result', subtype: 'success', num_turns: 30, permission_denials: [{ tool_name: 'Bash' }, { tool_name: 'Bash' }] }
    ];
    const e = runEnd(messages, false);
    expect(e).toEqual({ fix: 'missing', line: 'end: success; turns: 30; refused: 2 (Bash); workers: 1 waited for, 2 in the background; fix.json: missing' });
    expect(e.line).not.toMatch(/secret|people/);
    expect(runEnd(null, true)).toEqual({ fix: 'written', line: 'end: unknown; turns: 0; refused: 0 (none); workers: 0 waited for, 0 in the background; fix.json: written' });
  });

  it('goes on in the same session, once, when the manager wrote no fix.json, and never stops the patch step', () => {
    const yml = read('.github/workflows/user-issues.yml');
    expect(yml).toContain('run: node "$RUNNER_TEMP/watch/agent-team.mjs" run-end "$OUT" /srv/agent/repo/.user-issues/fix.json >> "$GITHUB_OUTPUT"');
    expect(yml).toContain("if: ${{ always() && steps.ended.outputs.fix == 'missing' && steps.manager.outputs.session_id != '' }}");
    expect(yml).toContain('AGENT_RESUME: ${{ steps.manager.outputs.session_id }}');
    const step = yml.slice(yml.indexOf('- name: The manager writes its verdict'), yml.indexOf('- name: The change, as a patch'));
    expect(step).toContain('continue-on-error: true');
    expect(yml).toContain('each with run_in_background: false, and wait for each answer');
  });
});

describe('a new fix that did not pass', () => {
  const stopped = (reason: string) => ({ merge: false, reason, why: `stopped: ${reason}` });
  const fix = { verdict: 'fix' };

  it('is written again for a failed check, a missing proof or the reviewer, up to 3 tries (Caleb Koster, 2026-12-11)', () => {
    expect(RETRY_REASONS).toEqual(['checks', 'cause', 'reviewer']);
    const two = retryOf({ decision: stopped('reviewer'), verdict: fix, tryNo: 1 })!;
    expect(two.do).toMatch(/^Claude writes the fix again \(try 2 of 3\)/);
    expect(two).toMatchObject({ steps: 'stopped: reviewer', inHours: 0.25, probeAt: null, reads: [] });
    expect(two.do.length).toBeLessThanOrEqual(NEXT_LIMITS.do);
    expect(fixTryOf({ next: two.do })).toBe(2);
    const three = retryOf({ decision: stopped('checks'), verdict: fix, tryNo: fixTryOf({ next: two.do }) })!;
    expect(fixTryOf({ next: three.do })).toBe(3);
    // The third try is the last: then it waits for a developer.
    expect(retryOf({ decision: stopped('cause'), verdict: fix, tryNo: 3 })).toBeNull();
    expect(retryOf({ decision: stopped('reviewer'), verdict: fix, tryNo: TRIES })).toBeNull();
  });

  it('starts from the first try when the last plan was not a retry', () => {
    expect(fixTryOf(null)).toBe(1);
    expect(fixTryOf({ next: 'Claude tries again: it reads production.' })).toBe(1);
  });

  it('waits for a developer at once when a developer is in it, or another reason holds it', () => {
    expect(retryOf({ decision: { merge: true, reason: null, why: '' }, verdict: fix })).toBeNull();
    for (const reason of ['paths', 'decision', 'review', 'mode', 'instruction', 'claimed', 'app', 'not_a_bug', 'unconfirmed']) {
      expect(retryOf({ decision: stopped(reason), verdict: fix }), reason).toBeNull();
    }
    expect(retryOf({ decision: stopped('checks'), verdict: fix, instructed: true })).toBeNull();
    expect(retryOf({ decision: stopped('checks'), verdict: fix, claimed: true })).toBeNull();
    expect(retryOf({ decision: stopped('checks'), verdict: fix, repair: true })).toBeNull();
    // The reviewer and the proof matter only for a fix the manager judged its own to merge; a failing check always does.
    expect(retryOf({ decision: stopped('reviewer'), verdict: { verdict: 'review' } })).toBeNull();
    expect(retryOf({ decision: stopped('checks'), verdict: { verdict: 'review' } })).not.toBeNull();
  });
});

describe('the gate', () => {
  it('holds every fix on an issue a developer claimed for that developer, unless the developer said to merge it', () => {
    const fixIt = { go: true, instructed: true, mode: 'ask' };
    expect(gate(all({ claimed: true }))).toMatchObject({ merge: false, reason: 'claimed', why: expect.stringContaining('the developer reads it and merges it') });
    // Fix it on a tutorial video's card is no yes on a claimed issue.
    expect(gate(all({ ...fixIt, claimed: true }))).toMatchObject({ merge: false, reason: 'claimed' });
    // The developer's own "merge it" on the card still merges the draft fix as it is.
    expect(gate(all({ claimed: true, instructed: true, approved: true, verdict: verdict({ verdict: 'approved' }) })).merge).toBe(true);
    // A claimed issue's change is not read by the reviewer: it waits for the developer either way.
    expect(reviewNeeded({ verdict: verdict(), changes: CHANGES, checks: PASSED, claimed: true })).toBe(false);
  });

  it('lets a fix merge without a person only when every part of the rule holds', () => {
    expect(gate(all())).toEqual({ merge: true, reason: null, why: 'The change does what it says.' });
    // No limit on its size, and none on how many merge in a day.
    expect(gate(all({ changes: [{ file: 'apps/mobile/src/a.ts', lines: 4000 }, ...Array.from({ length: 40 }, (_, i) => ({ file: `apps/mobile/test/t${i}.test.ts`, lines: 90 }))] })).merge).toBe(true);
  });

  it('says one fixed reason when a fix waits, in the order a developer would ask', () => {
    const reason = (over: Record<string, unknown>) => gate(all(over)).reason;
    expect(reason({ mode: 'ask' })).toBe('mode');
    expect(reason({ mode: 'off' })).toBe('mode');
    expect(reason({ mode: undefined })).toBe('mode');
    expect(reason({ verdict: null })).toBe('unconfirmed');
    expect(reason({ changes: [] })).toBe('unconfirmed');
    expect(reason({ changes: [], verdict: verdict({ verdict: 'not_a_bug' }) })).toBe('not_a_bug');
    expect(reason({ changes: [], verdict: verdict({ verdict: 'decision' }) })).toBe('decision');
    expect(reason({ verdict: verdict({ verdict: 'decision' }) })).toBe('decision');
    expect(reason({ verdict: verdict({ verdict: 'review' }) })).toBe('review');
    expect(reason({ verdict: verdict({ verdict: 'unconfirmed' }) })).toBe('review');
    // `approved` is a developer's word, which the script checks; the manager's verdict alone merges nothing.
    expect(reason({ verdict: verdict({ verdict: 'approved' }) })).toBe('review');
    expect(reason({ verdict: verdict({ proof: '' }) })).toBe('cause');
    expect(reason({ changes: [CHANGES[0]] })).toBe('cause');
    expect(reason({ changes: [CHANGES[0], { file: 'apps/mobile/test/recorder.test.ts', lines: 0 }] })).toBe('cause');
    expect(reason({ changes: [...CHANGES, { file: 'supabase/migrations/20261119000001_x.sql', lines: 3 }] })).toBe('paths');
    expect(reason({ checks: { typecheck: 'failed', tests: 'passed' } })).toBe('checks');
    expect(reason({ checks: { typecheck: 'passed', tests: 'none' } })).toBe('checks');
    expect(reason({ checks: { typecheck: 'passed', tests: 'not run' } })).toBe('checks');
    expect(reason({ vet: null })).toBe('reviewer');
    expect(reason({ vet: { ok: false, why: 'It also changes what a tap does.' } })).toBe('reviewer');
    expect(reason({ instructed: true })).toBe('instruction');
    expect(reason({ app: false })).toBe('app');
    expect(reason({ claimed: true })).toBe('claimed');
    // Every reason is one the Worker keeps and the ops dashboard can say.
    expect(REASONS).toEqual([...model.FIX_REASONS]);
    expect(gate(all({ mode: 'ask' })).why).toContain('passed every other part of the rule');
  });

  it('takes Fix it on a tutorial video\'s card as the yes, and keeps every other part of the rule', () => {
    // docs/decisions/2026-11-21-fix-it-sends-a-video-suggestion-to-the-agent-team.md: no Merge tap.
    const fixIt = { instructed: true, go: true, mode: 'ask' };
    expect(gate(all(fixIt))).toMatchObject({ merge: true, reason: null, why: expect.stringContaining('Fix it on a tutorial video') });
    // A repair of that fix, with no new instruction, merges on the same yes.
    expect(gate(all({ go: true, mode: 'ask' })).merge).toBe(true);
    // Every other part of the rule holds it.
    expect(gate(all({ ...fixIt, verdict: verdict({ verdict: 'review' }) })).reason).toBe('review');
    expect(gate(all({ ...fixIt, verdict: verdict({ verdict: 'decision' }) })).reason).toBe('decision');
    expect(gate(all({ ...fixIt, verdict: verdict({ proof: '' }) })).reason).toBe('cause');
    expect(gate(all({ ...fixIt, changes: [CHANGES[0]] })).reason).toBe('cause');
    expect(gate(all({ ...fixIt, changes: [...CHANGES, { file: 'supabase/migrations/1_x.sql', lines: 3 }] })).reason).toBe('paths');
    expect(gate(all({ ...fixIt, changes: [...CHANGES, { file: 'apps/mobile/src/sync/pull.ts', lines: 3 }] })).reason).toBe('paths');
    expect(gate(all({ ...fixIt, checks: { typecheck: 'passed', tests: 'not run' } })).reason).toBe('checks');
    expect(gate(all({ ...fixIt, vet: null })).reason).toBe('reviewer');
    expect(gate(all({ ...fixIt, vet: { ok: false, why: 'It changes more than was asked.' } })).reason).toBe('reviewer');
    expect(gate(all({ ...fixIt, app: false })).reason).toBe('app');
    // "Ask me first": from Fix it's box or the words, or as the manager reads them.
    expect(gate(all({ ...fixIt, askFirst: true }))).toMatchObject({ merge: false, reason: 'instruction', why: expect.stringContaining('see the change before it merges') });
    expect(gate(all({ ...fixIt, verdict: verdict({ askFirst: true }) })).reason).toBe('instruction');
    // Then "merge it" on the card merges the draft fix as it is.
    expect(gate(all({ ...fixIt, askFirst: true, approved: true, verdict: verdict({ verdict: 'approved' }) })).merge).toBe(true);
    // Without go, an instruction still waits for the developer who sent it.
    expect(gate(all({ instructed: true, mode: 'on' })).reason).toBe('instruction');
  });

  it('merges the fix of a fault a film check found on the same rule, and only while films is on', () => {
    // docs/decisions/2026-12-22-film-checks-hand-app-faults-to-the-fix-team.md: no person said yes to it.
    const film = { instructed: true, go: true, byClaude: true, films: 'on', mode: 'ask' };
    expect(gate(all(film))).toMatchObject({ merge: true, reason: null, why: expect.stringContaining('found this fault in a tutorial film') });
    for (const films of ['ask', undefined, true]) expect(gate(all({ ...film, films }))).toMatchObject({ merge: false, reason: 'mode' });
    // The reviewer reads it either way, so it is ready for the developer.
    expect(reviewNeeded({ ...film, films: 'ask', verdict: verdict(), changes: CHANGES, checks: PASSED, phone: ON_PHONE })).toBe(true);
    // A choice, an unproven cause, a path, the reviewer, a claim: each part of the rule holds it as before.
    expect(gate(all({ ...film, verdict: verdict({ verdict: 'decision', why: 'Two places fit the button.' }) })).reason).toBe('decision');
    expect(gate(all({ ...film, verdict: verdict({ askFirst: true }) })).reason).toBe('review');
    expect(gate(all({ ...film, verdict: verdict({ display: true }), pictures: { before: true, after: false } })).reason).toBe('cause');
    expect(gate(all({ ...film, changes: [...CHANGES, { file: 'apps/mobile/src/sync/pull.ts', lines: 3 }] })).reason).toBe('paths');
    expect(gate(all({ ...film, vet: { ok: false, why: 'It moves the button to a new place.' } })).reason).toBe('reviewer');
    expect(gate(all({ ...film, claimed: true })).reason).toBe('claimed');
  });

  it('reads "ask me first" in an admin\'s words', () => {
    for (const t of ['Ask me first.', 'Fix it but wait for my yes', 'show me before it merges', 'Don\'t merge it, I want to look', 'Do not auto-merge this one',
      'Let me see the change first', 'I need my approval on this', 'hold the merge', 'Check with me before it goes in']) expect(saysAskFirst([t]), t).toBe(true);
    for (const t of ['Fix the capital in the app, then film it again.', 'Use "Faire l\'approbation finale".', 'merge it',
      'Fix it, from the Tutorial videos page of the ops dashboard. Change the app (its code, its words or the library), not the video. The video "x" (fr) is filmed again once the change is in main.']) expect(saysAskFirst([t]), t).toBe(false);
    expect(saysAskFirst(undefined)).toBe(false);
  });

  it('merges the draft fix a developer read when they say so on the ops dashboard, and never with failing checks', () => {
    const approved = { instructed: true, approved: true, verdict: verdict({ verdict: 'approved' }), vet: null, mode: 'ask' };
    expect(gate(all(approved))).toEqual({ merge: true, approved: true, reason: null, why: 'A developer said to merge it on the ops dashboard.' });
    expect(gate(all({ ...approved, checks: { typecheck: 'passed', tests: 'failed' } })).reason).toBe('checks');
    expect(gate(all({ ...approved, app: false })).reason).toBe('app');
    expect(saysMerge(['Move the wait.', 'Looks good, merge it.'])).toBe(true);
    expect(saysMerge(['Move the wait before the emerge call.'])).toBe(false);
    expect(saysMerge(undefined)).toBe(false);
  });

  it('keeps a "merge it" when Claude changed the code after it, once the reviewer finds the same fix in it', () => {
    const same = { approved: true, again: true, verdict: verdict({ verdict: 'approved' }), vet: { ok: true, why: 'Only one line moved.' }, mode: 'ask' };
    const kept = gate(all(same));
    expect(kept).toMatchObject({ merge: true, approved: true, reason: null });
    expect(kept.why).toContain('Only one line moved.');
    // After an instruction, on a claimed issue, and over a path that the team never merges on its own: a person said yes to it.
    const sql = [...CHANGES, { file: 'supabase/migrations/20261231000000_x.sql', lines: 9 }];
    expect(gate(all({ ...same, instructed: true, claimed: true, changes: sql })).merge).toBe(true);
    // Nobody read this code yet: no reviewer, a reviewer who finds another fix, or tests that did not run hold it.
    expect(gate(all({ ...same, vet: null }))).toMatchObject({ merge: false, reason: 'reviewer' });
    const other = gate(all({ ...same, vet: { ok: false, why: 'The button is gone now.' } }));
    expect(other).toMatchObject({ merge: false, reason: 'reviewer' });
    expect(other.why).toContain('The button is gone now.');
    expect(gate(all({ ...same, checks: { typecheck: 'not run', tests: 'not run' } })).reason).toBe('checks');
    expect(gate(all({ ...same, checks: { typecheck: 'passed', tests: 'failed' } })).reason).toBe('checks');
    expect(gate(all({ ...same, checks: { typecheck: 'passed', tests: 'none' } })).merge).toBe(true);
    expect(gate(all({ ...same, app: false })).reason).toBe('app');
    // The reviewer reads it, which it does not do for a version the person read themselves.
    expect(reviewNeeded({ ...all(same), vet: null })).toBe(true);
    expect(reviewNeeded({ ...all({ ...same, again: false }), vet: null })).toBe(false);
  });

  it('finds the "merge it" that still stands: a person\'s last one, until they take it back', () => {
    const at = (hour: number) => `2026-12-22T${String(hour).padStart(2, '0')}:29:49.080362+00:00`;
    const yes = { at: at(9), text: 'merge it' };
    expect(mergeSaidAt([yes])).toBe('2026-12-22T09:29:49.080Z');
    // A question or a change they asked for later does not take it back: the reviewer sees whether the fix differs.
    expect(mergeSaidAt([{ at: at(11), text: 'Is the delete on another thread?' }, yes])).toBe('2026-12-22T09:29:49.080Z');
    expect(mergeSaidAt([yes, { at: at(12), text: 'merge it' }])).toBe('2026-12-22T12:29:49.080Z');
    expect(mergeSaidAt([yes, { at: at(10), text: 'Wait, don\'t merge it yet.' }])).toBeNull();
    expect(mergeSaidAt([{ at: at(8), text: 'Show me first.' }, yes])).toBe('2026-12-22T09:29:49.080Z');
    // Only a person's own words.
    expect(mergeSaidAt([{ ...yes, thread: 'octocat' }, { ...yes, claude: true }])).toBeNull();
    expect(mergeSaidAt([{ text: 'merge it' }, { at: 'soon', text: 'merge it' }, null])).toBeNull();
    expect(mergeSaidAt(undefined)).toBeNull();
  });

  it('takes two pictures of the screen as the proof of a display fix, in place of a test', () => {
    const display = { verdict: verdict({ display: true, proof: 'Before: the label of Save is cut off. After: the whole word shows.' }), changes: [{ file: 'apps/mobile/src/ui/kit.tsx', lines: 2 }] };
    const both = { before: true, after: true };
    expect(gate(all({ ...display, pictures: both, checks: { typecheck: 'passed', tests: 'none' } })).merge).toBe(true);
    expect(gate(all({ ...display, pictures: both })).merge).toBe(true);
    expect(gate(all({ ...display, pictures: { before: true, after: false } }))).toMatchObject({ merge: false, reason: 'cause' });
    expect(gate(all({ ...display })).reason).toBe('cause');
    expect(gate(all({ ...display, pictures: both, checks: { typecheck: 'passed', tests: 'failed' } })).reason).toBe('checks');
    expect(gate(all({ ...display, pictures: both, checks: { typecheck: 'not run', tests: 'none' } })).reason).toBe('checks');
    // The other parts of the rule hold as for any fix: the paths, the reviewer, the mode.
    expect(gate(all({ ...display, pictures: both, changes: [{ file: 'apps/mobile/app.json', lines: 1 }] })).reason).toBe('paths');
    expect(gate(all({ ...display, pictures: both, vet: { ok: false, why: 'The second picture also moves the title.' } })).reason).toBe('reviewer');
    expect(gate(all({ ...display, pictures: both, mode: 'ask' })).reason).toBe('mode');
    // Pictures do not stand in for a test on a fix that is not a display fix.
    expect(gate(all({ changes: [CHANGES[0]], pictures: both })).reason).toBe('cause');
    expect(reviewNeeded({ ...display, checks: { typecheck: 'passed', tests: 'none' }, pictures: both })).toBe(true);
    // The picture job runs the change's code: a file counts only when it is a JPEG of a sane size.
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);
    expect(isJpeg(jpeg)).toBe(true);
    expect(isJpeg(Buffer.from('<svg onload="x">'.repeat(20)))).toBe(false);
    expect(isJpeg(Buffer.concat([jpeg, Buffer.alloc(PICTURES.maxBytes)]))).toBe(false);
  });

  it('keeps a fix that merges without a person to the screens, the ops dashboard and the core, with tests in their folders', () => {
    for (const p of ['apps/mobile/src/screens/record.tsx', 'apps/admin/src/pageIssues.ts', 'packages/core/src/passage.ts', 'apps/mobile/test/recorder.test.ts', 'packages/core/test/passage.test.ts']) {
      expect(pathRefusal(p), p).toBeNull();
    }
    // What sends, keeps and serves the teams' work may, and in a flow with no day to wait it holds the fix as a path that may not.
    for (const p of ['packages/sync/src/push.ts', 'apps/mobile/src/sync/session.ts', 'server/reconcileJob.ts']) {
      expect(pathRefusal(p), p).toBeNull();
      expect(gate(all({ changes: [...CHANGES, { file: p, lines: 3 }] })), p).toMatchObject({ merge: false, reason: 'paths' });
    }
    for (const p of ['supabase/migrations/20261119000001_x.sql', 'apps/web/worker/index.ts', 'server/userIssues.ts', 'apps/mobile/app.json',
      'apps/mobile/modules/nearby-link/ios/Link.swift', 'docs/decisions/README.md', 'scripts/diag.ts', 'e2e/ui/record.spec.ts', 'apps/mobile/src/server/v2.ts',
      'apps/mobile/src/diagnostics/send.ts', 'packages/core/src/events.ts', 'packages/core/src/reducer.ts', 'packages/core/src/validate.ts', 'apps/admin/src/auth.ts',
      'apps/mobile/src/recording/recorder.test.ts', 'apps/mobile/src/auth/signIn.ts', 'apps/mobile/src/roles/model.ts',
      'apps/mobile/src/disguise/model.ts', 'packages/core/src/nearbySigning.ts', 'packages/core/src/snapshot.ts', 'apps/admin/src/db.ts']) {
      expect(pathRefusal(p), p).not.toBeNull();
    }
    // The web app's UI tests and the list that names them: a fix of a screen must change both. Never what every UI test runs on.
    for (const p of ['e2e/ui/06-recording.spec.ts', 'e2e/ui/06-recording-helpers.ts', 'e2e/ui/17-a11y-helpers.ts', 'docs/ui-test-suite/README.md', 'docs/ui-test-suite/17-accessibility-and-field-use.md']) expect(pathRefusal(p), p).toBeNull();
    for (const p of ['e2e/ui/support.ts', 'e2e/ui/fixture.ts', 'e2e/ui/auth-helpers.ts', 'e2e/ui/account-helpers.ts', 'e2e/ui.config.ts', 'e2e/web.sh', 'docs/agent-team.md', 'docs/ui-test-suite/run-sheets/x.md']) expect(pathRefusal(p), p).not.toBeNull();
    expect(isTest('apps/mobile/test/a.test.ts')).toBe(true);
    expect(isTest('apps/mobile/src/a.ts')).toBe(false);
  });

  it('reads what a patch changes, with both names of a file it moves', () => {
    expect(changesOf('3\t2\tapps/mobile/src/a.ts\0-\t-\tapps/mobile/src/b.png\0')).toEqual([{ file: 'apps/mobile/src/a.ts', lines: 5 }, { file: 'apps/mobile/src/b.png', lines: 999 }]);
    expect(changesOf('1\t1\t\0apps/mobile/src/server/a.ts\0apps/mobile/src/a.ts\0')).toEqual([{ file: 'apps/mobile/src/server/a.ts', lines: 2 }, { file: 'apps/mobile/src/a.ts', lines: 0 }]);
    expect(changesOf('')).toEqual([]);
  });

  it('lets a fix raise the web app\'s size limit by a little, and nothing else in that file', () => {
    const patch = (was: string, now: string) => `diff --git a/apps/mobile/src/a.ts b/apps/mobile/src/a.ts\n@@ -1 +1 @@\n-a\n+b\ndiff --git a/apps/mobile/webBudget.json b/apps/mobile/webBudget.json\nindex 1..2 100644\n--- a/apps/mobile/webBudget.json\n+++ b/apps/mobile/webBudget.json\n@@ -1,4 +1,4 @@\n {\n${was}${now} }\n`;
    const was = '-  "firstVisitBytes": 4601600,\n-  "allChunksBytes": 5985000\n';
    const now = (first: number, all: number) => `+  "firstVisitBytes": ${first},\n+  "allChunksBytes": ${all}\n`;
    expect(smallBudgetRaise(patch(was, now(4602400, 5985500)))).toBe(true);
    expect(smallBudgetRaise(patch(was, now(4602601, 5985500)))).toBe(false);
    expect(smallBudgetRaise(patch(was, now(4602400, 5985500) + '+  "note": 1\n'))).toBe(false);
    expect(smallBudgetRaise(patch(was, ''))).toBe(false);
    expect(smallBudgetRaise('')).toBe(false);
    const changed = (text: string) => changesOf('2\t2\tapps/mobile/webBudget.json\0', text)[0]!;
    expect(pathRefusal('apps/mobile/webBudget.json', changed(patch(was, now(4602400, 5985500))))).toBeNull();
    expect(pathRefusal('apps/mobile/webBudget.json', changed(patch(was, now(9602400, 5985500))))).toContain('more than 1000 bytes');
    // A plain film fault with its UI test, its line in the list and a small raise merges once the reviewer agrees.
    const film = { verdict: verdict(), checks: PASSED, phone: ON_PHONE, go: true, byClaude: true, changes: [...CHANGES, { file: 'e2e/ui/06-recording.spec.ts', lines: 9 }, { file: 'docs/ui-test-suite/06-recording.md', lines: 1 }, { file: 'apps/mobile/webBudget.json', lines: 4, smallRaise: true }] };
    expect(reviewNeeded(film)).toBe(true);
    expect(gate(all(film)).merge).toBe(true);
  });

  it('asks the reviewer only for a change that would merge with its word', () => {
    expect(reviewNeeded({ verdict: verdict(), changes: CHANGES, checks: PASSED, phone: ON_PHONE })).toBe(true);
    expect(reviewNeeded({ verdict: verdict({ verdict: 'review' }), changes: CHANGES, checks: PASSED })).toBe(false);
    expect(reviewNeeded({ verdict: verdict(), changes: [], checks: PASSED })).toBe(false);
    expect(reviewNeeded({ verdict: verdict(), changes: CHANGES, checks: PASSED, instructed: true, approved: true })).toBe(false);
  });
});

describe('a pull request of the team', () => {
  it('says first what happens to it, and marks one that merges without a person', () => {
    expect(decisionLines({ merge: true, reason: null, why: 'The change does what it says.' })[0]).toBe(MERGE_MARK);
    expect(decisionLines({ merge: false, reason: 'mode', why: 'W.' })).toEqual(['**It waits for a developer.** W.']);
    const labels = JSON.parse(read('.github/labels.json')) as { name: string }[];
    for (const name of Object.values(LABELS)) expect(labels.map((l) => l.name), name).toContain(name);
  });

  it('stops when its issue is claimed only when the team merges it on its own, never after a developer said to merge it', () => {
    const rest = '\n\nA fix for LAN-1, written by Claude.\n\nThe summary Claude wrote.';
    const team = decisionLines({ merge: true, reason: null, why: 'The change does what it says.' }).join('\n') + rest;
    const yes = decisionLines(gate(all({ claimed: true, instructed: true, approved: true, verdict: verdict({ verdict: 'approved' }) }))).join('\n') + rest;
    expect(yes.split('\n').slice(0, 2)).toEqual([MERGE_MARK, APPROVED_MARK]);
    expect(team).not.toContain(APPROVED_MARK);
    // The job `follow`: a claim stops the team's own merge, and never a developer's "merge it" on the card.
    expect(claimStops(team, true)).toBe(true);
    expect(claimStops(yes, true)).toBe(false);
    expect(claimStops(team, false)).toBe(false);
    // A body a person edited on GitHub comes back with \r\n.
    expect(claimStops(yes.replace(/\n/g, '\r\n'), true)).toBe(false);
    // The mark counts only where the script writes it, never in Claude's words further down.
    expect(claimStops(`${team}\n\n${APPROVED_MARK}`, true)).toBe(true);
    expect(claimStops(`${APPROVED_MARK}\n${team}`, true)).toBe(true);
    // A pull request that waits carries neither mark.
    const waiting = waitingBody(yes, 'Claude tried 3 times.');
    expect(waiting).not.toContain(MERGE_MARK);
    expect(waiting).not.toContain(APPROVED_MARK);
    expect(waiting).toContain('**It waits for a developer.** Claude tried 3 times.');
  });

  it('gets up to 3 tries by Claude when it does not get into main, then waits for a developer', () => {
    const now = Date.parse('2026-11-20T12:00:00Z');
    const run = (conclusion: string | null, started_at = '2026-11-20T11:00:00Z') => ({ status: conclusion ? 'completed' : 'in_progress', conclusion, started_at });
    const fresh = { count: 0, last: null, at: null };
    const pr = (over: Record<string, unknown> = {}) => nextStep({ runs: [run('success')], mergeable: 'clean', autoMerge: true, tries: fresh, createdAt: '2026-11-20T10:00:00Z', team: true, ...over }, now);
    expect(TRIES).toBe(3);
    expect(ACTS).toEqual(['rerun', 'update', 'fix']);
    // In the merge queue, checks still running, or no check yet: nothing.
    expect(pr()).toBeNull();
    expect(pr({ runs: [run(null)] })).toBeNull();
    expect(pr({ runs: [] })).toBeNull();
    // A second run of the checks goes on for the same commit: the first one's failure is only its cancel (PR 1737).
    expect(pr({ runs: [run('failure')], checking: true })).toBeNull();
    expect(pr({ runs: [run('failure')], checking: true, mergeable: 'dirty' })).toMatchObject({ act: 'fix' });
    // Checks failed: first a rerun (a flaky test); failed again after a rerun: the manager changes the code.
    expect(pr({ runs: [run('failure')] })).toEqual({ act: 'rerun', why: 'Its checks failed (gate: failure).', count: 1 });
    expect(pr({ runs: [run('failure')], tries: { count: 1, last: 'rerun', at: '2026-11-20T11:00:00Z' } })).toEqual({ act: 'fix', why: 'Its checks failed (gate: failure).', count: 2 });
    // The branch is behind main: main is merged in first, since a rerun tests the same old main again (PR 1487,
    // 2026-12-23). Failed again with main in it, the manager changes the code, also when main moved on since.
    const last = (act: string, count: number) => ({ count, last: act, at: '2026-11-20T11:00:00Z' });
    expect(pr({ runs: [run('failure')], behind: true })).toEqual({ act: 'update', why: 'Its checks failed (gate: failure).', count: 1 });
    expect(pr({ runs: [run('failure')], behind: true, tries: last('rerun', 1) })).toMatchObject({ act: 'update', count: 2 });
    for (const behind of [true, false]) expect(pr({ runs: [run('failure')], behind, tries: last('update', 1) })).toMatchObject({ act: 'fix', count: 2 });
    expect(pr({ runs: [run('failure')], behind: true, tries: last('update', 3) })).toMatchObject({ act: 'waits' });
    // Behind main and no trouble: nothing. A conflict is the manager's, since main does not merge in.
    expect(pr({ behind: true })).toBeNull();
    expect(pr({ behind: true, runs: [run(null)] })).toBeNull();
    expect(pr({ behind: true, mergeable: 'dirty' })).toMatchObject({ act: 'fix' });
    // The newest run counts: a failed first run, then a green one.
    expect(pr({ runs: [run('failure', '2026-11-20T09:00:00Z'), run('success')] })).toBeNull();
    // A conflict with main: the manager writes the fix again on main.
    expect(pr({ mergeable: 'dirty' })).toMatchObject({ act: 'fix', why: 'It has a conflict with main.' });
    // Out of the merge queue (GitHub turned auto-merge off), or no merge in a day: main merged in, auto-merge on again.
    expect(pr({ autoMerge: false })).toMatchObject({ act: 'update', why: 'It left the merge queue and did not merge.' });
    expect(pr({ createdAt: '2026-11-19T11:00:00Z' })).toMatchObject({ act: 'update', why: `It did not merge within ${OPEN_HOURS} hours.` });
    // The day counts from the last try.
    expect(pr({ createdAt: '2026-11-18T11:00:00Z', tries: { count: 1, last: 'update', at: '2026-11-20T09:00:00Z' } })).toBeNull();
    // After 3 tries: a draft that waits for a developer, with the reason.
    expect(pr({ runs: [run('failure')], tries: { count: 3, last: 'fix', at: '2026-11-20T11:00:00Z' } })).toEqual({ act: 'waits', why: 'Claude tried 3 times to get it into main. Its checks failed (gate: failure).' });
    // A change needs the fix team: in mode off or without its token, it waits at once. A rerun does not need it.
    expect(pr({ mergeable: 'dirty', team: false })).toMatchObject({ act: 'waits' });
    expect(pr({ runs: [run('failure')], team: false })).toMatchObject({ act: 'rerun' });
  });

  it('keeps the count of tries in a hidden line of its body', () => {
    const body = `${MERGE_MARK}\n**This pull request merges without a person when its checks pass** (docs/agent-team.md). Why.\n\nTo stop it, make it a draft or close it.\n\nA fix.`;
    expect(triesOf(body)).toEqual({ count: 0, last: null, at: null });
    const once = withTry(body, { count: 1, last: 'rerun', at: '2026-11-20T11:00:00.000Z' });
    expect(triesOf(once)).toEqual({ count: 1, last: 'rerun', at: '2026-11-20T11:00:00.000Z' });
    const twice = withTry(once, { count: 2, last: 'fix', at: '2026-11-20T12:00:00.000Z' });
    expect(twice.match(/agent-team: try/g)).toHaveLength(1);
    expect(triesOf(twice)).toMatchObject({ count: 2, last: 'fix' });
    // A body that waits: no mark, the reason in place of the merge line, and the count kept.
    const waiting = waitingBody(twice, 'Claude tried 3 times.');
    expect(waiting).not.toContain(MERGE_MARK);
    expect(waiting).toContain('**It waits for a developer.** Claude tried 3 times.');
    expect(triesOf(waiting).count).toBe(2);
  });

  it('gives the manager the last lines of a failed job, without time stamps or colour', () => {
    const log = Array.from({ length: 200 }, (_, i) => `2026-11-20T11:00:00.1234567Z \x1b[31mline ${i}\x1b[0m`).join('\n');
    const tail = logTail(log);
    expect(tail.split('\n')).toHaveLength(120);
    expect(tail.split('\n')[0]).toBe('line 80');
    expect(tail).not.toMatch(/\x1b|2026-11-20T/);
    expect(logTail('x'.repeat(20_000)).length).toBe(12_000);
  });
});

describe('the follow command', () => {
  it('runs to its end: it imports user-issues.mjs, which imports agent-team.mjs', () => {
    const env = { ...process.env };
    delete env['GITHUB_TOKEN'];
    const run = spawnSync(process.execPath, [new URL('./agent-team.mjs', import.meta.url).pathname, 'follow'], { encoding: 'utf8', env });
    // Without a token it stops at its first call to GitHub, not in the import (exit 13).
    expect(run.stderr).toContain('No GITHUB_TOKEN');
    expect(run.status).toBe(1);
  });
});
