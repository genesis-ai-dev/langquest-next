import {
  commands, deriveKinds, derivePassage, emptyLanguageState, passageLine, flowTemplate, foldLanguage, HlcClock, instantiateFlow,
  type AnyEvent, type EventPayloads, type EventType
} from '@langquest-next/core';
import { badgeCounts, pathCount } from '../src/passage/pathCountModel';
import { pathSteps, teamRuns, teamSteps, type PathInput } from '../src/passage/pathModel';

/**
 * The passage path (decision 71, demo ADR-033), read from a real event log:
 * the recording's own steps, then the team's checks of the Standard Bible
 * Flow (peer + bt, community, consultant checkpoint, final).
 */
function language() {
  const events: AnyEvent[] = [];
  let wall = 1_700_000_000_000;
  let seq = 0;
  const clocks = new Map<string, HlcClock>();
  const emit = <T extends EventType>(actorId: string, type: T, payload: EventPayloads[T]) => {
    const clock = clocks.get(actorId) ?? new HlcClock(actorId, () => wall);
    clocks.set(actorId, clock);
    wall += 1000;
    seq += 1;
    events.push({ id: `x${seq}`, type, orgId: 'o', streamId: 'din', actorId, deviceId: actorId, hlc: clock.next(), payload } as AnyEvent);
  };
  const state = () => foldLanguage(events, emptyLanguageState());
  const run = (actorId: string, build: (c: ReturnType<typeof commands>) => { type: EventType; payload: unknown }[]) => {
    for (const spec of build(commands(state()))) emit(actorId, spec.type, spec.payload as never);
  };
  emit('lead', 'v1.UnitAdded', { unitId: 'luk15', parentUnitId: null, kind: 'passage', label: 'Luke 15:1–7', order: 'a1' });
  for (const step of instantiateFlow('standard_bible')) emit('lead', 'v1.FlowStepSet', step);
  emit('lead', 'v1.FlowSelected', { flowId: 'standard_bible', name: flowTemplate('standard_bible')!.name });
  const record = (actorId: string, hash: string, note?: string) => {
    emit(actorId, 'v1.RecordingAdded', { recordingId: `r-${hash}`, unitId: 'luk15', kind: 'target', cards: [{ hash, durationMs: 84_000, format: 'wav' }] });
    run(actorId, (c) => c.publishVersion({ commandId: `p-${hash}`, unitId: 'luk15', cardHashes: [hash], actorId, ...(note ? { note } : {}) }));
  };
  const input = (me: string, extra: Partial<PathInput> = {}): PathInput => ({
    p: derivePassage(state(), 'luk15'), kinds: deriveKinds(state()), me,
    name: (id) => ({ akol: 'Akol', ayen: 'Ayen', lead: 'Mary' })[id] ?? id,
    when: () => 'Tuesday', language: 'Dinka', ...extra
  });
  return { emit, run, state, record, input };
}

const shape = (steps: ReturnType<typeof pathSteps>) => steps.map((s) => `${s.kind}:${s.state}`);

describe('the passage path (decision 71)', () => {
  it('before anything is recorded: Record is lit and the team waits for the version', () => {
    const l = language();
    const steps = pathSteps(l.input('akol'));
    expect(shape(steps)).toEqual(['record:current']);
    // No words say what comes next: the numbers on the path do (Caleb Koster, 2026-12-18).
    // One row per check, each by its one name (decision 91); the second of a step happens at the same time.
    const team = teamSteps(l.input('akol'));
    expect(team.map((t) => `${t.name}|${t.status}`)).toEqual([
      'Peer check|', 'Record Dinka to English back translation|', 'Community check|',
      'Consultant check|', 'Review Dinka to English back translation|', 'Final approval|'
    ]);
    expect(team[1]!.together).toBe(true);
    // The numbers go on from Record; a step's checks share one, and the back translation's review
    // shares the consultant check's, the step it is done in.
    expect(teamRuns(team, steps.length).map((run) => `${run.n}: ${run.rows.map((r) => r.name).join(' + ')}`)).toEqual([
      '2: Peer check + Record Dinka to English back translation', '3: Community check',
      '4: Consultant check + Review Dinka to English back translation', '5: Final approval'
    ]);
    // Back translation is two rows, record it and review it, each named by its two languages, and neither is a
    // peer review (LAN-234; Caleb Koster, 2026-12-07).
    expect(team.map((t) => t.part)).toEqual([undefined, 'make', undefined, undefined, 'check', undefined]);
    expect(team[3]!.checkpoint).toBe(true);
    // "Check it" is on the consultant's step and kind, as the consultant check's own row is, yet each row is
    // named once in the list: React warned of two children with the same key (2026-12-01).
    expect(team[4]).toMatchObject({ stepId: team[3]!.stepId, kindId: 'consultant' });
    expect(new Set(team.map((t) => t.key)).size).toBe(team.length);
  });

  it('a study guide with steps comes first, and stays lit until it is done or someone records', () => {
    const l = language();
    const study = { name: 'FIA guide', total: 6, done: 2 };
    let steps = pathSteps(l.input('akol', { study }));
    expect(shape(steps)).toEqual(['study:current', 'record:todo']);
    expect(steps[0]!.sub).toBe('FIA guide · 2 of 6 steps');
    steps = pathSteps(l.input('akol', { study: { ...study, done: 6 } }));
    expect(shape(steps)).toEqual(['study:done', 'record:current']);
    expect(steps[0]!.sub).toBe('FIA guide · done');
    l.record('akol', 'h1');
    // Recorded without finishing the study: the study was advice, so it is passed, not lit.
    expect(shape(pathSteps(l.input('akol', { study })))).toEqual(['study:passed', 'record:done']);
  });

  it('a guide with no steps adds nothing', () => {
    const l = language();
    expect(shape(pathSteps(l.input('akol', { study: { name: 'Notes', total: 0, done: 0 } })))).toEqual(['record:current']);
  });

  it('who asked goes on the Record step, without a due date an older request carries', () => {
    const l = language();
    l.run('lead', (c) => c.ask({ commandId: 'a1', unitId: 'luk15', what: 'record', profileId: 'akol', dueDate: '2026-10-11' }));
    const steps = pathSteps(l.input('akol'));
    expect(steps[0]!.sub.startsWith('Mary asked you.')).toBe(true);
  });

  it('after publishing, Record says the version, when it was published and who was asked', () => {
    const l = language();
    l.record('akol', 'h1');
    l.run('akol', (c) => c.ask({ commandId: 'a2', unitId: 'luk15', what: 'review', kindId: 'peer', profileId: 'ayen' }));
    const steps = pathSteps(l.input('akol', { latestSeconds: 84 }));
    expect(shape(steps)).toEqual(['record:done']);
    // Done is the button in the recording, not a step: Record says what it made.
    expect(steps[0]!.sub).toBe('Version 1 · Published Tuesday · asked Ayen');
    // The verses it holds join the line only when its parts have some; none is never a gap to fill.
    expect(pathSteps(l.input('akol', { latestVerses: 'Verses 1–4' }))[0]!.sub).toBe('Version 1 · Verses 1–4 · Published Tuesday · asked Ayen');
    expect(pathSteps(l.input('akol', { latestVerses: null }))[0]!.sub).toBe('Version 1 · Published Tuesday · asked Ayen');
    expect(teamSteps(l.input('akol'))[0]).toMatchObject({ state: 'waiting', status: 'asked Ayen' });
    // Whoever was asked is "you" in the middle of the line, never "You".
    const name = (id: string, lower = false) => (id !== 'ayen' ? id : lower ? 'you' : 'You');
    expect(pathSteps(l.input('ayen', { name }))[0]!.sub).toBe('Version 1 · Published Tuesday · asked you');
    expect(teamSteps(l.input('ayen', { name }))[0]).toMatchObject({ status: 'asked you' });
  });

  it('feedback that needs changes lights Hear the feedback, then Fix it, and the check says needs changes', () => {
    const l = language();
    l.record('akol', 'h1');
    const takeId = derivePassage(l.state(), 'luk15').latest!.takeId;
    l.run('ayen', (c) => c.recordReview({ commandId: 'r1', takeIds: [takeId], kindId: 'peer', outcome: 'needs_changes', via: 'app', comment: 'Verse 4 is hard to follow.' }));
    const steps = pathSteps(l.input('akol'));
    expect(shape(steps)).toEqual(['record:done', 'feedback:current', 'fix:todo']);
    expect(steps[1]!.sub).toBe('Peer check · needs changes');
    expect(steps[1]!.review?.comment).toBe('Verse 4 is hard to follow.');
    expect(teamSteps(l.input('akol'))[0]).toMatchObject({ state: 'attention', status: 'needs changes' });
    // Only the version's author answers it: a reviewer's path stays the recording's own.
    expect(shape(pathSteps(l.input('ayen')))).toEqual(['record:done']);
    // A new version answers it: the path is the recording's again.
    l.record('akol', 'h2', 'Said verse 4 more simply.');
    expect(shape(pathSteps(l.input('akol')))).toEqual(['record:done']);
    expect(pathSteps(l.input('akol'))[0]!.sub).toBe('Version 2 · Published Tuesday');
  });

  it('a check that passed says so, and the next one says nothing of its place', () => {
    const l = language();
    l.record('akol', 'h1');
    const takeId = derivePassage(l.state(), 'luk15').latest!.takeId;
    l.run('ayen', (c) => c.recordReview({ commandId: 'r1', takeIds: [takeId], kindId: 'peer', outcome: 'looks_good', via: 'app' }));
    l.run('ayen', (c) => c.depart({ commandId: 'd1', unitId: 'luk15', type: 'skip', kindId: 'bt', reason: 'No bilingual speaker yet.' }));
    const team = teamSteps(l.input('akol'));
    expect(team[0]).toMatchObject({ kindId: 'peer', state: 'done', status: 'looks good' });
    // Set aside is behind the passage too, but never looks like a check that passed (UI audit, finding 86).
    expect(team[1]).toMatchObject({ kindId: 'bt', state: 'setAside', status: 'set aside' });
    expect(team[2]).toMatchObject({ kindId: 'community', state: 'todo', status: '' });
    expect(team[3]).toMatchObject({ kindId: 'consultant', status: '' });
  });

  it('the back translation is checked only by a check given after it was made (LAN-352)', () => {
    const l = language();
    l.record('akol', 'h1');
    const takeId = derivePassage(l.state(), 'luk15').latest!.takeId;
    // The consultant check passes before anyone made the back translation (the report: peer and consultant done).
    l.run('lead', (c) => c.recordReview({ commandId: 'c1', takeIds: [takeId], kindId: 'consultant', outcome: 'looks_good', via: 'app' }));
    let team = teamSteps(l.input('akol'));
    const review = () => team.find((st) => st.part === 'check');
    expect(team[1]).toMatchObject({ kindId: 'bt', part: 'make', state: 'todo' });
    expect(review()).toMatchObject({ part: 'check', state: 'todo', status: '' });
    // Made after that check: the earlier check never heard it, so it waits for the consultant check.
    l.run('ayen', (c) => c.produceContent({ commandId: 'b1', fromTakeId: takeId, kindId: 'bt', cards: [{ hash: 'bt1', durationMs: 60_000, format: 'wav' }] }));
    team = teamSteps(l.input('akol'));
    expect(team[1]).toMatchObject({ part: 'make', state: 'done' });
    expect(review()).toMatchObject({ part: 'check', state: 'todo', status: '' });
    // A consultant check given after it was made checks it.
    l.run('lead', (c) => c.recordReview({ commandId: 'c2', takeIds: [takeId], kindId: 'consultant', outcome: 'looks_good', via: 'app' }));
    team = teamSteps(l.input('akol'));
    expect(review()).toMatchObject({ part: 'check', state: 'done', status: 'checked' });
  });

  it('says "Published just now", not "Published Just now"', () => {
    const l = language();
    l.record('akol', 'h1');
    expect(pathSteps(l.input('akol', { when: () => 'Just now' }))[0]!.sub).toBe('Version 1 · Published just now');
    expect(pathSteps(l.input('akol'))[0]!.sub).toBe('Version 1 · Published Tuesday');
  });
});

describe("the Map's badge counts the path's steps", () => {
  const study = { name: 'FIA guide', total: 6, done: 0 };
  /** What the page numbers, with a guide or none: how many of its marks are behind the passage, and its last number. */
  const page = (l: ReturnType<typeof language>, withStudy: boolean) => {
    const input = l.input('akol', withStudy ? { study } : {});
    const steps = pathSteps(input);
    const runs = teamRuns(teamSteps(input), steps.length);
    const past = (state: string) => ['done', 'passed', 'setAside', 'movedPast'].includes(state);
    return { behind: steps.filter((s) => past(s.state)).length + runs.filter((r) => r.rows.every((row) => past(row.state))).length, total: runs.at(-1)?.n ?? steps.length };
  };
  /** The badge, from the passage's line in a list, which holds less than its record. */
  const badge = (l: ReturnType<typeof language>, withStudy: boolean) => pathCount(passageLine(derivePassage(l.state(), 'luk15')), withStudy);
  const same = (l: ReturnType<typeof language>, plain: string, guided: string) => {
    for (const [withStudy, says] of [[false, plain], [true, guided]] as const) {
      const b = badge(l, withStudy);
      expect(`${b.behind}/${b.total}`).toBe(says);
      expect(b).toEqual(page(l, withStudy));
    }
  };

  it('a passage just recorded has Record behind it, and Study when it has a guide', () => {
    // Why: it said "0/4", as if nothing had been done (Carl, 2026-12-22).
    const l = language();
    l.record('akol', 'h1');
    same(l, '1/5', '2/6');
  });

  it('goes up as the page does: by whole steps, with a check set aside and a checkpoint moved past', () => {
    const l = language();
    l.record('akol', 'h1');
    const takeId = derivePassage(l.state(), 'luk15').latest!.takeId;
    const passes = (id: string, kindId: string) => l.run('ayen', (c) => c.recordReview({ commandId: id, takeIds: [takeId], kindId, outcome: 'looks_good', via: 'app' }));
    // One of the two checks that share a number: the step is still ahead.
    passes('r1', 'peer');
    same(l, '1/5', '2/6');
    l.run('ayen', (c) => c.depart({ commandId: 'd1', unitId: 'luk15', type: 'skip', kindId: 'bt', reason: 'No bilingual speaker yet.' }));
    same(l, '2/5', '3/6');
    passes('r2', 'community');
    same(l, '3/5', '4/6');
    const checkpoint = derivePassage(l.state(), 'luk15').steps.find((s) => s.step.checkpoint)!;
    l.run('lead', (c) => c.depart({ commandId: 'd2', unitId: 'luk15', type: 'override', stepId: checkpoint.step.id, reason: 'The consultant is away.' }));
    same(l, '4/5', '5/6');
  });

  it('has a number only on a recorded passage that is not done and has no feedback to answer', () => {
    const l = language();
    const shows = () => badgeCounts(passageLine(derivePassage(l.state(), 'luk15')));
    expect(shows()).toBe(false);
    l.record('akol', 'h1');
    expect(shows()).toBe(true);
    const takeId = derivePassage(l.state(), 'luk15').latest!.takeId;
    l.run('ayen', (c) => c.recordReview({ commandId: 'r1', takeIds: [takeId], kindId: 'peer', outcome: 'needs_changes', via: 'app', comment: 'Verse 4.' }));
    expect(shows()).toBe(false);
  });
});
