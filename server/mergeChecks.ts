import { REPOSITORY } from './tutorialFeedback';
import { EMAIL } from './userIssues';

/**
 * After each merge into main, Claude checks the open items of the ops dashboard
 * against what the merge changed, and proves each one it may have fixed before
 * anyone calls it fixed (docs/decisions/2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md,
 * migration 20261216003000_ops_merge_checks.sql). The workflow linear-sync.yml
 * talks to the app Worker's door (apps/web/worker/mergeChecks.ts): it reads the
 * open research items and tutorial suggestions, keeps the new checks, takes the
 * checks whose time came, and sends back what the proof found. This module
 * checks what the workflow sends.
 */

/** Linear issue, research item or tutorial suggestion, as ops.merge_checks keeps it. */
export const ITEM = /^([A-Z]{1,10}-[0-9]{1,7}|research:[a-z0-9][a-z0-9-]{2,59}|tutorial:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
/** The longest words the database keeps. */
export const WORDS_MAX = { why: 600, proof: 800, missing: 400 } as const;
/** What the proof may find. unproven is the database's: a wait past the last try. */
export const FINDINGS = ['fixed', 'gone', 'still', 'wait', 'not', 'closed'] as const;
export type Finding = (typeof FINDINGS)[number];
/** At most this many in one call. */
const NEW_MAX = 500;
const DONE_MAX = 100;

const RUN = new RegExp(`^https://github\\.com/${REPOSITORY.replace('/', '\\/')}/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$`);
const LINK = /https?:\/\//i;

/** New checks: an item a merge may have fixed (pr), or an item an admin asked to check again (pr null). */
export interface NewChecks {
  runUrl: string;
  checks: { item: string; pr: number | null; mergedAt: string | null; why: string | null }[];
}

/** What the proof found for each check it took. */
export interface DoneChecks {
  runUrl: string;
  /**
   * `held`: a wait while the item's fix waits for its merge, which counts no try
   * (docs/decisions/2026-12-17-prove-once-before-the-merge.md).
   */
  checks: { id: number; finding: Finding; proof: string | null; missing: string | null; foundPr: number | null; checkAt: string | null; held?: boolean }[];
}

export class MergeChecksError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MergeChecksError';
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Claude's words, trimmed: null when empty; never an address or a link. */
function words(v: unknown, max: number, where: string): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') throw new MergeChecksError(`${where}: words`);
  const t = v.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (t.length > max) throw new MergeChecksError(`${where}: at most ${max} characters`);
  if (EMAIL.test(t) || LINK.test(t)) throw new MergeChecksError(`${where}: no address and no link`);
  return t;
}

function prOf(v: unknown, where: string): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 100_000_000) throw new MergeChecksError(`${where}: a pull request's number`);
  return n;
}

function timeOf(v: unknown, where: string): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string' || !Number.isFinite(Date.parse(v))) throw new MergeChecksError(`${where}: a time`);
  return new Date(Date.parse(v)).toISOString();
}

function runOf(input: Record<string, unknown>): string {
  const runUrl = input['runUrl'];
  if (typeof runUrl !== 'string' || !RUN.test(runUrl)) throw new MergeChecksError(`runUrl: a run of ${REPOSITORY}`);
  return runUrl;
}

/** The new checks the workflow sent, checked; a MergeChecksError says what is wrong. */
export function parseNewChecks(input: unknown): NewChecks {
  if (!isObj(input)) throw new MergeChecksError('an object');
  const runUrl = runOf(input);
  const list = input['checks'];
  if (!Array.isArray(list) || list.length > NEW_MAX) throw new MergeChecksError(`checks: a list of at most ${NEW_MAX}`);
  const seen = new Set<string>();
  const checks = list.map((c, n) => {
    const where = `checks[${n}]`;
    if (!isObj(c)) throw new MergeChecksError(`${where}: an object`);
    const item = c['item'];
    if (typeof item !== 'string' || !ITEM.test(item)) throw new MergeChecksError(`${where}.item: an issue, research:<tag> or tutorial:<id>`);
    const pr = prOf(c['pr'], `${where}.pr`);
    const key = `${item} ${pr ?? 0}`;
    if (seen.has(key)) throw new MergeChecksError(`${where}: once for each item and pull request`);
    seen.add(key);
    return { item, pr, mergedAt: timeOf(c['mergedAt'], `${where}.mergedAt`), why: words(c['why'], WORDS_MAX.why, `${where}.why`) };
  });
  return { runUrl, checks };
}

/**
 * What the proof found, checked. fixed, gone and still carry the proof; wait and the last try carry what is missing,
 * and wait when Claude looks again.
 */
export function parseDoneChecks(input: unknown): DoneChecks {
  if (!isObj(input)) throw new MergeChecksError('an object');
  const runUrl = runOf(input);
  const list = input['checks'];
  if (!Array.isArray(list) || list.length > DONE_MAX) throw new MergeChecksError(`checks: a list of at most ${DONE_MAX}`);
  const seen = new Set<number>();
  const checks = list.map((c, n) => {
    const where = `checks[${n}]`;
    if (!isObj(c)) throw new MergeChecksError(`${where}: an object`);
    const id = Number(c['id']);
    if (!Number.isInteger(id) || id < 1 || seen.has(id)) throw new MergeChecksError(`${where}.id: a check's id, once`);
    seen.add(id);
    const finding = c['finding'];
    if (typeof finding !== 'string' || !(FINDINGS as readonly string[]).includes(finding)) throw new MergeChecksError(`${where}.finding: ${FINDINGS.join(', ')}`);
    const proof = words(c['proof'], WORDS_MAX.proof, `${where}.proof`);
    const missing = words(c['missing'], WORDS_MAX.missing, `${where}.missing`);
    if ((finding === 'fixed' || finding === 'gone' || finding === 'still') && !proof) throw new MergeChecksError(`${where}.proof: what Claude ran or read, and what it showed`);
    if (finding === 'wait' && !missing) throw new MergeChecksError(`${where}.missing: what a proof still needs`);
    const held = c['held'];
    if (held !== undefined && held !== false && !(held === true && finding === 'wait')) throw new MergeChecksError(`${where}.held: true only with wait`);
    return { id, finding: finding as Finding, proof, missing, foundPr: prOf(c['foundPr'], `${where}.foundPr`), checkAt: timeOf(c['checkAt'], `${where}.checkAt`), ...(held === true ? { held: true } : {}) };
  });
  return { runUrl, checks };
}
