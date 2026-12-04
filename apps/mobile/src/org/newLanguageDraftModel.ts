// What New language keeps on this phone while it is set up (decision 127,
// docs/decisions/2026-12-03-an-update-keeps-the-page-and-new-language.md):
// the step and page it is on, every answer, its checks' draft, and the
// languages a Continue already added. Opened again after the app restarted
// (an update, a crash, the phone turned off), it is on the same page with
// the same answers. Pure: screens/org.tsx NewLanguage gives it to useKeptForm.
import type { TranslateAnswers } from '../breakup/model';
import type { LanguageDraft } from '../checks/languageDraftModel';
import { isRecord } from '../drafts/draftModel';
import type { LanguoidHit } from './languoidModel';
import type { NewOne } from './newLanguage';
import type { FlowPage, LanguagePage, MaterialPage } from './newLanguageModel';
import type { LanguageScope } from './orgAdmin';

export interface NewLanguageKept {
  v: 1;
  step: number;
  languagePage: LanguagePage;
  name: string;
  code: string;
  picked: LanguoidHit | null;
  filled: string | null;
  many: boolean;
  joins: string | null;
  newCluster: string;
  clusterTitle: string;
  batch: NewOne[];
  existing: string[];
  scope: LanguageScope;
  chosenBooks: string[];
  materialPage: MaterialPage;
  ticked: Record<string, boolean>;
  flowPage: FlowPage;
  flowKey: string | null;
  moreFlows: boolean;
  readsPicked: string[] | null;
  translate: TranslateAnswers;
  /** Its checks before it exists (decision 146), as checks/draft.ts holds them. */
  checks: LanguageDraft | null;
  /** Languages a Continue already added: tried again, they are not added twice. */
  made: { key: string; languageId: string; name: string }[];
  /** Added: the last step, inviting people to it. */
  created: { languages: { languageId: string; name: string }[]; cluster: string | null } | null;
}

/**
 * What to keep: nothing on the overview before anything is answered, so
 * opening New language and closing it leaves nothing behind.
 */
export function keptOrNothing(k: NewLanguageKept, entered: boolean): NewLanguageKept | null {
  return k.step === 0 && !entered ? null : k;
}

/**
 * A kept set-up whose languages were already added is only the invite page
 * left: after an hour it is finished, not unfinished, and New language opens
 * fresh.
 */
export const ADDED_KEPT_MS = 60 * 60 * 1000;
export function keepRestoring(k: NewLanguageKept, savedAt: number, nowMs: number): boolean {
  return !k.created || nowMs - savedAt < ADDED_KEPT_MS;
}

// ---- guards: a kept value this version cannot read is dropped, not shown half ----

const isString = (x: unknown): x is string => typeof x === 'string';
const isStringOrNull = (x: unknown): x is string | null => x === null || typeof x === 'string';
const isBool = (x: unknown): x is boolean => typeof x === 'boolean';
const listOf = (guard: (y: unknown) => boolean) => (x: unknown): boolean => Array.isArray(x) && x.every(guard);
const oneOf = (...xs: string[]) => (x: unknown): boolean => typeof x === 'string' && xs.includes(x);
const isStringList = listOf(isString);

const isHit = (x: unknown) => isRecord(x) && isString(x['id']) && isString(x['name']) && isBool(x['dialect'])
  && isStringOrNull(x['parentName']) && isStringOrNull(x['alsoCalled']) && isString(x['code']);
const isNewOne = (x: unknown) => isRecord(x) && isString(x['key']) && isString(x['name']) && isString(x['code']) && isStringOrNull(x['languoidId']);
const isMade = (x: unknown) => isRecord(x) && isString(x['languageId']) && isString(x['name']);
const isTranslate = (x: unknown) => isRecord(x) && isStringOrNull(x['numberingCode']) && isBool(x['everyLanguage'])
  && (x['what'] === null || oneOf('bible', 'else')(x['what'])) && isStringOrNull(x['key']) && isStringOrNull(x['outlineKey'])
  && isString(x['page']) && isRecord(x['found']) && isStringList(x['quizTrail']);
const isChecks = (x: unknown) => x === null || (isRecord(x) && isString(x['name']) && isStringList(x['reads']) && isString(x['actorId'])
  && isString(x['from']) && typeof x['startedMs'] === 'number' && typeof x['given'] === 'number'
  && listOf((s) => isRecord(s) && isString(s['id']) && isString(s['type']))(x['specs']));
const isCreated = (x: unknown) => x === null || (isRecord(x) && listOf(isMade)(x['languages']) && isStringOrNull(x['cluster']));

export function isNewLanguageKept(x: unknown): x is NewLanguageKept {
  return isRecord(x) && x['v'] === 1 && typeof x['step'] === 'number' && Number.isInteger(x['step']) && x['step'] >= 0 && x['step'] <= 5
    && oneOf('name', 'team')(x['languagePage']) && isString(x['name']) && isString(x['code'])
    && (x['picked'] === null || isHit(x['picked'])) && isStringOrNull(x['filled']) && isBool(x['many'])
    && isStringOrNull(x['joins']) && isString(x['newCluster']) && isString(x['clusterTitle'])
    && listOf(isNewOne)(x['batch']) && isStringList(x['existing']) && oneOf('nt', 'ot', 'all', 'custom')(x['scope'])
    && isStringList(x['chosenBooks']) && oneOf('languages', 'material')(x['materialPage'])
    && isRecord(x['ticked']) && Object.values(x['ticked']).every(isBool)
    && oneOf('pick', 'checks')(x['flowPage']) && isStringOrNull(x['flowKey']) && isBool(x['moreFlows'])
    && (x['readsPicked'] === null || isStringList(x['readsPicked'])) && isTranslate(x['translate'])
    && isChecks(x['checks']) && listOf((m) => isMade(m) && isString((m as Record<string, unknown>)['key']))(x['made'])
    && isCreated(x['created'])
    // The last step is only there once something was added.
    && (x['step'] !== 5 || x['created'] !== null);
}
