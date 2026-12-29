import type { LibraryFile } from '@langquest-next/core';
import { base64urlEncode, bytesToHex, libraryLinkFormat, NEARBY_HOLDINGS_MAX_FILES, utf8Encode, type Holdings, type WantedFile } from '@langquest-next/core/nearby';
import { libraryFilesNamed } from './nearbyCopy';
import { nearbyCodeOf } from './nearbyDiagCodes';
import { nearbyLibraryKeyOf, nearbyLibraryListOf } from './nearbyKeep';
import type { NearbyCrypto } from './nearbyLink';
import type { NearbySessionTunables } from './nearbySessionOptions';
import { FILES_AFTER_DOCS_ABILITY, JOIN_WORK_SET_ABILITY, LIB_HELD_SIZES_ABILITY, LIBRARY_FILES_ABILITY, LIBRARY_LIST_ABILITY, LINKS_REFUSED_ABILITY, SHORT_FILES_ABILITY, UNITS_HELD_ABILITY, type NearbyFileMoves } from './nearbySessionTypes';
import { HeardBye, isDrop, SayBye, type NearbyStepWire } from './nearbyStep';
import {
  NEARBY_HOLDINGS_MESSAGE_FILES, NEARBY_LIBRARY_LIST_MAX, NEARBY_LIBRARY_LIST_MESSAGE, NEARBY_LINKS_REFUSED_MAX, NEARBY_SHORT_FILES_MAX, NEARBY_UNITS_HELD_MAX, NEARBY_UNITS_HELD_MESSAGE, type Message
} from './nearbyWire';

/** No file asked for by the person (`NearbyFileMoves.asked`). */
const NONE_ASKED: ReadonlySet<string> = new Set();

/** How often a phone whose documents just came looks whether its app has worked out what its kept passages need of them. */
const SETTLED_LOOK_MS = 500;
/** The other asked for no file this long, and none is on its way to it: it is not taking any (`askForMore`). */
const THEY_ASK_MS = 3_000;

/** Each address's SHA-256, the key `lib-held` names it by, kept once worked out (review P7); at most this many. */
const LINK_KEYS = new WeakMap<object, Map<string, string>>();
const LINK_KEYS_KEPT = 50_000;

/** The key `lib-held` names a study file by: its address's SHA-256, worked out once a run (review P7). The room's want uses it too (2026-12-01). */
export async function libraryLinkKey(sha256: NearbyCrypto['sha256'], url: string): Promise<string> {
  let keys = LINK_KEYS.get(sha256);
  if (!keys) LINK_KEYS.set(sha256, (keys = new Map()));
  let key = keys.get(url);
  if (key === undefined) {
    key = bytesToHex(await sha256(utf8Encode(url)));
    if (keys.size >= LINK_KEYS_KEPT) keys.clear();
    keys.set(url, key);
  }
  return key;
}

/** A size a `lib-held` may say: a whole number of bytes, 0 where it is not known. */
const validSize = (n: number | undefined): number => (typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0);

/**
 * What each phone holds of the library, said on any link (`lib-list`), then a session's step 7
 * (docs/nearby-sync-plan.md 5.6): the library files each phone holds, then recordings, library files
 * and backups asked for and served at once, within the session's limit of file bytes; and after `done`, the passages each
 * holds whole (`units-held`).
 */
export class NearbyFilesStep {
  /** In step 7 with `library-files`: the library files this phone's language names, and those of them the other holds. */
  private libraryFiles: Map<string, LibraryFile> | null = null;
  /** The addresses its documents name, by the SHA-256 of each (`lib-held` and `file-ask` carry that). */
  private libraryLinks: Map<string, string> | null = null;
  private readonly theirLibrary = new Set<string>();
  /** All the library files the other holds, by the start of each key, as this session said it or found it unchanged (`lib-list`); null where it did not. */
  private theirList: ReadonlySet<string> | null = null;
  /** What this phone held as it said its list (`NearbyFileMoves.fingerprint`). */
  private filesAsListed: string | undefined;
  /**
   * All the other's `lib-held` named, with each one's size where it said (0 where not), and the addresses it said were
   * refused: this phone's documents name more of them once the rest of the documents came (`files-after-docs`).
   */
  private readonly heardLibrary = new Map<string, number>();
  /** The recordings the other said in this session it holds, over the pipe, with each one's size (`short-held`). */
  private readonly shortHeld = new Map<string, number>();
  private heardRefused: readonly [string, number][] = [];
  /** What `run` listed to ask for: never listed a second time in the session, however it went. */
  private readonly listed = new Set<string>();
  /** What `afterDocs` found the documents name that this phone takes and the other holds, for `runAfterDocs`. */
  private named: WantedFile[] = [];
  private readonly fileNos = new Map<string, (reason: string) => void>();
  /**
   * Asks whose file failed on this phone's end before the teammate answered (too big for the room left, a write that
   * failed): its link tells the teammate's, which may still answer `file-no`, after this phone's `files-done` (2026-12-02).
   */
  readonly gaveUp = new Set<string>();
  /** Files moving now, each with its size, null where this phone was not told it. */
  private readonly moving = new Map<string, number | null>();

  /**
   * How long nothing may be heard before the session has stalled, while files move; null while none does. A link says
   * nothing of a file until it ends, so each is given its time at `fileSlowest` (`pipeSlowest` over Bluetooth), at most
   * `fileStallMs`. An Android in the middle of sending to a phone that went out of range hears nothing of it from the
   * system: with ten minutes for every file it stayed in that session, answering `busy` to the rest of the team
   * (emulators, 2026-12-23).
   */
  stallAfter(): number | null {
    if (this.moving.size === 0) return null;
    const { stallMs, fileStallMs, fileSlowest, pipeSlowest } = this.session.tune;
    const slowest = this.wire.link().canMoveFiles ? fileSlowest : pipeSlowest;
    let bytes = 0;
    for (const size of this.moving.values()) {
      if (size === null) return fileStallMs;
      bytes += size;
    }
    return Math.min(fileStallMs, stallMs + (bytes / slowest) * 1000);
  }

  /** File bytes this session has moved, both ways, against `fileBytes`. */
  private fileBytesMoved = 0;
  /** The files the person asked to save from this teammate now (`NearbyFileMoves.asked`): first, and outside `fileBytes`. */
  private askedFiles: ReadonlySet<string> = NONE_ASKED;
  /** When the files began, and whether each side has said someone waits for it (`waits`). */
  private filesFrom: number | null = null;
  private saidWaits = false;
  theyWait = false;
  /** The other has said `files-done`; when it last asked for a file here; and one is being served now. */
  private theirsDone = false;
  private askedAt = -Infinity;
  private serving = false;

  /** `holdings`, the session's as they stand; `linkUp`, false once the session is over, stopped or stalled. */
  constructor(
    private readonly wire: NearbyStepWire,
    private readonly session: { holdings(): Holdings; linkUp(): boolean; tune: NearbySessionTunables }
  ) {}

  /** Both phones said `library-files`, and this one can: they say which library files they hold first. */
  private referenceFiles(): boolean {
    const opt = this.wire.opt();
    return !!opt.files?.reference && !!opt.library && this.wire.myCan().includes(LIBRARY_FILES_ABILITY) && !!this.wire.theirHello()?.can.includes(LIBRARY_FILES_ABILITY);
  }

  /** Both phones say what they hold of the library on any link (`lib-list`). */
  saysLists(): boolean {
    return this.wire.myCan().includes(LIBRARY_LIST_ABILITY) && !!this.wire.theirHello()?.can.includes(LIBRARY_LIST_ABILITY);
  }

  /**
   * After the events and before `wants`, with `lib-list` (2026-12-29): each phone says a fingerprint of all the library files
   * it holds and of the list it keeps of the other's, and then, only where the two differ, its list. So a phone knows what a
   * teammate's holds though the two never needed the link that moves files, and what it wants of it is only what that phone
   * can bring (`mayBring`). All of it is kept, not only what this phone's documents name now: documents that come later name
   * more, and a list that stands is not said again. `theirPrint` reads the other's fingerprint, answering its last asks.
   */
  async listStep(theirPrint: () => Promise<Extract<Message, { t: 'lib-print' }>>): Promise<void> {
    const opt = this.wire.opt();
    const key = this.wire.report.peer!.installKey;
    const { mine, print, kept } = await this.wire.local(async () => {
      this.filesAsListed = opt.files!.fingerprint?.();
      const { links, hashesHere, keysHere } = await this.libraryHere();
      const sizes = await this.sizesHere(links, hashesHere, keysHere);
      const held = [...hashesHere, ...keysHere];
      const list = nearbyLibraryListOf(held, (i) => sizes.get(held[i]!));
      const text = list.files.map((f, i) => `${f}:${list.sizes[i]!}`).join('\n');
      return {
        mine: list, print: list.files.length > NEARBY_LIBRARY_LIST_MAX ? '' : nearbyLibraryKeyOf(bytesToHex(await this.wire.crypto.sha256(utf8Encode(text)))),
        kept: (await opt.keep.libraryHeld!()).find((l) => l.key === key)
      };
    });
    const [, theirs] = await Promise.all([this.wire.send({ t: 'lib-print', mine: print, yours: kept?.print ?? '' }), theirPrint()]);
    const sending = async () => {
      if (print === '' || theirs.yours === print) return;
      for (let i = 0; i === 0 || i < mine.files.length; i += NEARBY_LIBRARY_LIST_MESSAGE) {
        const to = i + NEARBY_LIBRARY_LIST_MESSAGE;
        await this.wire.send({ t: 'lib-list', files: mine.files.slice(i, to), sizes: mine.sizes.slice(i, to), more: to < mine.files.length });
      }
    };
    const reading = async (): Promise<{ files: readonly string[]; sizes?: readonly number[] } | null> => {
      if (theirs.mine === '') return null;
      if (kept?.print === theirs.mine) return kept;
      const files: string[] = [];
      const sizes: number[] = [];
      for (;;) {
        const m = await this.wire.expect('lib-list');
        files.push(...m.files);
        sizes.push(...m.sizes);
        if (files.length > NEARBY_LIBRARY_LIST_MAX) throw new SayBye('protocol', 'too many library files');
        if (!m.more) return { files, sizes };
      }
    };
    const [, heard] = await Promise.all([sending(), reading()]);
    const said = { held: mine.files.length, theirs: 0, got: 0, served: 0, short: 0 };
    this.wire.report.libraryFiles = said;
    if (!heard) return;
    const list = new Set(heard.files);
    this.theirList = list;
    said.theirs = [...this.libraryFiles!.keys(), ...this.libraryLinks!.keys()].filter((k) => list.has(nearbyLibraryKeyOf(k))).length;
    // An unchanged list is noted again too: a save counts on one said since it began.
    await this.wire.local(() => opt.keep.noteLibraryHeld!({ key, files: [...heard.files], ...(heard.sizes ? { sizes: [...heard.sizes] } : {}), print: theirs.mine, at: opt.time.now() }));
  }

  /**
   * Of these library files and addresses, those the other's phone may bring: the ones on the list it said in this session
   * (`lib-list`), or all of them where it said none.
   */
  async mayBring(files: readonly LibraryFile[], urls: readonly string[]): Promise<{ files: readonly LibraryFile[]; urls: readonly string[] }> {
    const list = this.theirList;
    if (!list) return { files, urls };
    const keys = await Promise.all(urls.map((url) => libraryLinkKey(this.wire.crypto.sha256, url)));
    return { files: files.filter((f) => list.has(nearbyLibraryKeyOf(f.hash))), urls: urls.filter((_, i) => list.has(nearbyLibraryKeyOf(keys[i]!))) };
  }

  /**
   * The fingerprint the pair's record keeps of the files here (`NearbyPeerRecord.files`). Of a session that moved none, the
   * one from when this phone said its list: a download that ended between then and now is not on the list the other keeps,
   * so it has to look like a change, or the two would never meet to say it.
   */
  filesToRecord(moved: boolean): string | undefined {
    return !moved && this.filesAsListed !== undefined ? this.filesAsListed : this.wire.opt().files?.fingerprint?.();
  }

  /** The library files here that this phone's documents name: by hash, and, by the key of each address, the study files. */
  private async libraryHere(): Promise<{ named: Map<string, LibraryFile>; links: Map<string, string>; hashesHere: string[]; keysHere: string[] }> {
    const reference = this.wire.opt().files!.reference!;
    const { named, links } = await this.nameLibrary();
    const linksHere = reference.links ? new Set(await reference.links.held([...links.values()])) : new Set<string>();
    return {
      named: named.files, links, hashesHere: await reference.held([...named.files.keys()]),
      keysHere: [...links].filter(([, url]) => linksHere.has(url)).map(([key]) => key)
    };
  }

  /** Each of these files' size on this phone, where known, by its key. */
  private async sizesHere(links: ReadonlyMap<string, string>, hashes: readonly string[], keys: readonly string[]): Promise<Map<string, number>> {
    const reference = this.wire.opt().files!.reference!;
    const sizes = new Map<string, number>((await reference.sizes?.(hashes)) ?? []);
    const byUrl = (await reference.links?.sizes?.(keys.map((k) => links.get(k)!))) ?? new Map<string, number>();
    for (const key of keys) {
      const n = byUrl.get(links.get(key)!);
      if (n !== undefined) sizes.set(key, n);
    }
    return sizes;
  }

  /**
   * Step 7's start with `library-files` (2026-11-24): each phone says which library files it holds
   * that its language's documents name, in parts, so neither asks the other in vain. Of theirs it
   * keeps only those its own documents name: the rest are of no use to it. It keeps that list under
   * the teammate's install key too (`nearbyLibHeld`, 2026-12-01): a passage kept here later that
   * lacks one of them makes that teammate worth a session, as no summary says.
   */
  private async libHeldStep(): Promise<void> {
    const opt = this.wire.opt();
    // Each file's size beside it, where both phones name `lib-held-sizes` (2026-12-16).
    const sizesOn = this.wire.myCan().includes(LIB_HELD_SIZES_ABILITY) && !!this.wire.theirHello()?.can.includes(LIB_HELD_SIZES_ABILITY);
    const { mine, mySizes } = await this.wire.local(async () => {
      const { named, links, hashesHere, keysHere } = await this.libraryHere();
      const held = [...hashesHere, ...keysHere];
      // An inviter offers only the work it gave the newcomer, and key words (`JOIN_WORK_SET_ABILITY`, 2026-12-09).
      const join = opt.join?.as === 'inviter' ? opt.join : null;
      const work = join?.keptLibrary ?? new Set<string>();
      const offered = (join ? held.filter((k) => work.has(k) || named.get(k)?.kind === 'words') : held).sort();
      const said = new Set(offered);
      return {
        mine: offered,
        mySizes: sizesOn && offered.length > 0 ? await this.sizesHere(links, hashesHere.filter((k) => said.has(k)), keysHere.filter((k) => said.has(k))) : new Map<string, number>()
      };
    });
    // The addresses its documents name that their source refused, newest first, for a teammate that can take them (2026-12-01).
    const refusals = this.wire.myCan().includes(LINKS_REFUSED_ABILITY) && !!this.wire.theirHello()?.can.includes(LINKS_REFUSED_ABILITY);
    const myRefused = refusals && opt.files!.reference!.links?.refused && this.libraryLinks?.size
      ? await this.wire.local(async () => {
        const keyOf = new Map([...this.libraryLinks!].map(([key, url]) => [url, key]));
        const said = await opt.files!.reference!.links!.refused!([...keyOf.keys()]);
        return said.flatMap(({ url, at }): [string, number][] => { const key = keyOf.get(url); return key ? [[key, Math.max(0, Math.floor(at))]] : []; })
          .sort((a, b) => b[1] - a[1]).slice(0, NEARBY_LINKS_REFUSED_MAX);
      })
      : [];
    const said = { held: mine.length, theirs: 0, got: 0, served: 0, short: 0 };
    this.wire.report.libraryFiles = said;
    const sending = async () => {
      for (let i = 0; i === 0 || i < mine.length; i += NEARBY_HOLDINGS_MESSAGE_FILES) {
        const files = mine.slice(i, i + NEARBY_HOLDINGS_MESSAGE_FILES);
        await this.wire.send({
          t: 'lib-held', files, more: i + NEARBY_HOLDINGS_MESSAGE_FILES < mine.length,
          ...(i === 0 && myRefused.length > 0 ? { refused: myRefused } : {}),
          ...(mySizes.size > 0 ? { sizes: files.map((k) => validSize(mySizes.get(k))) } : {})
        });
      }
    };
    const reading = async () => {
      let heard = 0;
      for (;;) {
        const m = await this.wire.expect('lib-held');
        heard += m.files.length;
        if (heard > NEARBY_HOLDINGS_MAX_FILES) throw new SayBye('protocol', 'too many library files');
        m.files.forEach((h, i) => { this.heardLibrary.set(h, sizesOn ? (m.sizes?.[i] ?? 0) : 0); });
        // Only from a teammate that said it would send them.
        if (refusals && m.refused) this.heardRefused = [...this.heardRefused, ...m.refused].slice(0, NEARBY_LINKS_REFUSED_MAX);
        if (!m.more) return;
      }
    };
    await Promise.all([sending(), reading()]);
    await this.takeHeard();
  }

  /** The library files and addresses this phone's documents name now, for what the other says it holds and asks for. */
  private async nameLibrary(): Promise<{ named: { files: Map<string, LibraryFile> }; links: Map<string, string> }> {
    const opt = this.wire.opt();
    const named = await libraryFilesNamed(opt.library!);
    const links = new Map<string, string>();
    if (opt.files!.reference!.links) {
      for (const url of named.links) links.set(await libraryLinkKey(this.wire.crypto.sha256, url), url);
    }
    this.libraryFiles = named.files;
    this.libraryLinks = links;
    return { named, links };
  }

  /** Of all the other said it holds (`lib-held`), what this phone's documents name now: taken, and kept under its install key. */
  private async takeHeard(): Promise<void> {
    const opt = this.wire.opt();
    /** What the other said each file it holds that this phone's documents name is, where it said. */
    const theirSizes = new Map<string, number>();
    for (const [h, n] of this.heardLibrary) {
      if (!this.libraryFiles?.has(h) && !this.libraryLinks?.has(h)) continue;
      this.theirLibrary.add(h);
      if (n > 0) theirSizes.set(h, n);
    }
    // Only addresses this phone's own documents name.
    const theirRefused = this.heardRefused.flatMap(([key, at]) => { const url = this.libraryLinks?.get(key); return url ? [{ url, at }] : []; });
    const noteRefused = opt.files!.reference!.links?.noteRefused;
    if (theirRefused.length > 0 && noteRefused) await this.wire.local(() => noteRefused(theirRefused));
    if (this.wire.report.libraryFiles) this.wire.report.libraryFiles.theirs = this.theirLibrary.size;
    const key = this.wire.report.peer?.installKey;
    const note = opt.keep.noteLibraryHeld;
    // A join's list names only the work the inviter gave this newcomer, and key words (`JOIN_WORK_SET_ABILITY`), which it
    // all takes: kept as everything that phone holds, a download's list from it read the rest as missing (Carl,
    // 2026-12-16). With none kept, that list says nothing of what the phone holds until an ordinary session says it.
    const workSet = opt.join?.as === 'newcomer' && !!this.wire.theirHello()?.can.includes(JOIN_WORK_SET_ABILITY);
    // One said on any link is kept already, all of it and with its fingerprint (`listStep`).
    if (key && note && !workSet && !this.theirList) {
      const files = [...this.theirLibrary];
      const sizes = theirSizes.size > 0 ? { sizes: files.map((f) => theirSizes.get(f) ?? 0) } : {};
      await this.wire.local(() => note({ key, files, ...sizes, at: opt.time.now() }));
    }
  }

  /**
   * Both sides ask and serve at once. A side asks for up to three files ahead (`nearbyFiles`'s worker)
   * and is sent them one after another, so a limit of file bytes may be passed by those on the way.
   * `files-done` says only that a side wants no more, so each keeps reading and serving until both
   * have said it.
   */
  async run(): Promise<void> {
    this.filesFrom = this.wire.opt().time.now();
    if (this.referenceFiles()) await this.libHeldStep();
    await this.askAndServe(() => this.askFiles());
  }

  /** Both phones move a few short recordings over the Bluetooth pipe itself (`short-files`, 2026-12-29). */
  shortFiles(): boolean {
    return !this.wire.link().canMoveFiles && this.wire.myCan().includes(SHORT_FILES_ABILITY) && !!this.wire.theirHello()?.can.includes(SHORT_FILES_ABILITY);
  }

  /**
   * On the pipe, after `wants` (docs/decisions/2026-12-29-a-few-short-recordings-go-over-bluetooth.md): each phone names
   * the recordings it would take now, the other says how large each is that it holds, and when all of them together are
   * within `shortFilesBytes` they move here, both ways at once. Answers whether nothing is left that Wi-Fi is needed for:
   * false when either wants more than these, and then nothing has moved. Both phones work it out from the same messages.
   * `more`: this phone wants what only Wi-Fi carries (`wantsMore`).
   */
  async runShort(more: boolean): Promise<boolean> {
    const opt = this.wire.opt();
    this.filesFrom = opt.time.now();
    const wanted = more ? [] : await this.wire.local(() => opt.files!.wanted(this.session.holdings()));
    const mine = { files: wanted.length > NEARBY_SHORT_FILES_MAX ? [] : wanted, more: more || wanted.length > NEARBY_SHORT_FILES_MAX };
    const [, theirs] = await Promise.all([
      this.wire.send({ t: 'short-ask', files: mine.files.map((f): [string, string] => [f.hash, f.format]), more: mine.more }), this.wire.expect('short-ask')
    ]);
    if (mine.more || theirs.more) return false;
    const sizes = await this.wire.local(() => Promise.all(theirs.files.map(([hash, format]) => this.shortSize(hash, format))));
    const [, held] = await Promise.all([this.wire.send({ t: 'short-held', sizes }), this.wire.expect('short-held')]);
    if (held.sizes.length !== mine.files.length) throw new SayBye('protocol', 'not a size a file');
    const total = [...sizes, ...held.sizes].reduce((n, size) => n + size, 0);
    if (total > this.session.tune.shortFilesBytes) return false;
    const coming = mine.files.filter((f, i) => { if (held.sizes[i]! > 0) this.shortHeld.set(f.hash, held.sizes[i]!); return held.sizes[i]! > 0; });
    if (total === 0) return true;
    this.askedFiles = (await opt.files!.asked?.()) ?? NONE_ASKED;
    await this.askAndServe(async () => {
      await this.askFor([...coming.filter((f) => this.askedFiles.has(f.hash)), ...coming.filter((f) => !this.askedFiles.has(f.hash))]);
      await this.wire.send({ t: 'files-done' });
    });
    return true;
  }

  /** What a recording the other phone would take takes here: 0 when it is not here to give, and past the limit when its size is not known. */
  private async shortSize(hash: string, format: string): Promise<number> {
    const answer = await this.wire.opt().files!.serveFile({ hash, format }).catch(() => ({ no: 'not-here' as const }));
    if ('no' in answer) return 0;
    return validSize(answer.size) || this.session.tune.shortFilesBytes + 1;
  }

  /** Both phones do a second round after the rest of the documents, on a link that moves files (`files-after-docs`, 2026-12-23). */
  roundAfterDocs(): boolean {
    return this.referenceFiles() && this.wire.myCan().includes(FILES_AFTER_DOCS_ABILITY) && !!this.wire.theirHello()?.can.includes(FILES_AFTER_DOCS_ABILITY);
  }

  /**
   * Documents came in this session (2026-12-23): how many of the files they name this phone takes now, of those the
   * other said it holds. The app works out what its kept passages need of new documents a while after they come, so this
   * waits for that (`settled`), as long as the link stands.
   */
  async afterDocs(): Promise<number> {
    const opt = this.wire.opt();
    const reference = opt.files!.reference!;
    const since = opt.time.now();
    while (reference.settled && !reference.settled(opt.time.now() - since)) {
      if (!this.session.linkUp()) return 0;
      await opt.time.sleep(SETTLED_LOOK_MS);
    }
    await this.wire.local(() => this.nameLibrary());
    await this.takeHeard();
    this.askedFiles = (await opt.files!.asked?.()) ?? NONE_ASKED;
    const { library, links, late } = await this.libraryWanted();
    const found = [...library, ...links, ...late].filter((f) => !this.listed.has(f.hash));
    this.named = [...found.filter((f) => this.askedFiles.has(f.hash)), ...found.filter((f) => !this.askedFiles.has(f.hash))];
    if (this.turnOver(this.named.length > 0)) return 0;
    // Past the session's limit nothing is asked for but what the person asked to save.
    return this.named.some((f) => this.askedFiles.has(f.hash)) || !this.overFileBytes(this.named.length > 0) ? this.named.length : 0;
  }

  /** The round after the rest of the documents, once either phone said it wants files. */
  async runAfterDocs(): Promise<void> {
    await this.askAndServe(async () => {
      await this.askFor(this.named);
      await this.wire.send({ t: 'files-done' });
    });
  }

  private async askAndServe(ask: () => Promise<void>): Promise<void> {
    const queue: { transferId: string; hash: string; format: string }[] = [];
    const waiting: { wake: (() => void) | null } = { wake: null };
    this.theirsDone = false;
    const QUEUE_MAX = 32;
    const serving: Promise<void> = (async () => {
      for (;;) {
        const ask = queue.shift();
        if (ask) {
          this.serving = true;
          await this.serve(ask).finally(() => { this.serving = false; });
          this.askedAt = this.wire.opt().time.now();
        } else if (this.theirsDone) return;
        else await new Promise<void>((resolve) => { waiting.wake = resolve; });
      }
    })();
    serving.catch(() => undefined);
    let asksDone = false;
    const asking = ask().then(() => { asksDone = true; });
    const asksOver = asking.then((): null => null);
    while (!(this.theirsDone && asksDone)) {
      const m = asksDone ? await this.wire.take() : await Promise.race([this.wire.next(), asksOver]);
      if (m === null) continue;
      this.wire.took();
      if (m.t === 'file-ask') {
        if (this.theirsDone || queue.length >= QUEUE_MAX) throw new SayBye('protocol', 'too many asks');
        queue.push(m);
        waiting.wake?.();
      } else if (m.t === 'file-no') {
        this.fileNos.get(m.transferId)?.(m.reason);
      } else if (m.t === 'files-done') {
        this.theirsDone = true;
        waiting.wake?.();
      } else throw new SayBye('protocol', `${m.t} in files`);
    }
    await serving;
  }

  private async serve(ask: { transferId: string; hash: string; format: string }): Promise<void> {
    await this.sayWaits();
    const { files } = this.wire.report;
    let answer: Awaited<ReturnType<NearbyFileMoves['serveFile']>>;
    try {
      answer = await this.wire.opt().files!.serveFile({ hash: ask.hash, format: ask.format });
    } catch {
      answer = { no: 'not-here' };
    }
    // Not a recording of this language: a library file its documents name, in the format they say, if this phone said it holds it.
    let reference = false;
    const unnamed = 'no' in answer && answer.no === 'not-referenced';
    const named = unnamed ? this.libraryFiles?.get(ask.hash) : undefined;
    const link = unnamed && !named ? this.libraryLinks?.get(ask.hash) : undefined;
    const got = named ? await this.wire.opt().files!.reference?.serve(named).catch(() => null)
      : link ? await this.wire.opt().files!.reference?.links?.serve(link).catch(() => null) : null;
    if (got) {
      answer = got;
      reference = true;
    }
    if ('no' in answer) {
      files.answeredNo += 1;
      await this.wire.send({ t: 'file-no', transferId: ask.transferId, reason: answer.no });
      return;
    }
    this.moving.set(ask.transferId, answer.size);
    try {
      await this.wire.link().sendFile({ transferId: ask.transferId, uri: answer.uri, size: answer.size });
      this.fileBytesMoved += answer.size;
      this.wire.report.spent.filesOut += answer.size;
      if (reference && this.wire.report.libraryFiles) this.wire.report.libraryFiles.served += 1;
      else files.served += 1;
    } catch (err) {
      if (isDrop(err)) throw err;
      files.answeredNo += 1;
      await this.wire.send({ t: 'file-no', transferId: ask.transferId, reason: 'not-here' });
    } finally {
      this.moving.delete(ask.transferId);
      this.wire.moved();
    }
  }

  /**
   * The library files the other said it holds that this phone takes: by hash, by address (FIA's), and apart, as `late`, a
   * source's chapter audio and films, which are large.
   */
  private async libraryWanted(): Promise<{ library: WantedFile[]; links: WantedFile[]; late: WantedFile[] }> {
    const opt = this.wire.opt();
    // Library files after what this person needs and reviews, before backups (Carl, 2026-11-24: small files first), and only those the other said it holds.
    const reference = opt.files!.reference;
    // A newcomer whose inviter offered only the work it gave them takes all of it (`JOIN_WORK_SET_ABILITY`, 2026-12-09).
    const joinWork = opt.join?.as === 'newcomer' && !!this.wire.theirHello()?.can.includes(JOIN_WORK_SET_ABILITY) ? { join: true } : undefined;
    const library = this.libraryFiles && reference
      ? reference.lacking([...this.libraryFiles.values()].filter((f) => this.theirLibrary.has(f.hash)), joinWork).map((f): WantedFile => ({ hash: f.hash, format: f.format, group: 'reference' }))
      : [];
    // Then what documents name by address (FIA's), on the other's word, what a kept passage needs first.
    const keyOf = new Map([...(this.libraryLinks ?? [])].map(([key, url]) => [url, key]));
    const links = this.libraryLinks && reference?.links
      ? (await reference.links.lacking([...this.libraryLinks].filter(([key]) => this.theirLibrary.has(key)).map(([, url]) => url), joinWork))
        .flatMap((url): WantedFile[] => {
          const key = keyOf.get(url);
          const format = libraryLinkFormat(url);
          return key && format ? [{ hash: key, format, group: 'link', url }] : [];
        })
      : [];
    // A source's chapter audio last, after backups (Carl, 2026-11-24): large, and the phone can play it from the web meanwhile.
    // Films with it (2026-12-11): larger still, and nobody's recording waits behind one.
    const sourceAudio = new Set([...(this.libraryFiles?.values() ?? [])].filter((f) => f.kind === 'source' || f.kind === 'film').map((f) => f.hash));
    return { library: library.filter((f) => !sourceAudio.has(f.hash)), links, late: library.filter((f) => sourceAudio.has(f.hash)) };
  }

  private async askFiles(): Promise<void> {
    await this.askFor(await this.wantedNow());
    await this.askForMore();
    await this.wire.send({ t: 'files-done' });
  }

  /**
   * This phone has all it listed, and the other still takes files from it, which may go on for minutes: it looks now and
   * then for what it has come to want since (a book downloaded meanwhile, a type switched on, a list worked out late), and
   * asks for that too. Why: on 2026-12-24 a phone sat eleven minutes in a session with one that held all 719 files it
   * wanted, having listed none as the files began, and got them half an hour later (docs/nearby-stability-plan.md). Not on
   * a join, whose files are what its inviter gave.
   */
  private async askForMore(): Promise<void> {
    const opt = this.wire.opt();
    const { report } = this.wire;
    const { time } = opt;
    if (opt.join || report.files.wanted?.theirs === false || this.session.tune.lookAgainMs <= 0) return;
    this.askedAt = Math.max(this.askedAt, time.now());
    for (;;) {
      for (const until = time.now() + this.session.tune.lookAgainMs; time.now() < until;) {
        if (this.theirsDone || !this.session.linkUp() || (!this.serving && time.now() - this.askedAt >= THEY_ASK_MS)) return;
        await time.sleep(SETTLED_LOOK_MS);
      }
      if (report.files.noRoom || this.turnOver(false)) return;
      const more = (await this.wantedNow()).filter((f) => !this.listed.has(f.hash));
      if (more.length > 0) await this.askFor(more);
    }
  }

  /** What this phone wants of the other now, in the order it asks: what the person asked to save first. */
  private async wantedNow(): Promise<WantedFile[]> {
    const opt = this.wire.opt();
    const recordings = await opt.files!.wanted(this.session.holdings());
    // What the person asked to save from a teammate's phone now goes first, and outside the limit (2026-11-30).
    const asked = (await opt.files!.asked?.()) ?? NONE_ASKED;
    this.askedFiles = asked;
    const { library, links, late } = await this.libraryWanted();
    // On a newcomer's join its book's chapters come before backups (Carl, 2026-12-09): the person works offline, and
    // whatever comes before backups is in when the new phone offers to start (`files.backupsBegan`).
    const own = recordings.filter((f) => f.group !== 'backup');
    const backups = recordings.filter((f) => f.group === 'backup');
    const inOrder = opt.join?.as === 'newcomer' ? [...own, ...library, ...links, ...late, ...backups] : [...own, ...library, ...links, ...backups, ...late];
    return asked.size === 0 ? inOrder : [...inOrder.filter((f) => asked.has(f.hash)), ...inOrder.filter((f) => !asked.has(f.hash))];
  }

  /** Asks for these in turn. `files-done` is the caller's to say. */
  private async askFor(wanted: readonly WantedFile[]): Promise<void> {
    const opt = this.wire.opt();
    const { report } = this.wire;
    const { tune } = this.session;
    const asked = this.askedFiles;
    for (const f of wanted) this.listed.add(f.hash);
    const newcomerJoin = opt.join?.as === 'newcomer';
    const backupsBegin = () => {
      if (!newcomerJoin || report.files.backupsBegan) return;
      report.files.backupsBegan = true;
      opt.onProgress?.(report);
    };
    const theirs = new Set([...(this.session.holdings().get(report.peer!.installKey)?.files ?? []), ...this.shortHeld.keys()]);
    let backupsFrom: number | null = null;
    if (opt.files!.take) {
      const { noRoom, short } = await opt.files!.take({
        // Holdings say whether this partner has a backup, so a wanted list of thousands does not cost thousands of `no`s.
        list: wanted.filter((file) => file.group !== 'backup' || theirs.has(file.hash)),
        fetch: (file, stage) => this.fetchOne(file, stage),
        linkUp: () => this.session.linkUp(),
        stop: (file) => {
          if (this.turnOver()) return true;
          if (!asked.has(file.hash) && this.overFileBytes()) return true;
          if (file.group !== 'backup') return false;
          backupsBegin();
          backupsFrom ??= opt.time.now();
          if (!opt.otherWaiting?.() || opt.time.now() - backupsFrom < tune.backupLimitMs) return false;
          report.files.cutBackups = true;
          return true;
        }
      });
      if (noRoom) report.files.noRoom = true;
      if (short && report.libraryFiles) report.libraryFiles.short += short;
      return;
    }
    for (const file of wanted) {
      if (this.turnOver()) break;
      if (!asked.has(file.hash) && this.overFileBytes()) break;
      if (file.group === 'backup') {
        // Holdings say whether this partner has one, so a wanted list of thousands does not cost thousands of `no`s.
        if (!theirs.has(file.hash)) continue;
        backupsBegin();
        backupsFrom ??= opt.time.now();
        if (opt.otherWaiting?.() && opt.time.now() - backupsFrom >= tune.backupLimitMs) {
          report.files.cutBackups = true;
          break;
        }
      }
      const stage = await opt.files!.fetchFile(file);
      // A library file never makes room: with too little, this one waits and the rest go on.
      if (!stage && (file.group === 'reference' || file.group === 'link')) {
        if (report.libraryFiles) report.libraryFiles.short += 1;
        continue;
      }
      if (!stage) {
        report.files.noRoom = true;
        break;
      }
      await this.fetchOne(file, stage);
    }
  }

  /**
   * After `done` (2026-11-30): each phone says the passages it holds whole, in parts, and keeps the other's under its install
   * key, in place of the list before. A teammate that does not name `units-held` is kept with none.
   */
  async unitsHeldStep(): Promise<void> {
    const opt = this.wire.opt();
    const { report } = this.wire;
    const key = report.peer?.installKey;
    const note = opt.keep.noteUnitsHeld;
    if (!this.wire.myCan().includes(UNITS_HELD_ABILITY) || !key || !note) return;
    if (!this.wire.theirHello()?.can.includes(UNITS_HELD_ABILITY)) {
      await this.wire.local(() => note({ key, units: [], at: opt.time.now() }));
      return;
    }
    const mine = (await this.wire.local(async () => [...(await opt.files!.unitsHeld!())])).slice(0, NEARBY_UNITS_HELD_MAX);
    const sending = async () => {
      for (let i = 0; i === 0 || i < mine.length; i += NEARBY_UNITS_HELD_MESSAGE) {
        await this.wire.send({ t: 'units-held', units: mine.slice(i, i + NEARBY_UNITS_HELD_MESSAGE), more: i + NEARBY_UNITS_HELD_MESSAGE < mine.length });
      }
    };
    const theirs: string[] = [];
    const reading = async () => {
      for (;;) {
        const m = await this.wire.expect('units-held');
        theirs.push(...m.units);
        if (theirs.length > NEARBY_UNITS_HELD_MAX) throw new SayBye('protocol', 'too many passages held');
        if (!m.more) return;
      }
    };
    await Promise.all([sending(), reading()]);
    report.unitsHeld = { said: mine.length, heard: theirs.length };
    await this.wire.local(() => note({ key, units: theirs, at: opt.time.now() }));
  }

  /**
   * Another phone waits for one of these two, and the files have had their time (`turnMs`): no more is asked for, what the
   * person asked to save among it, so that phone goes next and the rest comes at the pair's next meeting.
   */
  private turnOver(more = true): boolean {
    const opt = this.wire.opt();
    const { turnMs } = this.session.tune;
    if (turnMs <= 0 || opt.join || this.filesFrom === null || opt.time.now() - this.filesFrom < turnMs) return false;
    if (!this.theyWait && !opt.someoneWaits?.(this.wire.report.peer?.tag || null)) return false;
    if (more) this.wire.report.files.turn = true;
    return true;
  }

  /** Once, that somebody waits for this phone: the other may be the only one asking for files. */
  private async sayWaits(): Promise<void> {
    if (this.saidWaits || !this.wire.opt().someoneWaits?.(this.wire.report.peer?.tag || null)) return;
    this.saidWaits = true;
    await this.wire.send({ t: 'waits' });
  }

  /** This session has moved its limit of file bytes (`fileBytes`): it asks for no more, and says so. Never before a first file. */
  private overFileBytes(more = true): boolean {
    const limit = this.wire.opt().fileBytes;
    if (limit === undefined || this.fileBytesMoved < limit) return false;
    // Capped only where something was left to ask for.
    if (more) this.wire.report.files.capped = true;
    return true;
  }

  private async fetchOne(file: WantedFile, stage: { stagingUri: string; maxBytes: number; minFreeBytes: number }): Promise<void> {
    const opt = this.wire.opt();
    const { report } = this.wire;
    const transferId = base64urlEncode(this.wire.crypto.randomBytes(12));
    const toldNo = new Promise<'no'>((resolve) => { this.fileNos.set(transferId, () => resolve('no')); });
    this.moving.set(transferId, this.heardLibrary.get(file.hash) || this.shortHeld.get(file.hash) || null);
    try {
      const landing = this.wire.link().receiveFile({ transferId, ...stage });
      landing.catch(() => undefined);
      const [, outcome] = await Promise.all([this.wire.send({ t: 'file-ask', transferId, hash: file.hash, format: file.format }), Promise.race([landing, toldNo])]);
      if (outcome === 'no') {
        report.files.toldNo += 1;
        await this.wire.link().cancelFile(transferId).catch(() => undefined);
        return;
      }
      // What crossed the radio counts against the session's limit, kept or not, unless the person asked for it (2026-11-30).
      if (!this.askedFiles.has(file.hash)) this.fileBytesMoved += outcome.size;
      report.spent.filesIn += outcome.size;
      // Native wrote and hashed it. A teammate's wrong bytes never get this file's name. A file named by its
      // address has no hash to hold it to: it comes on the teammate's word, and is fetched again once online.
      if (file.group !== 'link' && outcome.sha256 !== file.hash) {
        report.files.failed += 1;
        await opt.files!.discard(stage.stagingUri);
        return;
      }
      await opt.files!.landed(file, stage.stagingUri, outcome.size);
      if ((file.group === 'reference' || file.group === 'link') && report.libraryFiles) report.libraryFiles.got += 1;
      else report.files.got += 1;
      report.changed = true;
    } catch (err) {
      if (isDrop(err) || err instanceof SayBye || err instanceof HeardBye) throw err;
      this.gaveUp.add(transferId);
      await opt.files!.discard(stage.stagingUri).catch(() => undefined);
      // A library file bigger than the room left for it waits for room, as one `fetchFile` found none for does.
      const library = file.group === 'reference' || file.group === 'link';
      if (library && report.libraryFiles && nearbyCodeOf(err) === 'FILE_TOO_BIG' && await opt.files!.tooBig?.(file).catch(() => false)) report.libraryFiles.short += 1;
      else report.files.failed += 1;
    } finally {
      this.moving.delete(transferId);
      this.fileNos.delete(transferId);
      this.wire.moved();
    }
  }
}
