// Each kept passage's Bible text, as its download counts it beside its
// recordings and its Bible audio (docs/decisions/2026-12-16-a-downloads-sheet-counts-by-the-lists-types.md):
// of a library Bible, the document of the passage's book, which is its text;
// of a Bible from Bible Brain, the passage's chapters. sources/offline.ts
// works out which each passage wants and which are on this device, and the
// text read ahead (helps/helpsAhead.ts) says which could not come;
// offlineText.ts folds them into a passage's counts. Nothing here reads
// storage or the network.

export interface BibleTextState {
  /** Per passage, the keys of the Bible text it wants (sources/offlineModel.ts `textWantsByUnit`). */
  wanted: ReadonlyMap<string, readonly string[]>;
  /** Passages whose wants are worked out. Of the others the device cannot say their Bible text is here. */
  known: ReadonlySet<string>;
  /** Keys on this device. */
  here: ReadonlySet<string>;
  /**
   * Keys that cannot come now: Bible Brain's text offline, which no teammate's phone may hand on, as its audio
   * (docs/decisions/2026-12-01-offline-a-phone-stops-waiting-for-files-no-teammate-can-bring.md), or with no service to
   * send it. Worked out by each pass.
   */
  unavailable: ReadonlySet<string>;
  /** Keys whose reading failed this run, for a reason a connection will not mend: until one comes after all. */
  failed: ReadonlySet<string>;
}

const EMPTY: BibleTextState = { wanted: new Map(), known: new Set(), here: new Set(), unavailable: new Set(), failed: new Set() };
let current: BibleTextState = EMPTY;

/** As for reference audio (referenceCounts.ts `REFERENCE_NEWS_MS`): the first news after a quiet spell at once, the rest at most this often. */
export const BIBLE_TEXT_NEWS_MS = 500;
const listeners = new Set<() => void>();
let revision = 0;
let lastNews = -BIBLE_TEXT_NEWS_MS;
let newsTimer: ReturnType<typeof setTimeout> | null = null;
const tell = () => { lastNews = Date.now(); revision++; for (const l of listeners) l(); };
function changed(): void {
  if (newsTimer) return;
  const wait = BIBLE_TEXT_NEWS_MS - (Date.now() - lastNews);
  if (wait <= 0) tell();
  else newsTimer = setTimeout(() => { newsTimer = null; tell(); }, wait);
}

/** What the pass has learned: the parts it names replace those it had. */
export function publishBibleText(next: Partial<BibleTextState>): void {
  current = { ...current, ...next };
  changed();
}

/** Some of the text arrived: on this device, and no longer failed. */
export function bibleTextArrived(keys: Iterable<string>): void {
  const here = new Set(current.here);
  const failed = new Set(current.failed);
  let news = false;
  for (const key of keys) {
    if (!here.has(key)) { here.add(key); news = true; }
    failed.delete(key);
  }
  if (news) publishBibleText({ here, failed });
}

/** Reading this text failed, and a connection will not mend it: it cannot come now. */
export function bibleTextFailed(key: string): void {
  if (current.failed.has(key)) return;
  publishBibleText({ failed: new Set(current.failed).add(key) });
}

/** Back to knowing nothing, as when another language opens. */
export function forgetBibleText(): void {
  publishBibleText(EMPTY);
}

export function bibleTextState(): BibleTextState {
  return current;
}

/** How much of a passage's Bible text is on this device: `total` leaves out what cannot come now, which `unavailable` counts. */
export function bibleTextCounts(unitId: string): { here: number; total: number; unavailable: number } {
  let here = 0;
  let unavailable = 0;
  const keys = current.wanted.get(unitId) ?? [];
  for (const key of keys) {
    if (current.here.has(key)) here++;
    else if (current.unavailable.has(key) || current.failed.has(key)) unavailable++;
  }
  return { here, total: keys.length - unavailable, unavailable };
}

/** Have this passage's wants been worked out, so that `bibleTextCounts` is the whole answer? */
export function bibleTextKnown(unitId: string): boolean {
  return current.known.has(unitId);
}

/** Bumped as news is told, for `useSyncExternalStore`. */
export function bibleTextRevision(): number {
  return revision;
}

export function onBibleText(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
