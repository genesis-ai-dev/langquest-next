import { ORG_STREAM, type LanguageState, type OrgState } from '@langquest-next/core';
import { labelKeysOf, newcomerOrgState, type Sha256 } from '@langquest-next/core/nearby';
import type { FillRows } from './keptFill';
import { OfflineError, type CopyHere, type CopyOver, type KeptRecord, type StartingCopy } from './types';
import { askText, CopyRefused, isNo, isObject, offsetOf, partOf, rowsKey, COPY_TEXT_MAX_CHARS, type CopyAsk, type CopyAsker, type CopyNoReason, type CopyPart, type WireRow } from './nearbyCopyPaging';
import { takeLabels, type NearbyLabels } from './nearbyCopyLabels';
import { takeShared, type NearbyShared } from './nearbyCopyShared';
import { LibraryDocsSender, takeLibraryDocs, TEXTS_HELD, withKeptLinks, type LibraryDocsAsk, type LibraryDocsTaken, type NearbyDocs, type NearbyListedDocs } from './nearbyCopyDocs';

/**
 * A starting copy between two phones (docs/nearby-sync-plan.md 14.1, 4): the sender's answers to
 * `copy-ask`, and the newcomer's asks and what it keeps. Every part is a text, paged by
 * character offsets in decimal, so a dropped link resumes from what came: a stream's state, a
 * passage's rows (by `[unitId, offset]`), the member names, each library document the language
 * uses, and which of those the sender holds (`held`, with `copy-library`), and what its library's
 * items are called in a language (`labels`, with `copy-labels`, review item 13). Any teammate also asks
 * another for the documents its language uses that it lacks (`takeLibraryDocs`, 2026-11-24): the
 * documents only, across versions. The sender takes the language from the checked chain, never from an ask, and
 * answers `copy-no` `not-allowed` for anything else. A copy is only ever a stand-in, which the
 * server's first download replaces; what is checked here is what keeps a newcomer's phone
 * whole and keeps other languages and other organizations off the link.
 */

// Paging, labels, shared terms and library documents have modules of their own; the nearby entry exports their names from here.
export { COPY_PART_BODY_BYTES, COPY_TEXT_MAX_CHARS, CopyRefused, sliceEnd, type CopyAsker, type CopyNoReason } from './nearbyCopyPaging';
export { COPY_LABELS_MAX_CHARS, COPY_LABELS_MAX_COUNT, parseLabels, takeLabels, type NearbyLabel, type NearbyLabels } from './nearbyCopyLabels';
export { COPY_SHARED_MAX_CHARS, COPY_SHARED_MAX_COUNT, parseShared, takeShared, type NearbyShared, type NearbySharedRow } from './nearbyCopyShared';
export {
  admitDoc, COPY_DOC_MAX_CHARS, COPY_DOCS_MAX_CHARS, COPY_DOCS_MAX_COUNT, COPY_HELD_MAX_CHARS, COPY_SIZES_MAX_CHARS, COPY_SIZES_MAX_COUNT, DOCS_AT_ONCE, docsLackingOf, docsLackingSince, docsLeftOutOf, docsListOf,
  docSizesText, HELD_WORTH_ASKING, LibraryDocsSender, libraryFilesNamed, parseDocSizes, takeDocSizes, takeLibraryDocs,
  type ContentIncludes, type DocOffer, type LibraryDocsAsk, type LibraryDocsTaken, type NearbyDocs, type NearbyLibrary, type NearbyListedDocs, type NearbySizes
} from './nearbyCopyDocs';

/** The most a `names` answer may be, and one name: tens of thousands of people, each as long as a profile lets a name be. */
export const COPY_NAMES_MAX_CHARS = 4 * 1024 * 1024;
const COPY_NAME_MAX_CHARS = 256;
/** What `SyncClient` gives a sender, for one stream. */
export interface CopyStream {
  startingCopy(): Promise<StartingCopy | null>;
  startingCopyRows?(unitId: string): Promise<KeptRecord[] | null>;
  /** As `startingCopyRows`, with the seq of the checkpoint the rows belong to, read together (2026-11-24, review item 4). */
  startingCopyRowsAt?(unitId: string): Promise<{ serverSeq: number; rows: KeptRecord[] } | null>;
  /** A language kept on disk: the links its passages' rows hold, which its checkpoint does not. */
  keptPassageLinks?(): Promise<LanguageState['passageLinks']>;
  /**
   * Who this phone carries signed work of in this language (its batches' authors): people let in
   * offline among them, whom the organization's members do not list yet, so the copy's names may
   * name them too (2026-11-24, review item 12).
   */
  nearbyAuthors?(): Promise<ReadonlySet<string>>;
}

/** Everything a sender reads from: the language's client, the organization's, member names and documents. */
export interface NearbyCopySource {
  language: CopyStream;
  org?: CopyStream | null;
  /**
   * What `profile-directory` holds, with the names checked chains gave people let in offline under
   * it (`chain-names:`): names by profile id, filtered here to the copy's members and the people
   * whose work the language carries (`nearbyAuthors`, 2026-11-24, review item 12).
   */
  names?(): Promise<Record<string, string>>;
  docs?: NearbyDocs;
  /** The names the language's library items go by in the newcomer's language, from what this phone keeps (`copy-labels`, review item 13). */
  labels?: NearbyLabels;
  /** The Bibles other organizations share that the team reads, and their rows (`copy-shared`, review item 9). */
  shared?: NearbyShared;
}

/** How far a starting copy has gone, in characters: what has gone, of about how much (`CopyTally`). */
export interface CopyProgress { sent: number; total: number }

/**
 * Before any has gone, a row's and a document's length in characters: 100,000 rows were 50 MB
 * (review P8), and FIA's 1,525 English guides 65 MB. Each is replaced by the average of those gone.
 */
const ROW_CHARS_GUESS = 500;
const DOC_CHARS_GUESS = 40_000;

/**
 * The inviter's estimate of a starting copy's progress, for Let someone in's bar (2026-11-25).
 * The plan is what a newcomer with nothing asks for: every passage whose rows follow the language's
 * state, with how many rows it holds (`StartingCopy.kept.units`), and every document on the
 * language's list this phone holds. An item that has gone counts its own length; one under way, its
 * length once its text is built (`size`), else what has gone of it or its estimate, whichever is
 * more; one not yet asked, its estimate: its rows times the rows' average length so far, or the
 * documents' average. So the total settles as items go, and may move either way; the screen never
 * moves the bar back. Items off the plan (the state, names, an older version) count once asked.
 * Pure: no clock and no text held, only lengths.
 */
export class CopyTally {
  private readonly items = new Map<string, { sent: number; size: number | null; done: boolean }>();
  /** Items begun and not finished: a few at a time. */
  private readonly open = new Set<string>();
  private sent = 0;
  private doneChars = 0;
  private plan: { units: ReadonlyMap<string, number>; docs: ReadonlySet<string>; rows: number } | null = null;
  /** Of the plan's items, those begun: their rows, and how many documents. */
  private seen = { rows: 0, docs: 0 };
  /** Finished passages' rows and characters, and documents' count and characters, for the averages. */
  private finished = { rows: 0, rowChars: 0, docs: 0, docChars: 0 };

  /** What a newcomer with nothing will ask for. Set once; items already counted are counted against it then. */
  planned(units: ReadonlyMap<string, number>, docs: ReadonlySet<string>): void {
    if (this.plan) return;
    let rows = 0;
    for (const n of units.values()) rows += n;
    this.plan = { units, docs, rows };
    for (const [key, item] of this.items) {
      this.noteSeen(key);
      if (item.done) this.noteFinished(key, item.sent);
    }
  }

  /** An item's whole length, once its text is built. */
  size(key: string, chars: number): void {
    const item = this.item(key);
    if (!item.done) item.size = chars;
  }

  /** One part that went: its item, where it began, its length, and whether it was the last. A part asked again counts only what goes past what went. */
  part(key: string, start: number, chars: number, last: boolean): void {
    const item = this.item(key);
    if (item.done) return;
    const reached = start + chars;
    if (reached > item.sent) {
      this.sent += reached - item.sent;
      item.sent = reached;
    }
    if (!last) return;
    item.done = true;
    item.size = item.sent;
    this.open.delete(key);
    this.doneChars += item.sent;
    this.noteFinished(key, item.sent);
  }

  /** Null until the plan is known. `sent` never above `total`. */
  progress(): CopyProgress | null {
    const plan = this.plan;
    if (!plan) return null;
    const { finished } = this;
    const rowChars = finished.rows > 0 ? finished.rowChars / finished.rows : ROW_CHARS_GUESS;
    const docChars = finished.docs > 0 ? finished.docChars / finished.docs : DOC_CHARS_GUESS;
    let total = this.doneChars;
    for (const key of this.open) {
      const item = this.items.get(key)!;
      total += item.size ?? Math.max(item.sent, this.estimate(key, rowChars, docChars));
    }
    total += (plan.rows - this.seen.rows) * rowChars + (plan.docs.size - this.seen.docs) * docChars;
    return { sent: this.sent, total: Math.max(Math.round(total), this.sent) };
  }

  private item(key: string): { sent: number; size: number | null; done: boolean } {
    let item = this.items.get(key);
    if (!item) {
      item = { sent: 0, size: null, done: false };
      this.items.set(key, item);
      this.open.add(key);
      this.noteSeen(key);
    }
    return item;
  }

  private estimate(key: string, rowChars: number, docChars: number): number {
    const plan = this.plan!;
    if (key.startsWith('rows:')) return (plan.units.get(key.slice(5)) ?? 0) * rowChars;
    return key.startsWith('doc:') && plan.docs.has(key.slice(4)) ? docChars : 0;
  }

  private noteSeen(key: string): void {
    const plan = this.plan;
    if (!plan) return;
    if (key.startsWith('rows:')) this.seen.rows += plan.units.get(key.slice(5)) ?? 0;
    else if (key.startsWith('doc:') && plan.docs.has(key.slice(4))) this.seen.docs += 1;
  }

  private noteFinished(key: string, chars: number): void {
    const plan = this.plan;
    if (!plan) return;
    if (key.startsWith('rows:')) {
      const rows = plan.units.get(key.slice(5)) ?? 0;
      if (rows > 0) {
        this.finished.rows += rows;
        this.finished.rowChars += chars;
      }
    } else if (key.startsWith('doc:')) {
      this.finished.docs += 1;
      this.finished.docChars += chars;
    }
  }
}

/** A copy ask's item, as `CopyTally` names it, and where its part begins; null for an ask no part answers. */
function tallyKeyOf(ask: CopyAsk): { key: string; start: number } | null {
  if (ask.part === 'rows') {
    const key = rowsKey(ask.after);
    return key ? { key: `rows:${key[0]}`, start: key[1] } : null;
  }
  const start = offsetOf(ask.after);
  if (start === null) return null;
  if (ask.part === 'doc') return ask.hash ? { key: `doc:${ask.hash}`, start } : null;
  return { key: ask.part === 'state' ? `state:${ask.stream ?? ''}` : ask.part, start };
}

/**
 * A sender's side for one session. It works out the documents this language uses once, and
 * holds each text it has built, so every part of one text comes from the same text.
 */
export class StartingCopySender {
  private readonly texts = new Map<string, Promise<string | CopyNoReason>>();
  /** The seq of the checkpoint each passage's rows text was read from, which every part of it says (review item 4). */
  private readonly rowsSeq = new Map<string, number>();
  private orgCopy: Promise<StartingCopy | null> | null = null;
  private languageCopy: Promise<StartingCopy | null> | null = null;
  /** The list of section 5.12 from the copy's own states, so the sender and the newcomer work out the same one. */
  private readonly library: LibraryDocsSender;
  /** How far the copy has gone, for Let someone in's bar (2026-11-25). */
  private readonly tally = new CopyTally();
  private planning: Promise<void> | null = null;

  constructor(private readonly source: NearbyCopySource, private readonly languageId: string, before?: NearbyListedDocs) {
    this.library = new LibraryDocsSender(source.docs, async () => {
      const [org, language] = await Promise.all([this.org(), this.language()]);
      if (!org || !language) return null;
      return { org: org.state as OrgState, state: withKeptLinks(language.state as LanguageState, await this.source.language.keptPassageLinks?.()) };
    }, source.labels, before, source.shared);
  }

  private language(): Promise<StartingCopy | null> {
    return (this.languageCopy ??= this.source.language.startingCopy());
  }

  /** The organization as a copy carries it: `newcomerOrgState` of the confirmed fold, for this language. */
  private org(): Promise<StartingCopy | null> {
    return (this.orgCopy ??= (async () => {
      const copy = await this.source.org?.startingCopy();
      return copy ? { serverSeq: copy.serverSeq, state: newcomerOrgState(copy.state as OrgState, this.languageId) } : null;
    })());
  }

  private text(key: string, build: () => Promise<string | CopyNoReason>): Promise<string | CopyNoReason> {
    let held = this.texts.get(key);
    if (!held) {
      // At most a few passages' rows at once (review P8): a newcomer asks one passage after another, and one that asks only
      // first parts pins little. A passage's rows asked again are read again.
      if (key.startsWith('rows:')) {
        const rows = [...this.texts.keys()].filter((k) => k.startsWith('rows:'));
        for (const k of rows.slice(0, Math.max(0, rows.length - TEXTS_HELD + 1))) this.texts.delete(k);
      }
      held = build().catch((): CopyNoReason => 'not-here').then((text) => {
        if (!isNo(text)) this.tally.size(key, text.length);
        return text;
      });
      this.texts.set(key, held);
    }
    return held;
  }

  /** How far the copy has gone, in characters, once what a newcomer will ask is known; null before. */
  progress(): CopyProgress | null {
    return this.tally.progress();
  }

  /**
   * The plan the tally counts against: the passages whose rows follow the language's state, and the
   * documents on its list that this phone holds, worked out once, beside the first answers. The walk
   * is the one `held` needs anyway.
   */
  private async plan(): Promise<void> {
    const copy = await this.language();
    if (!copy) return;
    const docs = await this.library.listedHeld();
    this.tally.planned(new Map((copy.kept?.units ?? []).map((u) => [u.unitId, u.rows])), docs);
  }

  /** The answer to one ask, counted for the bar. */
  async answer(ask: CopyAsk): Promise<Omit<CopyPart, 't'> | CopyNoReason> {
    this.planning ??= this.plan().catch(() => undefined);
    const got = await this.reply(ask);
    if (typeof got !== 'string') {
      const at = tallyKeyOf(ask);
      if (at) this.tally.part(at.key, at.start, got.body.length, got.next === null);
    }
    return got;
  }

  private async reply(ask: CopyAsk): Promise<Omit<CopyPart, 't'> | CopyNoReason> {
    const done = (text: string | CopyNoReason, part: string, stream?: string): Omit<CopyPart, 't'> | CopyNoReason => {
      if (isNo(text)) return text;
      const got = partOf(text, ask.after);
      return got ? { part, ...(stream !== undefined ? { stream } : {}), ...got } : 'not-allowed';
    };
    switch (ask.part) {
      case 'state': {
        const stream = ask.stream;
        if (stream !== this.languageId && stream !== ORG_STREAM) return 'not-allowed';
        const text = await this.text(`state:${stream}`, async () => {
          const copy = stream === ORG_STREAM ? await this.org() : await this.language();
          return copy ? JSON.stringify(copy) : stream === ORG_STREAM ? 'not-here' : 'not-filled';
        });
        return done(text, 'state', stream);
      }
      case 'rows': {
        const key = rowsKey(ask.after);
        const stream = this.source.language;
        if (ask.stream !== this.languageId || !key || (!stream.startingCopyRowsAt && !stream.startingCopyRows)) return 'not-allowed';
        const [unitId, offset] = key;
        const text = await this.text(`rows:${unitId}`, async () => {
          // The rows with the seq of the checkpoint they belong to (2026-11-24, review item 4), so a newcomer that took its
          // copy from another phone, or from this one at another checkpoint, takes none of them into it.
          const at = stream.startingCopyRowsAt
            ? await stream.startingCopyRowsAt(unitId)
            : await (async () => {
              const rows = await stream.startingCopyRows!(unitId);
              const copy = rows ? await this.language() : null;
              return rows && copy ? { serverSeq: copy.serverSeq, rows } : null;
            })();
          if (!at) return 'not-filled';
          this.rowsSeq.set(unitId, at.serverSeq);
          return JSON.stringify(at.rows.map((r): WireRow => [r.kind, r.id, r.ref, r.json]));
        });
        if (isNo(text)) {
          this.texts.delete(`rows:${unitId}`);
          return text;
        }
        const got = partOf(text, String(offset));
        const seq = this.rowsSeq.get(unitId);
        if (!got || seq === undefined) return 'not-allowed';
        // Its last part gone, the passage's text goes too, as a document's does (review P8): 100,000 rows were 50 MB held for the session.
        if (got.next === null) this.texts.delete(`rows:${unitId}`);
        return { part: 'rows', stream: this.languageId, body: got.body, next: got.next === null ? null : JSON.stringify([unitId, Number(got.next)]), seq };
      }
      case 'names': {
        const text = await this.text('names', async () => {
          const org = await this.org();
          if (!org || !this.source.names) return 'not-here';
          const members = (org.state as OrgState).members;
          const [all, authors] = await Promise.all([this.source.names(), this.source.language.nearbyAuthors?.() ?? Promise.resolve(new Set<string>())]);
          // Only the people of this cut and those whose work the language carries: the directory holds every organization the
          // sender is in, and join requests, and chain names come from every organization it shares nearby in.
          const out: Record<string, string> = {};
          for (const [id, name] of Object.entries(all)) {
            if (typeof name !== 'string' || name.length > COPY_NAME_MAX_CHARS) continue;
            if (Object.prototype.hasOwnProperty.call(members, id) || authors.has(id)) out[id] = name;
          }
          const json = JSON.stringify(out);
          return json.length > COPY_NAMES_MAX_CHARS ? 'not-here' : json;
        });
        return done(text, 'names');
      }
      case 'held':
      case 'doc':
      case 'labels':
      case 'shared':
        return this.library.answer(ask);
      default:
        return 'not-allowed';
    }
  }
}

// ---- the newcomer's side ------------------------------------------------------------

/**
 * A passage's rows came from a checkpoint other than the one this phone's copy came from, or from
 * a phone that does not say which (2026-11-24, review item 4): a teammate whose checkpoint is older
 * would fill passages with its older rows, and claims start above the copy, so that gap would
 * never close. The fill stops here, and the copy is taken whole from this teammate instead.
 */
export class OtherCheckpoint extends Error {
  override name = 'OtherCheckpoint';
  constructor(readonly said: number | null, readonly copy: number) {
    super(`rows from ${said ?? 'an unsaid checkpoint'}, copy from ${copy}`);
  }
}

const isSeq = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

/** A copy off the wire, or null. Only its form is checked: what it says is a stand-in the server replaces. */
export function parseStartingCopy(text: string, kept: boolean): StartingCopy | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isObject(raw) || !isSeq(raw['serverSeq']) || !isObject(raw['state'])) return null;
  if (!kept) return raw['kept'] === undefined ? { serverSeq: raw['serverSeq'], state: raw['state'] } : null;
  const k = raw['kept'];
  if (!isObject(k) || !Array.isArray(k['lines']) || !Array.isArray(k['units'])) return null;
  const lines = k['lines'] as unknown[];
  const units = k['units'] as unknown[];
  if (!lines.every((l) => isObject(l) && typeof l['unitId'] === 'string')) return null;
  if (!units.every((u) => isObject(u) && typeof u['unitId'] === 'string' && isSeq(u['rows']))) return null;
  return {
    serverSeq: raw['serverSeq'], state: raw['state'],
    kept: { lines: lines as { unitId: string }[], units: (units as { unitId: string; rows: number }[]).map((u) => ({ unitId: u.unitId, rows: u.rows })) }
  };
}

/**
 * The fill's row source over a link (`FillRows`): one passage an ask, its rows as one text in
 * parts. Never null, so a link that drops is an `OfflineError` and never a gone cut, which would
 * drop the language. Each row is filed under the passage asked for, whatever the sender said.
 *
 * Every part says the seq of the sender's checkpoint (2026-11-24, review item 4), and the fill
 * takes rows only of the checkpoint its copy came from (`minSeq`, the fill's base): another seq
 * throws `OtherCheckpoint`. So does a part that says none (a sender from before then), unless
 * `sameSender`: the copy was taken from this sender in this session. A teammate that cannot give
 * the rows (`copy-no`, a fill of its own unfinished) refuses the copy (`CopyRefused`): the session
 * goes on, and another teammate finishes it.
 */
/**
 * A page of a newcomer's fill over the link holds up to this many passages, so they are kept in one commit, and this many
 * are asked at once, fewer than a sender holds texts (`TEXTS_HELD`), so none is read twice (review P5): a language of
 * 2,000 passages was 2,000 round trips and 2,000 commits one after another while the language was locked.
 */
const ROWS_PASSAGES_PER_PAGE = 16;
const ROWS_AT_ONCE = 3;

export function rowsOverLink(asker: CopyAsker, streamId: string, sameSender = false): FillRows {
  const passage = async (unitId: string, minSeq: number): Promise<KeptRecord[]> => {
    const parts: string[] = [];
    let offset = 0;
    for (;;) {
      const got = await asker({ part: 'rows', stream: streamId, after: JSON.stringify([unitId, offset]) });
      if (got.t === 'copy-no') throw new CopyRefused(got.reason);
      if (got.seq === undefined ? !sameSender : got.seq !== minSeq) throw new OtherCheckpoint(got.seq ?? null, minSeq);
      parts.push(got.body);
      offset += got.body.length;
      if (got.next === null) break;
      if (got.next !== JSON.stringify([unitId, offset]) || offset > COPY_TEXT_MAX_CHARS) throw new OfflineError('rows out of order');
    }
    let raw: unknown;
    try { raw = JSON.parse(parts.join('')); } catch { raw = []; }
    const rows: KeptRecord[] = [];
    for (const r of Array.isArray(raw) ? raw : []) {
      if (!Array.isArray(r) || r.length !== 4 || !r.every((x) => typeof x === 'string')) continue;
      try { JSON.parse(r[3] as string); } catch { continue; }
      rows.push({ kind: r[0] as string, id: r[1] as string, unitId, ref: r[2] as string, json: r[3] as string });
    }
    return rows;
  };
  // A failure after some of a page came: that page is kept, and the next call meets the failure (`passage` below).
  let pending: { err: unknown } | null = null;
  return async (_orgId, _streamId, _version, minSeq, unitIds, after) => {
    if (pending) {
      const { err } = pending;
      pending = null;
      throw err;
    }
    const units = [...unitIds].sort();
    const found = after ? units.indexOf(after.unitId) : 0;
    const start = found < 0 ? 0 : found;
    const page = units.slice(start, start + ROWS_PASSAGES_PER_PAGE);
    if (page.length === 0) return { serverSeq: minSeq, rows: [], next: null };
    // A few passages' asks out at once, kept in the page's order. Every ask is answered or has failed before the page
    // returns, so nothing of this page is still coming when the next step reads the link.
    const out: (KeptRecord[] | null)[] = page.map(() => null);
    let failure: { err: unknown } | null = null;
    let i = 0;
    const worker = async () => {
      for (let k = i++; k < page.length && failure === null; k = i++) {
        try { out[k] = await passage(page[k]!, minSeq); } catch (err) { failure ??= { err }; }
      }
    };
    await Promise.all(Array.from({ length: Math.min(ROWS_AT_ONCE, page.length) }, worker));
    // What came in order before a failure is a page of its own, kept as it was when passages came one at a time; the
    // failure ends the fill at the next call, as it did then.
    const whole = out.findIndex((rows) => rows === null);
    const upTo = whole < 0 ? page.length : whole;
    if (failure && upTo === 0) throw (failure as { err: unknown }).err;
    if (failure) pending = failure;
    const following = upTo < page.length ? page[upTo] : units[start + page.length];
    return { serverSeq: minSeq, rows: out.slice(0, upTo).flatMap((rows) => rows ?? []), next: following === undefined ? null : { unitId: following, kind: '', id: '' } };
  };
}

/** What became of a copy given to a stream; nothing said is `taken`. */
export type CopyAdopted = 'taken' | 'kept' | void;

/** What `SyncClient` gives a newcomer's phone to take a copy with. */
export interface CopyKeeper {
  adoptStartingCopy(copy: StartingCopy, over?: (here: CopyHere) => CopyOver | 'kept'): Promise<'taken' | 'kept'>;
}

/**
 * Take a starting copy for someone being let in offline on a phone that held this team's data before (2026-12-23): an
 * account deleted or signed out leaves the team's streams on the phone. A stream downloaded here to the server's newest,
 * and at least as new as the copy, is `kept` as it is: it is the server's own word. An older one, or one whose download
 * was cut short, gives way to the copy in one commit, as the server's snapshot would take its place: the confirmed log
 * inside the copy goes, and all of it when a gap would follow the copy. Unsent work stays, and none of it is a
 * teammate's to replace: a join refuses a phone that holds any. Only the join calls this. A member's phone gives
 * `SyncClient.adoptStartingCopy` no rule, so nothing a teammate sends ever takes the place of what the server gave a member.
 */
export function adoptAsNewcomer(client: CopyKeeper, copy: StartingCopy): Promise<'taken' | 'kept'> {
  return client.adoptStartingCopy(copy, ({ cursor, checkpoint, whole }) => {
    if (cursor > 0 && cursor >= copy.serverSeq && whole) return 'kept';
    // What the log holds past the copy goes on from it only when this phone's own checkpoint, below which it holds no
    // events, is not past the copy. With the cursor at 0 nothing says where the log begins.
    const goesOn = cursor > 0 && checkpoint <= copy.serverSeq;
    return { upto: goesOn ? copy.serverSeq : Number.MAX_SAFE_INTEGER, claimed: goesOn ? cursor : null };
  });
}

/** What a newcomer's phone takes a copy into. */
export interface StartingCopyTarget {
  languageId: string;
  language: {
    holdsCopy(): Promise<boolean>;
    /**
     * `kept` (2026-12-23, `adoptAsNewcomer`): this phone already holds the stream from the server, whole and at
     * least as new as the copy, so nothing was taken and the stream is as good as copied.
     */
    adoptStartingCopy(copy: StartingCopy): Promise<CopyAdopted>;
    fillFromCopy?(rows: FillRows): Promise<{ filled: number; filling: boolean }>;
    /**
     * Drop the copy held, so this teammate's whole copy takes its place: its checkpoint is not the
     * one the copy came from (`OtherCheckpoint`, 2026-11-24, review item 4). Without it, the
     * teammate's rows are refused and another teammate finishes the copy.
     */
    dropCopy?(): Promise<void>;
    keptOnDisk: boolean;
    state(): LanguageState;
    /** As `CopyStream.keptPassageLinks`, for a language kept on disk. */
    keptPassageLinks?(): Promise<LanguageState['passageLinks']>;
  };
  /**
   * Whether a copy is still wanted, asked after each Hello (2026-11-24, review items 6 and 26): a
   * room on Share nearby or while LangQuest is open passes a target whenever its person's copy may
   * be missing, short or lost, and asks nobody once it is whole. Left out, always.
   */
  wanted?(): Promise<boolean>;
  org: { holdsCopy(): Promise<boolean>; adoptStartingCopy(copy: StartingCopy): Promise<CopyAdopted>; state(): OrgState } | null;
  /** Seeds `profile-directory` with the names the copy's members go by. */
  names?(names: Record<string, string>): Promise<void>;
  docs?: NearbyDocs;
  /** Where the names the language's library items go by in the app's language are kept (review item 13). */
  labels?: NearbyLabels;
  /** Where the rows of the Bibles other organizations share are kept (review item 9). */
  shared?: NearbyShared;
  sha256: Sha256;
  /** The documents one copy keeps at most: `COPY_DOCS_MAX_COUNT` and `COPY_DOCS_MAX_CHARS` unless given. */
  docLimits?: { count: number; chars: number };
}

export interface StartingCopyTaken {
  /** Both streams hold a copy and every passage is filled in. */
  whole: boolean;
  filled: number;
  docs: LibraryDocsTaken;
}

/**
 * A fill that a teammate at another checkpoint stopped (`OtherCheckpoint`), taken again from that
 * teammate (2026-11-24, review item 4). Its state is asked for and read before anything is
 * dropped: the ask may take many parts on Bluetooth, and a link that goes during it leaves the
 * part-filled copy, and every passage it filled, as they were. Only then are the drop and the
 * adoption done, both on this phone. A teammate whose checkpoint moved between its rows and its
 * state, or during the fill that follows, refuses the copy (`CopyRefused` `moved`), so the session
 * goes on and another teammate finishes it. A teammate from before seqs on rows (`said` null) whose
 * state is at the copy's own checkpoint holds the same copy: the fill goes on from it, nothing
 * dropped, as from the teammate the copy was taken from in the same session.
 */
async function fillAgain(stopped: OtherCheckpoint, how: {
  ask(): Promise<StartingCopy>;
  drop(): Promise<void>;
  adopt(copy: StartingCopy): Promise<CopyAdopted>;
  /** The fill over the link, taking rows that say no seq when `unsaid`. */
  fill(unsaid: boolean): Promise<{ filled: number; filling: boolean }>;
}): Promise<{ filled: number; filling: boolean }> {
  const copy = await how.ask();
  if (stopped.said !== null && copy.serverSeq !== stopped.said) throw new CopyRefused('moved');
  if (stopped.said !== null || copy.serverSeq !== stopped.copy) {
    await how.drop();
    await how.adopt(copy);
  }
  try {
    return await how.fill(true);
  } catch (err) {
    if (err instanceof OtherCheckpoint) throw new CopyRefused('moved');
    throw err;
  }
}

/**
 * The newcomer's side: what is not here yet, asked for in order, each kept as it comes, so a
 * dropped link or another teammate goes on from where it stopped. The organization first, since
 * the language's documents are chosen from its library. Documents last (`takeLibraryDocs`).
 *
 * A fill resumes only from a teammate whose checkpoint is the one the copy came from (2026-11-24,
 * review item 4): from any other, this teammate's whole copy is asked for and then takes the
 * language copy's place (`OtherCheckpoint`, `fillAgain`), or, with no way to drop it, the copy is
 * refused here. Every way it fails short of a dropped link is a `CopyRefused`, which the session
 * goes on from.
 *
 * Whether the copy is whole is known once the passages are filled, before names and documents,
 * which are the longest part (2026-11-24, review item 3): `onWhole` hears it then, with what was
 * taken so far, so the person can be set though the link goes during them. A drop in names or
 * documents after a whole copy is no failed copy: it answers with `docs.cut`.
 */
export async function takeStartingCopy(
  asker: CopyAsker, target: StartingCopyTarget, how: LibraryDocsAsk = { held: false }, onWhole?: (taken: StartingCopyTaken) => Promise<void>
): Promise<StartingCopyTaken> {
  const { language, org, languageId } = target;
  // Held from the server already, at least as new as this teammate's (2026-12-23): as good as copied.
  let orgKept = false;
  let languageKept = false;
  if (org && !(await org.holdsCopy())) {
    const copy = parseStartingCopy(await askText(asker, { part: 'state', stream: ORG_STREAM }), false);
    if (!copy) throw new CopyRefused('malformed');
    orgKept = (await org.adoptStartingCopy(copy)) === 'kept';
  }
  const askLanguage = async (): Promise<StartingCopy> => {
    const copy = parseStartingCopy(await askText(asker, { part: 'state', stream: languageId }), language.keptOnDisk);
    if (!copy) throw new CopyRefused('malformed');
    return copy;
  };
  // Taken from this teammate in this session: its rows belong to the same copy even when it does not say so.
  let sameSender = false;
  if (!(await language.holdsCopy())) {
    languageKept = (await language.adoptStartingCopy(await askLanguage())) === 'kept';
    sameSender = true;
  }
  let filling = false;
  let filled = 0;
  if (language.fillFromCopy && !languageKept) {
    const fill = language.fillFromCopy.bind(language);
    let f: { filled: number; filling: boolean };
    try {
      f = await fill(rowsOverLink(asker, languageId, sameSender));
    } catch (err) {
      if (!(err instanceof OtherCheckpoint)) throw err;
      // Its checkpoint moved during this very session, or there is no way to drop the copy: another teammate finishes it.
      if (sameSender || !language.dropCopy) throw new CopyRefused(sameSender ? 'moved' : 'not-filled');
      f = await fillAgain(err, {
        ask: askLanguage, drop: language.dropCopy.bind(language), adopt: language.adoptStartingCopy.bind(language), fill: (more) => fill(rowsOverLink(asker, languageId, more))
      });
    }
    filled = f.filled;
    filling = f.filling;
  }
  const whole = (!org || orgKept || await org.holdsCopy()) && (languageKept || await language.holdsCopy()) && !filling;
  const none: LibraryDocsTaken = { kept: 0, refused: 0, missing: 0, capped: false };
  if (whole) await onWhole?.({ whole, filled, docs: none });
  let cut = false;
  if (target.names) {
    try {
      const raw = JSON.parse(await askText(asker, { part: 'names' }, COPY_NAMES_MAX_CHARS)) as unknown;
      if (isObject(raw)) {
        const names: Record<string, string> = {};
        for (const [id, name] of Object.entries(raw)) if (typeof name === 'string' && name.length <= COPY_NAME_MAX_CHARS && id.length <= COPY_NAME_MAX_CHARS) names[id] = name;
        await target.names(names);
      }
    } catch (err) {
      if (!(err instanceof OfflineError)) {
        // No names: teammates show as "someone" until first contact.
      } else if (whole) cut = true;
      else throw err;
    }
  }
  // The names library items go by in the newcomer's language: whatever the organization follows, as the sender filters them to this language's.
  let labelsKept = 0;
  if (!cut && how.labels && target.labels && org) {
    try {
      labelsKept = await takeLabels(asker, target.labels, labelKeysOf(org.state()));
    } catch (err) {
      if (!(err instanceof OfflineError) || !whole) throw err;
      cut = true;
    }
  }
  // The rows of the Bibles other organizations share that the team reads, before the documents, so their list names them (review item 9).
  let sharedKept = 0;
  if (!cut && how.shared && target.shared) {
    try {
      sharedKept = await takeShared(asker, target.shared);
    } catch (err) {
      if (!(err instanceof OfflineError) || !whole) throw err;
      cut = true;
    }
  }
  const taken = !cut && target.docs && org
    ? await takeLibraryDocs(asker, {
      org: () => org.state(), language: () => language.state(), docs: target.docs,
      ...(language.keptPassageLinks ? { keptPassageLinks: () => language.keptPassageLinks!() } : {}),
      ...(target.shared ? { shared: target.shared } : {})
    }, { sha256: target.sha256, ...(target.docLimits ? { limits: target.docLimits } : {}) }, { ...how, cutOnDrop: whole })
    : none;
  const docs = { ...taken, ...(labelsKept > 0 ? { labels: labelsKept } : {}), ...(sharedKept > 0 ? { shared: sharedKept } : {}) };
  // What came before the drop is kept; the rest is asked of the next teammate, or at first contact.
  return { whole, filled, docs: cut ? { ...docs, cut: true } : docs };
}
