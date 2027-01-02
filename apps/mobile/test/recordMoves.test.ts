import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { commands, foldLanguage, HlcClock, languageLines, recordTimeline, type AnyEvent, type LanguageState } from '@langquest-next/core';
import { pathSteps, teamSteps } from '../src/passage/pathModel';
import {
  askButtonLabel, askForLabel, currentCheck, doCheckButton, elseMove, elseOptions, historyAction, historyMove, lastCheckLine, listenerLabel, listenersLine, mainMove, nothingToAsk, passageNoteFor,
  nextAfterDone, noGuideWords, noStudyLine, recordAskLine, recordCan, recordModel, recordPathInput, rowBar, rowMove, sentText, stepMove, stepSheet, studyLine, studyPathInfo,
  usualTargets, type RecordMain
} from '../src/passage/recordModel';
import { requestIsMine, teamNameIn } from '../src/passage/sendTarget';
import { currentStepId, describeEntry, sendTargetLabel } from '../src/passage/recordTextModel';
import { passageView } from '../src/passage/passageView';
import { waitingWho } from '../src/work/homeModel';
import { addCatalog, showLanguage, t } from '../src/i18n';
import { ID, NAMES, passageWorld, unitOf, type WorldPassage, type WorldRole } from './passageWorld';

const w = passageWorld();

/** The record as `who` has it on `k`: the pieces the moves read. */
function record(who: WorldRole, k: WorldPassage, state: LanguageState = w.state, askKindId?: string) {
  const v = passageView(state, unitOf(k), w.languageId, 'Alpha');
  const { p, kinds } = v;
  const s = w.session(who);
  const me = s.actorId;
  const can = recordCan(s);
  const isAuthor = !!p.latest && p.latest.by === me;
  const steps = pathSteps(recordPathInput({ p, kinds, me, name: w.nameFor(who), teamName: teamNameIn(w.state, kinds) }));
  const model = recordModel({ p, kinds, kind: v.kind, me, can, steps, mine: requestIsMine(state, me), asker: isAuthor, isAuthor, ...(askKindId ? { askKindId } : {}) });
  const targets = usualTargets(state, w.org, { p, languageId: w.languageId, me, asker: isAuthor, lines: languageLines(w.state) });
  return { v, p, kinds, can, me, steps, model, isAuthor, targets, s };
}

describe('where the main button goes (recordModel.ts mainMove)', () => {
  const m = (main: RecordMain) => mainMove(main);
  it('opens feedback, the check, the study, the draft or the ask page', () => {
    expect(m({ id: 'hearFeedback', label: '', icon: 'listen', reviewId: 'r1' })).toEqual({ id: 'go', to: 'review_detail', extra: { reviewId: 'r1' } });
    expect(m({ id: 'check', label: '', icon: 'check', kindId: 'peer', produces: false })).toEqual({ id: 'go', to: 'review_capture', extra: { kindId: 'peer' } });
    expect(m({ id: 'check', label: '', icon: 'globe', kindId: 'bt', produces: true, requestId: 'q1' }))
      .toEqual({ id: 'go', to: 'back_translation', extra: { kindId: 'bt', requestId: 'q1' } });
    expect(m({ id: 'study', label: '', icon: 'star' })).toEqual({ id: 'go', to: 'study_guide', extra: {} });
    expect(m({ id: 'record', label: '', icon: 'mic' })).toEqual({ id: 'recordOrPick' });
    expect(m({ id: 'ask', label: '', icon: 'send', kindId: 'peer' })).toEqual({ id: 'openAsk' });
  });

  it('agrees with the model\'s own main button for TRANS on a passage with feedback', () => {
    const r = record('TRANS', 'P-NEEDS');
    expect(r.model.main?.id).toBe('hearFeedback');
    expect(mainMove(r.model.main!)).toMatchObject({ id: 'go', to: 'review_detail', extra: { reviewId: r.model.feedbackReview!.id } });
  });
});

describe('what tapping a step of the path does', () => {
  const move = (who: WorldRole, k: WorldPassage, kind: string, earlier = false) => {
    const r = record(who, k);
    const st = r.steps.find((x) => x.kind === kind)!;
    return stepMove(st, { p: r.p, can: r.can, earlier, feedbackReview: r.model.feedbackReview });
  };

  it('opens the version a done Record step made', () => {
    const r = record('TRANS', 'P-SUBMITTED');
    expect(move('TRANS', 'P-SUBMITTED', 'record')).toEqual({ id: 'go', to: 'version_detail', extra: { takeId: r.p.latest!.takeId } });
  });

  it('opens the person\'s draft from Record when they may record, and nothing when they may not', () => {
    expect(move('TRANS', 'P-NEW', 'record')).toEqual({ id: 'recordOrPick' });
    expect(move('VIEW', 'P-NEW', 'record')).toBeUndefined();
  });

  it('opens the feedback on its steps', () => {
    const r = record('TRANS', 'P-NEEDS');
    expect(move('TRANS', 'P-NEEDS', 'feedback')).toEqual({ id: 'go', to: 'review_detail', extra: { reviewId: r.model.feedbackReview!.id } });
    expect(move('TRANS', 'P-NEEDS', 'fix')).toMatchObject({ to: 'review_detail' });
  });

  it('on an earlier section only opens the version', () => {
    expect(move('TRANS', 'P-SUBMITTED', 'record', true)).toMatchObject({ to: 'version_detail' });
    expect(move('TRANS', 'P-NEW', 'record', true)).toBeUndefined();
    expect(move('TRANS', 'P-NEEDS', 'feedback', true)).toBeUndefined();
  });
});

describe('what a check\'s row button does', () => {
  const peer = () => {
    const r = record('REV', 'P-SUBMITTED');
    return { k: r.p.steps.flatMap((st) => st.kinds).find((x) => x.kindId === 'peer')!, step: r.p.steps[0]! };
  };
  it('does the check, carrying the request that was asked of this person', () => {
    const { k } = peer();
    expect(rowMove({ id: 'do', label: '' }, k, { produces: false, stepId: 's', askedMe: false })).toEqual({ id: 'go', to: 'review_capture', extra: { kindId: 'peer' } });
    expect(k.request).toBeDefined();
    expect(rowMove({ id: 'do', label: '' }, k, { produces: true, stepId: 's', askedMe: true }))
      .toEqual({ id: 'go', to: 'back_translation', extra: { kindId: 'peer', requestId: k.request!.id } });
  });
  it('sends, asks, logs and skips', () => {
    const { k } = peer();
    const o = { produces: false, stepId: 'step-1', askedMe: false };
    expect(rowMove({ id: 'send', label: '' }, k, o)).toEqual({ id: 'send', kindId: 'peer' });
    expect(rowMove({ id: 'ask', label: '' }, k, o)).toEqual({ id: 'go', to: 'ask_someone', extra: { what: 'review', kindId: 'peer' } });
    expect(rowMove({ id: 'log', label: '' }, k, o)).toEqual({ id: 'go', to: 'add_record', extra: { kindId: 'peer' } });
    expect(rowMove({ id: 'skip', label: '' }, k, o)).toEqual({ id: 'skip', kindId: 'peer', stepId: 'step-1' });
  });
  it('shows a compact row\'s buttons only when something can be done', () => {
    const none = { actionable: false, primary: undefined, second: undefined, rest: [] } as never;
    const one = { actionable: true, primary: { id: 'do', label: 'Do' }, second: undefined, rest: [] } as never;
    const more = { actionable: true, primary: undefined, second: { id: 'ask', label: 'Ask' }, rest: [{ id: 'skip', label: 'Skip' }] } as never;
    expect(rowBar(none, true)).toEqual({ others: 0, compactButtons: false });
    expect(rowBar(one, true)).toEqual({ others: 0, compactButtons: true });
    expect(rowBar(one, false)).toEqual({ others: 0, compactButtons: false });
    expect(rowBar(more, true)).toEqual({ others: 2, compactButtons: true });
  });
});

describe('the "Something else?" moves', () => {
  const o = (id: Parameters<typeof elseMove>[0]['id'], extra = {}) => ({ id, label: '', sub: '', icon: 'check' as const, kindId: 'peer', stepId: 's2', ...extra });
  it('goes along an edge, to the draft, or to a sheet', () => {
    expect(elseMove(o('recordSomeone'))).toEqual({ id: 'go', to: 'ask_someone', extra: { what: 'record' } });
    expect(elseMove(o('checkSomeone'))).toEqual({ id: 'go', to: 'ask_someone', extra: { what: 'review', kindId: 'peer' } });
    expect(elseMove(o('already'))).toEqual({ id: 'go', to: 'add_record', extra: { kindId: 'peer' } });
    expect(elseMove(o('notNow'))).toEqual({ id: 'skip', kindId: 'peer', stepId: 's2' });
    expect(elseMove(o('newVersion'))).toEqual({ id: 'recordOrPick' });
    expect(elseMove(o('movePast'))).toEqual({ id: 'override', stepId: 's2' });
    expect(elseMove(o('myself'))).toEqual({ id: 'go', to: 'review_capture', extra: { kindId: 'peer' } });
    expect(elseMove(o('myself', { kindId: 'bt', produces: true }))).toEqual({ id: 'go', to: 'back_translation', extra: { kindId: 'bt' } });
  });
});

describe('checking your own version (decisions.md 178)', () => {
  // P-CHECK is TRANS's Version 1: peer check, back translation and community check done; the consultant check is next.
  const own = (alone: boolean) => {
    const r = record('TRANS', 'P-CHECK');
    const model = recordModel({ p: r.p, kinds: r.kinds, kind: r.v.kind, me: r.me, can: r.can, steps: r.steps, mine: requestIsMine(w.state, r.me), asker: true, isAuthor: true, alone });
    const options = elseOptions({ p: r.p, kinds: r.kinds, can: r.can, current: currentCheck(r.p, currentStepId(r.p)), answersMine: model.answersMine, myDraft: model.myDraft, isAuthor: true, alone });
    return { main: model.main?.label, options: options.map((x) => `${x.label} · ${x.sub}`) };
  };
  it('on a team, the author asks first, and Something else? offers doing it yourself after someone else', () => {
    const { main, options } = own(false);
    expect(main).toBe('Ask for the consultant check');
    expect(options.slice(0, 2)).toEqual([
      'Someone else should do this · Consultant check: ask a person, a group, or someone outside by WhatsApp or text',
      "I'll do this myself · Consultant check: listen and decide now"
    ]);
  });
  it('with nobody else to ask, the main button does it, and Something else? does not offer it again', () => {
    const { main, options } = own(true);
    expect(main).toBe('Do the consultant check');
    expect(options.some((x) => x.startsWith("I'll do this myself"))).toBe(false);
  });
  it('names the check, or the recording a check makes', () => {
    const r = record('TRANS', 'P-CHECK');
    expect(doCheckButton(r.v.kind('peer'), r.kinds)).toEqual({ label: 'Do the peer check', icon: 'check' });
    expect(doCheckButton(r.v.kind('bt'), r.kinds)).toEqual({ label: 'Back-translate it', icon: 'globe' });
  });
});

describe('the history', () => {
  const timeline = (who: WorldRole, k: WorldPassage) => {
    const r = record(who, k);
    return { r, entries: recordTimeline(r.v.state, r.p) };
  };

  it('opens the version, review or study step an entry is about, and nothing for the rest', () => {
    const { entries } = timeline('COORD', 'P-DONE');
    const version = entries.find((e) => e.type === 'version')!;
    const review = entries.find((e) => e.type === 'review')!;
    expect(historyMove(version)).toEqual({ id: 'go', to: 'version_detail', extra: { takeId: version.type === 'version' ? version.version.takeId : '' } });
    expect(historyMove(review)).toMatchObject({ to: 'review_detail' });
    expect(historyMove({ type: 'study', hlc: '1', by: 'a', guideId: 'g', stepId: 's9' })).toEqual({ id: 'go', to: 'study_step', extra: { stepId: 's9' } });
    expect(historyMove({ type: 'note', hlc: '1', by: 'a', note: { id: 'n' } as never })).toBeUndefined();
  });

  it('offers Undo on a departure when the person may, and Override\'s own permission for an override', () => {
    const { r, entries } = timeline('COORD', 'P-ASIDE');
    const dep = entries.find((e) => e.type === 'departure')!;
    expect(historyAction(dep, { can: r.can, me: r.me, assigns: true })).toMatchObject({ id: 'undo', type: 'skip' });
    expect(historyAction(dep, { can: { ...r.can, undo: false }, me: r.me, assigns: true })).toBeUndefined();
    const override = { ...dep, departure: { ...(dep as { departure: object }).departure, type: 'override' } } as never;
    expect(historyAction(override, { can: { ...r.can, override: false, undo: true }, me: r.me, assigns: true })).toBeUndefined();
    expect(historyAction(override, { can: { ...r.can, override: true, undo: false }, me: r.me, assigns: true })).toMatchObject({ id: 'undo', type: 'override' });
    const undone = { ...dep, departure: { ...(dep as { departure: object }).departure, undone: true } } as never;
    expect(historyAction(undone, { can: r.can, me: r.me, assigns: true })).toBeUndefined();
  });

  it('offers Withdraw on an open request to its asker or someone who assigns, else a report flag for a request with words', () => {
    const { r, entries } = timeline('TRANS', 'P-SUBMITTED');
    const req = entries.find((e) => e.type === 'request' && e.request.status === 'open')!;
    const can = { ...r.can, withdraw: true };
    const asker = (req as { request: { by: string } }).request.by;
    expect(historyAction(req, { can, me: asker, assigns: false })).toMatchObject({ id: 'withdraw' });
    expect(historyAction(req, { can, me: 'someone', assigns: true })).toMatchObject({ id: 'withdraw' });
    expect(historyAction(req, { can, me: 'someone', assigns: false })).toBeUndefined();
    const withWords = { ...req, request: { ...(req as { request: object }).request, note: 'listen for verse 2' } } as never;
    expect(historyAction(withWords, { can, me: 'someone', assigns: false })).toMatchObject({ id: 'reportRequest', by: asker });
    expect(historyAction(withWords, { can, me: asker, assigns: false })).toMatchObject({ id: 'withdraw' });
  });

  it('offers Undo on your own review and note only, and none on a review already taken back (LAN-84)', () => {
    const { r, entries } = timeline('COORD', 'P-DONE');
    const review = entries.find((e) => e.type === 'review')!;
    const by = (review as { review: { by: string; id: string } }).review;
    expect(historyAction(review, { can: r.can, me: by.by, assigns: false })).toEqual({ id: 'undoReview', reviewId: by.id });
    expect(historyAction(review, { can: r.can, me: 'someone', assigns: true })).toBeUndefined();
    const taken = { ...review, review: { ...by, withdrawn: { by: by.by, hlc: '1' } } } as never;
    expect(historyAction(taken, { can: r.can, me: by.by, assigns: false })).toBeUndefined();
    expect(historyAction({ type: 'note', hlc: '1', by: 'a', note: { id: 'n1', by: 'a' } as never }, { can: r.can, me: 'a', assigns: false }))
      .toEqual({ id: 'undoNote', noteId: 'n1' });
  });

  it('a check whose last review is yours offers Undo in its sheet, done or not', () => {
    const r = record('REV', 'P-DONE');
    const step = r.p.steps.find((st) => st.kinds.some((k) => k.kindId === 'peer'))!;
    const sheet = stepSheet({ p: r.p, kinds: r.kinds, kind: r.v.kind, step, can: r.can, isAuthor: r.isAuthor, me: r.me, mine: requestIsMine(w.state, r.me),
      name: w.nameFor('REV'), teamName: teamNameIn(w.state, r.kinds), targets: r.targets });
    const peer = sheet.rows.find((row) => row.status.kindId === 'peer')!;
    expect(peer.status.state).toBe('approved');
    expect(peer.acts.undo).toMatchObject({ id: 'undo' });
    expect(rowMove(peer.acts.undo!, peer.status, { produces: false, stepId: step.step.id, askedMe: false })).toEqual({ id: 'undoReview', reviewId: peer.status.review!.id });
    const other = record('COORD', 'P-DONE');
    const theirs = stepSheet({ p: other.p, kinds: other.kinds, kind: other.v.kind, step, can: other.can, isAuthor: other.isAuthor, me: other.me,
      mine: requestIsMine(w.state, other.me), name: w.nameFor('COORD'), teamName: teamNameIn(w.state, other.kinds), targets: other.targets });
    expect(theirs.rows.find((row) => row.status.kindId === 'peer')!.acts.undo).toBeUndefined();
  });

  it('flags a note on the whole passage', () => {
    expect(historyAction({ type: 'note', hlc: '1', by: 'a', note: { id: 'n1' } as never }, { can: record('TRANS', 'P-NEW').can, me: 'b', assigns: false }))
      .toEqual({ id: 'reportNote', noteId: 'n1', by: 'a' });
  });

  it('finds the latest teammate note on the passage, not your own', () => {
    const p = { notes: [
      { anchor: { kind: 'passage' }, by: 'a', id: '1' }, { anchor: { kind: 'version' }, by: 'a', id: '2' },
      { anchor: { kind: 'passage' }, by: 'me', id: '3' }, { anchor: { kind: 'passage' }, by: 'b', id: '4' }
    ] } as never;
    expect(passageNoteFor(p, 'me')?.id).toBe('4');
    expect(passageNoteFor({ notes: [{ anchor: { kind: 'passage' }, by: 'me', id: '3' }] } as never, 'me')).toBeUndefined();
  });

  it('says what the listeners section holds', () => {
    expect(listenersLine([], [{}, {}] as never)).toBe(t('passage.page.listenerCount', { count: 2 }));
    expect(listenersLine([{ channel: 'EveryBible', versionN: 2 }] as never, [])).toMatch(/EveryBible/);
    expect(listenerLabel({ comment: 'Lovely', outcome: 'looks_good' })).toBe(t('passage.quote', { text: 'Lovely' }));
    expect(listenerLabel({ outcome: 'needs_changes' })).toBe(t('passage.view.outcomeStart.needsChanges'));
    expect(listenerLabel({ outcome: 'looks_good' })).toBe(t('passage.view.outcomeStart.looksGood'));
  });
});

describe('the ask page and its words', () => {
  it('labels the ask button by the usual people, else by the check', () => {
    const r = record('TRANS', 'P-SUBMITTED');
    expect(askButtonLabel({ target: { profileId: ID.REV }, kindId: 'peer', kinds: r.kinds, name: w.nameFor('TRANS') })).toBe(t('passage.published.askTarget', { target: 'Rita Reviewer' }));
    expect(askButtonLabel({ target: undefined, kindId: 'peer', kinds: r.kinds, name: w.nameFor('TRANS') })).toBe(askForLabel('peer', r.kinds));
    expect(askForLabel('peer', r.kinds)).toBe(t('passage.page.askFor', { check: 'peer check' }));
  });

  it('says "again" and shows the last check when one was already done (LAN-200)', () => {
    const r = record('TRANS', 'P-NEEDS');
    const name = w.nameFor('TRANS');
    expect(askForLabel('peer', r.kinds, r.p)).toBe(t('passage.page.askForAgain', { check: 'peer check' }));
    expect(askButtonLabel({ target: { profileId: ID.REV }, kindId: 'peer', kinds: r.kinds, name, p: r.p })).toBe(t('passage.published.askTargetAgain', { target: 'Rita Reviewer' }));
    expect(lastCheckLine(r.p, 'peer', name)).toBe(t('passage.ask.last.changes', { name: 'Rita Reviewer', version: '1' }));
    // A check nobody did yet has no line, and the plain label.
    expect(lastCheckLine(r.p, 'bt', name)).toBeNull();
    expect(askForLabel('bt', r.kinds, r.p)).toBe(askForLabel('bt', r.kinds));
    const done = record('TRANS', 'P-BT');
    expect(lastCheckLine(done.p, 'peer', name)).toBe(t('passage.ask.last.good', { name: 'Rita Reviewer', version: '1' }));
  });

  it('says why there is nothing to ask for, and what was sent', () => {
    expect(nothingToAsk({ done: true } as never)).toBe(t('passage.published.allDone'));
    expect(nothingToAsk({ done: false } as never)).toBe(t('passage.published.alreadyAsked'));
    expect(sentText({ teamId: 't', name: 'Team' }, 'The Team')).toBe(t('passage.page.sentToTeam', { target: 'The Team' }));
    expect(sentText({ profileId: 'p' }, 'Rita')).toBe(t('passage.page.sentToPerson', { target: 'Rita' }));
  });

  it('names the study on the path only when its guide has steps, and the line over it by progress', () => {
    const guide = { pattern: 'Gospels' };
    const step = (n: number) => Array.from({ length: n }, () => ({}));
    expect(studyPathInfo(null)).toBeNull();
    expect(studyPathInfo({ guide, steps: [], doneCount: 0, noteCount: 0 } as never)).toBeNull();
    expect(studyPathInfo({ guide, steps: step(4), doneCount: 1, noteCount: 0 } as never)).toEqual({ name: t('passage.page.studyGuideName', { pattern: 'Gospels' }), total: 4, done: 1 });
    // No guide, and the team chose a guide set's language: one line says that language has none here (LAN-383).
    expect(noStudyLine(null, { pattern: 'FIA', languages: ['swa'] })).toBe('No FIA guide in Swahili for this passage');
    // Several languages chosen (decision 84), none with a guide here: each is named.
    expect(noStudyLine(null, { pattern: 'FIA', languages: ['swa', 'fra'] })).toBe('No FIA guide in Swahili and French for this passage');
    expect(noStudyLine(null, null)).toBeNull();
    expect(noStudyLine(null, { pattern: 'FIA', languages: [] })).toBeNull();
    expect(noStudyLine({ guide, steps: step(4), doneCount: 0, noteCount: 0 } as never, { pattern: 'FIA', languages: ['swa'] })).toBeNull();
    expect(studyLine({ guide, steps: step(4), doneCount: 0, noteCount: 0 } as never)).toBe(t('passage.page.studyNotStarted'));
    expect(studyLine({ guide, steps: step(4), doneCount: 2, noteCount: 0 } as never)).not.toBe(t('passage.page.studyNotStarted'));
  });

  it('says on the Study screen that the chosen guide language has no guide here, not that the organization has none (LAN-383)', () => {
    // A check's guide row opens the Study screen: it says what the path says.
    expect(noGuideWords({ pattern: 'FIA', languages: ['swa'] })).toEqual({ title: 'No FIA guide in Swahili for this passage' });
    expect(noGuideWords(null)).toEqual({ title: t('study.screen.noGuide'), sub: t('study.screen.noGuideSub') });
    expect(noGuideWords({ pattern: 'FIA', languages: [] })).toEqual({ title: t('study.screen.noGuide'), sub: t('study.screen.noGuideSub') });
  });

  it('says on the Study screen that a guide is coming until its guides are looked up, not that there is none', () => {
    // Until the lookup ends, a guide may still come: the screen says it is looking, as the passage's path does.
    const looking = { title: t('getReady.helps.lookingForGuides'), busy: true };
    expect(noGuideWords(null, 'coming')).toEqual(looking);
    expect(noGuideWords({ pattern: 'FIA', languages: ['swa'] }, 'coming')).toEqual(looking);
    // A read that failed needs a connection, so it never says it is looking for good.
    expect(noGuideWords(null, 'connection')).toEqual({ title: t('passage.path.connectForGuides') });
    // Looked up: there is none, or none in the language the team chose.
    expect(noGuideWords(null, null)).toEqual({ title: t('study.screen.noGuide'), sub: t('study.screen.noGuideSub') });
    expect(noGuideWords({ pattern: 'FIA', languages: ['swa'] }, null)).toEqual({ title: 'No FIA guide in Swahili for this passage' });
  });

  it('builds step sheets whose rows feed rowBar (sanity with the matrix fixtures)', () => {
    const r = record('TRANS', 'P-SUBMITTED');
    const step = r.p.steps.find((st) => st.kinds.some((k) => k.kindId === 'peer'))!;
    const sh = stepSheet({ p: r.p, kinds: r.kinds, kind: r.v.kind, step, can: r.can, isAuthor: r.isAuthor, me: r.me, mine: requestIsMine(w.state, r.me), name: w.nameFor('TRANS'), teamName: teamNameIn(w.state, r.kinds), targets: r.targets });
    for (const row of sh.rows) expect(rowBar(row.acts, true).others).toBe((row.acts.second ? 1 : 0) + row.acts.rest.length);
  });
});

describe('Done asks for the check that comes next (decision 127, recordModel.ts nextAfterDone)', () => {
  const kindsOf = (k: WorldPassage, o: Parameters<typeof nextAfterDone>[1]) => nextAfterDone(record('TRANS', k).p, o)?.kinds.map((x) => x.kindId);
  it('offers the first step for a first version, before anything is published', () => {
    expect(kindsOf('P-DRAFT', { publishing: true })).toEqual(['peer', 'bt']);
    expect(nextAfterDone(record('TRANS', 'P-DRAFT').p, { publishing: true })?.pick).toBe('peer');
  });
  it('leaves out a check already asked for', () => {
    expect(kindsOf('P-SUBMITTED', { publishing: true })).toEqual(['bt']);
  });
  it('sends a fix back to the check whose feedback it answers', () => {
    // Waiting on the answer, the check is not offered; the new version answers it, so it is.
    expect(record('TRANS', 'P-NEEDS').model.nextKinds.map((k) => k.kindId)).toEqual(['bt']);
    expect(kindsOf('P-NEEDS', { publishing: true })).toEqual(['peer', 'bt']);
  });
  it('moves past a check that makes content once it is made', () => {
    expect(kindsOf('P-BT', { recordedKindId: 'bt' })).toEqual(['community']);
  });
  it('offers again the checks an earlier version passed, and picks the step the passage is at', () => {
    // Caleb's demo (2026-12-11): Version 1 passed the peer check; Version 2 could go only to the back translation.
    const done = (k: WorldPassage) => nextAfterDone(record('TRANS', k).p, { publishing: true });
    expect(done('P-CHECK')).toMatchObject({ pick: 'consultant' });
    expect(done('P-CHECK')?.kinds.map((x) => x.kindId)).toEqual(['peer', 'bt', 'community', 'consultant']);
    // P-BT: the peer check passed and the back translation is asked for: the peer check again, nothing picked.
    expect(done('P-BT')).toEqual({ kinds: [expect.objectContaining({ kindId: 'peer' })] });
  });
  it('offers every check again when every check is done, and picks none', () => {
    expect(nextAfterDone(record('TRANS', 'P-DONE').p, { publishing: true })).toEqual({
      kinds: ['peer', 'bt', 'community', 'consultant', 'final'].map((kindId) => expect.objectContaining({ kindId }))
    });
  });
  it('offers nothing again after a back translation: only what comes next', () => {
    expect(nextAfterDone(record('TRANS', 'P-DONE').p, { recordedKindId: 'bt' })).toBeUndefined();
  });
});

/** The world with these events of TRANS after its own; folded onto a copy, as the fold changes the state it is given. */
function withMore(specs: { type: string; payload: unknown }[]): LanguageState {
  const clock = new HlcClock(ID.TRANS, () => 1_900_000_000_000);
  return foldLanguage(specs.map((spec, i) => ({ id: `more-${i}`, type: spec.type, orgId: 'org-ui', streamId: w.languageId, actorId: ID.TRANS, deviceId: ID.TRANS, hlc: clock.next(), payload: spec.payload }) as AnyEvent), structuredClone(w.state));
}

/** The world after TRANS publishes Version 2 of `k`, asking nobody. */
function withVersion2(k: WorldPassage): LanguageState {
  return withMore(commands(w.state).publishVersion({ commandId: 'v2', unitId: unitOf(k), cardHashes: ['v2-card'], actorId: ID.TRANS, note: 'Slower' }));
}

describe('asking a check\'s team or a person in Portuguese (i18n/ownWords.ts, LAN-532) and Amharic (i18n/genitive.ts, LAN-676)', () => {
  /** What the passage page and My Work say, in the app's language `code`, when TRANS asks `to` for the check named `check`. */
  const asking = (to: 'team' | 'REV', code: 'pt' | 'am' = 'pt', check = 'Peer check') => {
    addCatalog(code, JSON.parse(readFileSync(join(import.meta.dirname, `../src/i18n/${code}.json`), 'utf8')) as object);
    showLanguage(code);
    try {
      const name = w.nameFor('TRANS');
      const before = record('TRANS', 'P-ASIDE');
      const target = to === 'team' ? { teamId: 'check:peer', name: check } : { profileId: ID.REV };
      const button = (p?: typeof before.p) => askButtonLabel({ target, kindId: 'peer', kinds: before.kinds, name, ...(p ? { p } : {}) });
      const input = { commandId: 'asked', unitId: unitOf('P-ASIDE'), what: 'review' as const, kindId: 'peer', ...(to === 'team' ? { teamId: 'check:peer' } : { profileId: ID.REV }) };
      const after = record('TRANS', 'P-ASIDE', withMore(commands(w.state).ask(input)));
      const entry = recordTimeline(after.v.state, after.p).find((e) => e.type === 'request')!;
      return {
        button: button(), again: button(record('TRANS', 'P-NEEDS').p),
        offline: sentText(target, sendTargetLabel(target, name), true), sent: sentText(target, sendTargetLabel(target, name)),
        row: teamSteps(recordPathInput({ p: after.p, kinds: after.kinds, me: after.me, name, teamName: teamNameIn(after.v.state, after.kinds) })).find((s) => s.kindId === 'peer')!.status,
        history: describeEntry(entry, { p: after.p, kinds: after.kinds, name, anchor: () => '' }).title,
        toRecord: t('passage.record.entry.askedToRecord', { who: sendTargetLabel(target, name) }),
        waiting: waitingWho({ what: 'review', ...input }, { name, checkName: () => check })
      };
    } finally { showLanguage('en'); }
  };

  it('writes "à equipe" where "a" meets the team\'s article, and leaves "para a equipe" and the team alone', () => {
    const said = asking('team');
    expect(said).toMatchObject({
      button: 'Pedir à equipe Peer check', again: 'Pedir à equipe Peer check de novo',
      offline: 'Pedido à equipe Peer check. Chega quando este aparelho estiver conectado.',
      sent: 'Enviado para a equipe Peer check: qualquer pessoa da equipe vai ver em Meu trabalho',
      row: 'pedida à equipe Verificação por colega', toRecord: 'Pediu à equipe Peer check para gravar', waiting: 'a equipe Peer check'
    });
    expect(said.history).toMatch(/^Pediu à equipe Verificação por colega: /);
  });

  it('keeps "a" before a person\'s name', () => {
    const said = asking('REV');
    expect(said).toMatchObject({
      button: `Pedir a ${NAMES.REV}`, again: `Pedir a ${NAMES.REV} de novo`, row: `pedida a ${NAMES.REV}`, waiting: NAMES.REV,
      offline: `Pedido a ${NAMES.REV}. Chega quando este aparelho estiver conectado.`, toRecord: `Pediu a ${NAMES.REV} para gravar`
    });
    expect(said.history.startsWith(`Pediu a ${NAMES.REV}: `)).toBe(true);
  });

  it('writes one "የ" in Amharic before the team of a check whose name starts with it', () => {
    const said = asking('team', 'am', 'የአቻ ፍተሻ');
    for (const words of Object.values(said)) {
      expect(words).toContain('የአቻ ፍተሻ ቡድን');
      expect(words).not.toContain('የየ');
    }
  });
});

describe('the record asks for a check only an earlier version passed (recordModel.ts nextKinds)', () => {
  it('Version 1, peer check passed: the back translation only, as before', () => {
    expect(record('TRANS', 'P-BT').model.nextKinds.map((k) => k.kindId)).toEqual([]);
    expect(record('TRANS', 'P-CHECK').model.nextKinds.map((k) => k.kindId)).toEqual(['consultant']);
  });
  it('Version 2: every check Version 1 passed is offered again, and the step the passage is at stays picked', () => {
    const r = record('TRANS', 'P-CHECK', withVersion2('P-CHECK'));
    expect(r.p.versions.map((v) => v.n)).toEqual([1, 2]);
    expect(r.model.nextKinds.map((k) => k.kindId)).toEqual(['peer', 'bt', 'community', 'consultant']);
    expect(r.model.nextKind?.kindId).toBe('consultant');
    expect(r.model.main).toMatchObject({ id: 'ask', kindId: 'consultant' });
    // Picking the peer check on the ask page asks for it.
    expect(record('TRANS', 'P-CHECK', withVersion2('P-CHECK'), 'peer').model.nextKind?.kindId).toBe('peer');
  });
});

describe('who records it, on the Record step (recordModel.ts recordAskLine)', () => {
  const line = (who: WorldRole, k: WorldPassage, earlier = false) => {
    const r = record(who, k);
    return recordAskLine(r.p, { can: r.can, earlier });
  };

  it('names the person asked to record a passage nobody has recorded', () => {
    expect(line('COORD', 'P-NEW')).toEqual({ people: [ID.TRANS], teams: [] });
  });

  it('is empty while nobody is asked, so the line says Ask someone', () => {
    expect(line('COORD', 'P-DRAFT')).toEqual({ people: [], teams: [] });
  });

  it('is not there once a version is published, on an earlier section, or for someone who may not ask', () => {
    expect(line('COORD', 'P-SUBMITTED')).toBeUndefined();
    expect(line('COORD', 'P-NEW', true)).toBeUndefined();
    expect(record('VIEW', 'P-NEW').can.ask).toBe(false);
    expect(line('VIEW', 'P-NEW')).toBeUndefined();
  });
});
