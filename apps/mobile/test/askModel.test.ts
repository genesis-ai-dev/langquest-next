import { describe, expect, it } from 'vitest';
import { isStored, languageLines, type LanguageState } from '@langquest-next/core';
import { askDoneText, askInput, askModel, LINK_DAYS, linkMessage, linkSpec, linkSummary, NO_LINK_PICKS, TEAM, type AskPicks, type LinkPicks } from '../src/passage/askModel';
import { askCandidates } from '../src/passage/recordTextModel';
import { passageView } from '../src/passage/passageView';
import { t } from '../src/i18n';
import { ID, NAMES, passageWorld, unitOf, type WorldPassage, type WorldRole } from './passageWorld';

const w = passageWorld();
const picks = (over: Partial<AskPicks> = {}): AskPicks => ({
  mode: 'team', who: null, ...over
});

/** The ask screen's model as `who` sees it on passage `k`. */
function ask(who: WorldRole, k: WorldPassage, what: 'record' | 'review', kindId: string | undefined, p: AskPicks, state: LanguageState = w.state) {
  const v = passageView(state, unitOf(k), w.languageId, 'Alpha');
  const me = ID[who];
  const lines = languageLines(state);
  const candidates = askCandidates(state, w.org, { languageId: w.languageId, what, ...(kindId ? { kindId } : {}), me, lines });
  return { v, model: askModel({ v, org: w.org, me, name: w.nameFor(who), what, kindId, candidates, picks: p, lines }) };
}

describe('Someone else: who is listed and what Ask says (askModel.ts)', () => {
  it('titles asking for a first recording and for a new version differently', () => {
    expect(ask('COORD', 'P-NEW', 'record', undefined, picks()).model.title).toBe(t('passage.ask.titleRecord'));
    expect(ask('COORD', 'P-SUBMITTED', 'record', undefined, picks()).model.title).toBe(t('passage.ask.titleNewVersion'));
    expect(ask('COORD', 'P-SUBMITTED', 'review', 'peer', picks()).model.title).toBe(t('passage.ask.titleKind', { kind: 'Peer check' }));
  });

  it('puts the check\'s people first, and sorts the rest by name', () => {
    const { model } = ask('COORD', 'P-SUBMITTED', 'review', 'peer', picks());
    expect(model.usual.map((c) => c.profileId).sort()).toEqual([ID.REV, ID.TREV].sort());
    expect(model.usual.every((c) => c.onCheck)).toBe(true);
    const names = model.others.map((c) => NAMES[c.profileId as never] ?? c.profileId);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    expect([...model.usual, ...model.others].map((c) => c.profileId)).not.toContain(ID.COORD);
  });

  it('makes the check\'s team the first choice when it has one, and asks it by name', () => {
    const { model } = ask('COORD', 'P-SUBMITTED', 'review', 'peer', picks());
    expect(model.team).toBeDefined();
    expect(model.teamPeople.sort()).toEqual([ID.REV, ID.TREV].sort());
    expect(model.chosen).toBe(TEAM);
    expect(model.target).toBe(t('passage.record.theTeam', { team: model.team!.name }));
    expect(model.ready).toBe(true);
    expect(model.buttonLabel).toBe(t('passage.published.askTarget', { target: model.target }));
    // A person picked beats the team.
    expect(ask('COORD', 'P-SUBMITTED', 'review', 'peer', picks({ who: ID.REV })).model.chosen).toBe(ID.REV);
  });

  it('has no team and nobody chosen for a check nobody is set to do; Ask is then off', () => {
    const { model } = ask('COORD', 'P-SUBMITTED', 'review', 'community', picks());
    expect(model.team).toBeUndefined();
    expect(model.teamPeople).toEqual([]);
    expect(model.chosen).toBeNull();
    expect(model.target).toBe('');
    expect(model.ready).toBe(false);
    expect(model.buttonLabel).toBe(t('passage.ask.chooseSomeone'));
  });

  it('asks the person picked by their first name', () => {
    const { model } = ask('COORD', 'P-SUBMITTED', 'review', 'peer', picks({ who: ID.REV }));
    expect(model.chosen).toBe(ID.REV);
    expect(model.target).toBe(NAMES.REV);
    expect(model.ready).toBe(true);
    expect(model.buttonLabel).toBe(t('passage.ask.askName', { name: 'Rita' }));
    expect(askDoneText(model)).toBe(t('passage.ask.doneTeam', { name: NAMES.REV }));
  });

  it('makes a link for someone without the app, with nothing to fill in first, and none for a recording', () => {
    expect(ask('COORD', 'P-NEW', 'record', undefined, picks({ mode: 'outside' })).model.outside).toBe(false);
    const { model } = ask('COORD', 'P-SUBMITTED', 'review', 'community', picks({ mode: 'outside' }));
    expect(model.outside).toBe(true);
    expect(model.ready).toBe(true);
    expect(model.target).toBe('');
    expect(model.buttonLabel).toBe(t('passage.ask.makeLink'));
  });

  it('carries the check\'s own questions, none for a recording', () => {
    expect(ask('COORD', 'P-DONE', 'review', 'consultant', picks()).model.asked.map((q) => q.q.text)).toContain('Does it carry the meaning of the original?');
    expect(ask('COORD', 'P-NEW', 'record', undefined, picks()).model.asked).toEqual([]);
  });
});

describe('the ask command it builds', () => {
  const build = (who: WorldRole, p: AskPicks, extra: Partial<Parameters<typeof askInput>[0]> = {}) => {
    const { model } = ask(who, 'P-SUBMITTED', 'review', 'peer', p);
    return askInput({ commandId: 'c', unitId: 'u', what: 'review', model, note: '', noteHash: null, questions: [], ...extra });
  };

  it('sends to the person picked, with a trimmed note and no due date', () => {
    const p = picks({ who: ID.REV });
    expect(build('COORD', p, { note: ' listen for verse 3 ', noteHash: 'nh' })).toEqual({
      commandId: 'c', unitId: 'u', what: 'review', kindId: 'peer', profileId: ID.REV, note: 'listen for verse 3', noteBlobHash: 'nh'
    });
  });

  it('adds the questions to a check and leaves them off a recording', () => {
    const questions = [{ id: 'ask:1', text: 'Clear?', type: 'yesno' as const }];
    expect(build('COORD', picks({ who: ID.REV }), { questions })).toMatchObject({ questions });
    const { model } = ask('COORD', 'P-NEW', 'record', undefined, picks({ who: ID.TRANS }));
    const rec = askInput({ commandId: 'c', unitId: 'u', what: 'record', model, note: '', noteHash: null, questions });
    expect(rec).toEqual({ commandId: 'c', unitId: 'u', what: 'record', profileId: ID.TRANS });
  });

  it('has a team marker that no profile id can equal', () => {
    expect(Object.values(ID)).not.toContain(TEAM);
  });
});

describe('the review link someone without the app gets (docs/decisions/2026-12-26-someone-without-the-app-gets-a-review-link.md)', () => {
  /** The world with the server holding these files, or a kind or a step changed. */
  const stored = (over: Partial<LanguageState> = {}, k: WorldPassage = 'P-SUBMITTED'): LanguageState => {
    const state = { ...w.state, ...over };
    const latest = passageView(state, unitOf(k), w.languageId, 'Alpha').p.latest!;
    return { ...state, blobs: Object.fromEntries(latest.cardHashes.map((h) => [h, { size: 1, hlc: '1', eventId: h, stored: true }])) as LanguageState['blobs'] };
  };
  const link = (kindId: string, state: LanguageState, over: Partial<LinkPicks> = {}, takeId?: string) => {
    const { v, model } = ask('COORD', 'P-SUBMITTED', 'review', kindId, picks({ mode: 'outside' }), state);
    return { v, model, spec: linkSpec({ v, orgId: 'o', model, picks: { ...NO_LINK_PICKS, ...over }, ...(takeId ? { takeId } : {}) }) };
  };

  it('plays the latest version, counts toward an ordinary check, and stays open 14 days, by default', () => {
    const { v, spec } = link('peer', stored());
    expect(spec).toEqual({
      orgId: 'o', languageId: w.languageId, unitId: unitOf('P-SUBMITTED'), takeId: v.p.latest!.takeId, kindId: 'peer', counts: true, expiresInDays: 14
    });
  });

  it('keeps the picks: feedback only, who it is for (trimmed, and no longer than the server keeps), and the days', () => {
    expect(link('peer', stored(), { counts: false, forWhom: ' Pastor Garang ', days: 30 }).spec).toMatchObject({ counts: false, label: 'Pastor Garang', expiresInDays: 30 });
    expect(link('peer', stored(), { forWhom: 'x'.repeat(200) }).spec!.label).toHaveLength(120);
    expect(LINK_DAYS.every((d) => d >= 1 && d <= 90)).toBe(true);
  });

  it('plays the version its button belonged to', () => {
    const state = stored();
    const { v } = link('peer', state);
    const older = { ...v.p.latest!, takeId: 'older' };
    const view = { ...v, p: { ...v.p, versions: [older, ...v.p.versions] } };
    const { model } = link('peer', state);
    expect(linkSpec({ v: view, orgId: 'o', model, picks: NO_LINK_PICKS, takeId: 'older' })?.takeId).toBe('older');
  });

  it('waits until the server has all of the version\'s sound', () => {
    const state = stored();
    const hashes = passageView(state, unitOf('P-SUBMITTED'), w.languageId, 'Alpha').p.latest!.cardHashes;
    expect(hashes.every((h) => isStored(state, h))).toBe(true);
    expect(link('peer', { ...state, blobs: {} }).spec).toBeNull();
  });

  it('is feedback only where a good answer cannot do the step\'s work, whatever was picked', () => {
    // A back translation is made, not judged; the consultant check hears it and is a checkpoint.
    for (const kindId of ['bt', 'consultant']) {
      const { model, spec } = link(kindId, stored(), { counts: true });
      expect(model.linkMayCount, kindId).toBe(false);
      expect(spec!.counts, kindId).toBe(false);
      expect(linkSummary(model, NO_LINK_PICKS), kindId).toBe(`${t('passage.ask.linkFeedback')} · ${t('passage.ask.linkDays', { count: 14 })}`);
    }
  });

  it('is feedback only at a check that hears what another step makes, and at a step closed to links', () => {
    // The peer check hears the back translation.
    const bt = passageView(w.state, unitOf('P-SUBMITTED'), w.languageId, 'Alpha').kinds.find((k) => k.id === 'bt')!;
    const hears = stored({ reviewKinds: { ...w.state.reviewKinds, bt: { value: { ...bt, produces: { ...bt.produces!, checkedBy: 'peer' } }, hlc: '9', eventId: 'e' } } as LanguageState['reviewKinds'] });
    expect(link('peer', hears).model.linkMayCount).toBe(false);
    const step = passageView(w.state, unitOf('P-SUBMITTED'), w.languageId, 'Alpha').p.flow.steps.find((st) => st.kindIds.includes('peer'))!;
    const closed = stored({ stepLinks: { [step.id]: { value: false, hlc: '9', eventId: 'e' } } as NonNullable<LanguageState['stepLinks']> });
    expect(link('peer', closed).model.linkMayCount).toBe(false);
  });

  it('writes the message: the greeting, any words typed, then the link', () => {
    const greet = t('passage.record.guestMessageNoName', { passage: 'Mark 1', language: 'Alpha' });
    const url = 'https://example.org/r/x';
    expect(linkMessage({ passage: 'Mark 1', language: 'Alpha', url, words: ' Thank you ' })).toBe(`${greet}\n\nThank you\n\n${url}`);
    expect(linkMessage({ passage: 'Mark 1', language: 'Alpha', url, words: ' ' })).toBe(`${greet}\n\n${url}`);
  });
});
