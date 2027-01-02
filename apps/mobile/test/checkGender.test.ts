// A check, a back translation, a version and a request are feminine nouns in
// French, Spanish and Portuguese, so what a line says of one is feminine too:
// "Vérification par un pair · demandée à Ruth" (LAN-678). The lines are read
// through the screens' own models, on passages whose checks were asked for,
// set aside, answered and recorded.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  commands, derivePassage, foldLanguage, HlcClock, recordTimeline,
  type AnyEvent, type EventSpec, type LanguageState
} from '@langquest-next/core';
import { addCatalog, showLanguage, t } from '../src/i18n';
import { deriveKinds, stateLabel } from '../src/i18n/coreText';
import { passageView } from '../src/passage/passageView';
import { teamSteps } from '../src/passage/pathModel';
import { recordPathInput } from '../src/passage/recordModel';
import { askCandidates, describeEntry, kindRowSub } from '../src/passage/recordTextModel';
import { reviewDetailModel } from '../src/passage/reviewModel';
import { reviewSentText } from '../src/reviewing/reviewSendModel';
import { screenTitle } from '../src/shell/flow';
import { workSub } from '../src/work/homeModel';
import { ID, passageWorld, unitOf, type WorldPassage } from './passageWorld';

/** The world's language with more on its record, written by `who`. */
function adding(state: LanguageState, who: string, specs: EventSpec[]): LanguageState {
  const clock = new HlcClock('later', () => 4_000_000_000_000);
  return foldLanguage(specs.map((s) => ({
    id: s.id, type: s.type, orgId: 'o', streamId: 'alpha', actorId: who, deviceId: 'later', hlc: clock.next(), payload: s.payload
  }) as AnyEvent), structuredClone(state));
}

/** What `read` gives with the app in `code`. */
function inLanguage<T>(code: string, read: () => T): T {
  addCatalog(code, JSON.parse(readFileSync(join(import.meta.dirname, `../src/i18n/${code}.json`), 'utf8')) as object);
  showLanguage(code);
  try { return read(); } finally { showLanguage('en'); }
}

const w = passageWorld();
const name = w.nameFor('TRANS');

/** One passage's lines about its checks: the path, a check's own line, and the history. */
function passageLines(key: WorldPassage, state: LanguageState) {
  const unitId = unitOf(key);
  const p = derivePassage(state, unitId);
  const kinds = deriveKinds(state);
  const row = (kindId: string) => teamSteps(recordPathInput({ p, kinds, me: ID.TRANS, name })).find((r) => r.kindId === kindId)!.status;
  const sub = (kindId: string, who: 'TRANS' | 'REV') => {
    const step = p.steps.find((s) => s.kinds.some((k) => k.kindId === kindId))!;
    return kindRowSub({ status: step.kinds.find((k) => k.kindId === kindId)!, kind: kinds.find((k) => k.id === kindId)!, step, me: ID[who], name: w.nameFor(who) });
  };
  const history = recordTimeline(state, p).map((e) => describeEntry(e, { p, kinds, name, anchor: () => '' }));
  return { p, row, sub, history };
}

/** What a translator reads of the checks, with the app in the language showing. */
function lines() {
  // The peer check is asked of Rita, as the translator asks for it; the community check is set aside already.
  const aside = adding(w.state, ID.TRANS, commands(w.state).ask({ commandId: 'ask', unitId: unitOf('P-ASIDE'), what: 'review', kindId: 'peer', profileId: ID.REV }));
  const asked = passageLines('P-ASIDE', aside);
  const made = passageLines('P-CHECK', w.state);
  const v = passageView(w.state, unitOf('P-CHECK'), w.languageId, 'Alpha');
  const bt = v.p.reviews.find((r) => r.kindId === 'bt')!;
  const logged = { logged: true, outcome: 'looks_good', mine: true, toMine: false, offline: false, name: '', check: 'X' } as const;
  return {
    asked: asked.row('peer'),
    askedMe: asked.sub('peer', 'REV'),
    setAside: asked.row('community'),
    setAsideWhy: asked.sub('community', 'TRANS').split(':')[0]!.trim(),
    requestIs: asked.history.find((h) => h.icon === 'people')!.sub,
    recorded: made.sub('bt', 'TRANS').split(' · ')[0]!,
    recordedTitle: made.history.find((h) => h.icon === 'swap')!.title,
    recordedOutcome: reviewDetailModel({ v, review: bt, me: ID.TRANS, name, mayAnswer: false }).outcome,
    addedToRecord: reviewSentText({ ...logged, checkpoint: false }),
    myWork: workSub('X', { by: 'Rita' }),
    state: [stateLabel('asked'), stateLabel('skipped')].join(' / '),
    alreadyDone: screenTitle('add_record')
  };
}

describe('a check, feminine in the sentence about it', () => {
  it('in French', () => {
    expect(inLanguage('fr', lines)).toEqual({
      asked: 'demandée à Rita Reviewer',
      askedMe: 'Pour vous · demandée par Tom Translator',
      setAside: 'mise de côté',
      setAsideWhy: 'Mise de côté',
      requestIs: 'ouverte',
      recorded: 'Enregistrée par Rita Reviewer',
      recordedTitle: 'Rétrotraduction · enregistrée',
      recordedOutcome: 'Rétrotraduction enregistrée',
      addedToRecord: 'X\u00a0: ajoutée à l’historique',
      myWork: 'X · demande faite par Rita',
      state: 'Demandée / Mise de côté',
      alreadyDone: 'Déjà faite'
    });
  });

  it('in Spanish, whose path says "se pidió a", and in Portuguese', () => {
    expect(inLanguage('es', lines)).toMatchObject({
      asked: 'se pidió a Rita Reviewer', askedMe: 'Tom Translator te la pidió', setAside: 'apartada', setAsideWhy: 'Apartada', requestIs: 'abierta',
      recorded: 'Grabada por Rita Reviewer', recordedTitle: 'Retrotraducción · grabada', recordedOutcome: 'Retrotraducción grabada',
      myWork: 'X · solicitud hecha por Rita', state: 'Pedida / Apartada'
    });
    expect(inLanguage('pt', lines)).toMatchObject({
      asked: 'pedida a Rita Reviewer', setAside: 'deixada de lado', recorded: 'Gravada por Rita Reviewer', recordedTitle: 'Retrotradução · gravada', state: 'Pedida / Deixada de lado'
    });
  });

  // Lines a screen writes itself, beside a check, a back translation or a request.
  const onScreens = () => ({
    askedBy: t('passage.review.askedBy', { name: 'Ana' }),
    madeFrom: t('passage.review.madeFrom', { version: 'V' }),
    olderVersion: t('review.parts.madeFromOlder', { from: 1, now: 2 }).split(/ — |; /)[0],
    didThis: t('passage.ask.last.recorded', { name: 'Ana', version: 1 }),
    legend: t('passage.grid.kindRecorded', { kind: 'X' }),
    notDone: t('passage.page.marks.todo').split(': ')[1],
    takenBack: t('passage.record.entry.undone', { when: 'W' }),
    loggedBy: t('passage.record.entry.loggedBy', { name: 'Ana' }),
    published: t('backTranslation.whatPublished', { what: 'X' }),
    byLink: t('passage.record.sub.byLinkOver', { channel: 'SMS' }),
    update: t('account.updates.madeFromYours', { name: 'Ana' }),
    whoReviewed: t('review.screen.whoReviewed'),
    whoChanges: t('review.screen.goesToTitle'),
    withdraw: t('passage.page.actionHelp.send').split('. ')[1]
  });

  it('on the lines the screens write themselves', () => {
    expect(inLanguage('fr', onScreens)).toEqual({
      askedBy: 'Demandée par Ana', madeFrom: 'Faite à partir de V', olderVersion: 'Faite d’après la version 1', didThis: 'Faite par Ana pour la version 1',
      legend: 'X\u00a0: enregistrée', notDone: 'pas encore faite.', takenBack: 'annulée W', loggedBy: 'Notée par Ana', published: 'X publiée.',
      byLink: 'non envoyée par l’application · SMS', update: 'Ana l’a faite à partir de votre version.',
      whoReviewed: 'Qui l’a vérifiée\u00a0?', whoChanges: 'Qui la modifie ?', withdraw: 'Vous pourrez la retirer ensuite.'
    });
    expect(inLanguage('es', onScreens)).toEqual({
      askedBy: 'Pedida por Ana', madeFrom: 'Hecha a partir de V', olderVersion: 'Hecha a partir de la versión 1', didThis: 'Hecha por Ana para la versión 1',
      legend: 'X grabada', notDone: 'todavía no está hecha.', takenBack: 'deshecha W', loggedBy: 'Anotada por Ana', published: 'X publicada.',
      byLink: 'la app no la envió · SMS', update: 'Ana la hizo a partir de tu versión.',
      whoReviewed: '¿Quién la revisó?', whoChanges: '¿Quién la cambia?', withdraw: 'Puedes retirarla después.'
    });
  });

  it('with words that fit both, where one line is also about a recording or a draft', () => {
    const both = () => [
      t('work.waiting.askedWhen', { when: 'W' }), t('work.waiting.askedJustNow'), t('review.parts.asked', { name: 'Ana' }),
      t('passage.record.entry.broughtBack', { when: 'W' }), t('passage.versions.deleted', { name: 'X' })
    ];
    expect(inLanguage('fr', both)).toEqual(['demande faite W', 'demande faite à l’instant', 'Demande faite par Ana', 'de retour W', 'Supprimé\u00a0: X.']);
    expect(inLanguage('es', both)).toEqual(['solicitud hecha W', 'solicitud hecha hace un momento', 'Solicitud hecha por Ana', 'se recuperó W', 'Se eliminó X.']);
    expect(inLanguage('pt', both).at(-1)).toBe('Apagado: X.');
  });
});
