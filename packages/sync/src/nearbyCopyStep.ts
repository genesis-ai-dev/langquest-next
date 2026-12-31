import { LINES_VERSION, REDUCER_VERSION } from '@langquest-next/core';
import { labelKeysOf } from '@langquest-next/core/nearby';
import {
  CopyRefused, docsLackingOf, docsListOf, LibraryDocsSender, StartingCopySender, takeDocSizes, takeLabels, takeLibraryDocs, takeShared, takeStartingCopy,
  type CopyAsker, type LibraryDocsAsk, type LibraryDocsTaken, type NearbyListedDocs, type StartingCopyTarget
} from './nearbyCopy';
import { COPY_LABELS_ABILITY, COPY_LIBRARY_ABILITY, COPY_SHARED_ABILITY, DOC_SIZES_ABILITY, DOCS_AFTER_EVENTS_ABILITY, DOCS_AFTER_FILES_ABILITY, NEARBY_TOP_UP_PIPE_CHARS } from './nearbySessionTypes';
import { HeardBye, isDrop, SayBye, type NearbyStepWire } from './nearbyStep';
import type { Message } from './nearbyWire';
import { OfflineError } from './types';

/**
 * A session's two asks for documents as one (2026-12-07): the counts add, and what is missing is the later walk's,
 * which saw the whole list and the setup's lacking among it.
 */
function addTaken(before: LibraryDocsTaken | null, now: LibraryDocsTaken): LibraryDocsTaken {
  if (!before) return now;
  const sum = (a: number | undefined, b: number | undefined) => (a ?? 0) + (b ?? 0);
  const unreadable = sum(before.unreadable, now.unreadable);
  const labels = sum(before.labels, now.labels);
  const shared = sum(before.shared, now.shared);
  return {
    kept: before.kept + now.kept, refused: before.refused + now.refused, missing: now.missing, capped: before.capped || now.capped,
    ...(unreadable > 0 ? { unreadable } : {}), ...(labels > 0 ? { labels } : {}), ...(shared > 0 ? { shared } : {})
  };
}

/**
 * A session's starting copies and library documents (docs/nearby-sync-plan.md 14.1): a teammate's asks served, a copy or
 * the documents this phone lacks asked for, and whether documents wait for the events or the files. One reader takes the
 * answers to every ask, a join's copy and later top-ups alike, and serves the other's own asks that come between.
 */
export class NearbyCopyStep {
  private sender: StartingCopySender | null = null;
  private librarySender: LibraryDocsSender | null = null;
  /** Every document the walks before the events found on this language's list (`LibraryDocsAsk.seen`, review item 15). */
  private docsSeen: Set<string> | null = null;

  /** `wantsAhead`: the link that moves files is held for `wants`, which the other phone may send while this one still asks (review P3). */
  constructor(private readonly wire: NearbyStepWire, private readonly wantsAhead: () => boolean) {}

  /**
   * A teammate's answer to one ask, only after its read gate passed this chain. A starting copy's
   * parts only on the same versions. Documents, named by their hash, on any versions: from the
   * member's own library on an ordinary link, else as the starting copy has them.
   */
  async serveCopy(ask: Extract<Message, { t: 'copy-ask' }>): Promise<void> {
    const opt = this.wire.opt();
    const { report } = this.wire;
    const granted = !opt.join || report.join?.granted === true;
    const docsOnly = ask.part === 'held' || ask.part === 'doc' || ask.part === 'labels' || ask.part === 'shared' || ask.part === 'sizes';
    let answer: Awaited<ReturnType<StartingCopySender['answer']>>;
    if (!granted) answer = 'not-allowed';
    else if (docsOnly && opt.library && !opt.join) {
      this.librarySender ??= LibraryDocsSender.of(opt.library, this.listedDocs());
      answer = await this.wire.local(() => this.librarySender!.answer(ask)).catch((): 'not-here' => 'not-here');
    } else if (!opt.copy) answer = 'not-allowed';
    else if (!this.sameVersions()) answer = 'versions';
    else {
      this.sender ??= new StartingCopySender(opt.copy, opt.languageId, this.listedDocs());
      answer = await this.wire.local(() => this.sender!.answer(ask)).catch((): 'not-here' => 'not-here');
    }
    if (typeof answer === 'string') {
      report.copyServed.no += 1;
      if (ask.part === 'state') report.copyServed.stateRefused ??= answer;
      await this.wire.send({ t: 'copy-no', reason: answer });
      return;
    }
    report.copyServed.parts += 1;
    // Before it goes, so the screen hears it with the part (`moved`).
    const progress = this.sender?.progress();
    if (progress) report.copyServed.progress = progress;
    await this.wire.send({ t: 'copy-part', ...answer });
  }

  /** What this language's earlier lists named on this phone (`nearbyListed`, review item 17), when its keep holds them. */
  private listedDocs(): NearbyListedDocs | undefined {
    const { keep } = this.wire.opt();
    return keep.listedDocs && keep.noteListedDocs ? { before: () => keep.listedDocs!(), note: (list) => keep.noteListedDocs!(list) } : undefined;
  }

  /** One ask and its answer. A `have` that came first is kept for step 4, and the other side's own asks are answered meanwhile, so two phones asking at once both go on. */
  /**
   * Asks to the other phone, several at once (review P5): each goes out in the order asked, and the other answers them
   * in the order they came, as every build does, so the answers are matched to the asks in turn. One reader takes them,
   * and serves the other's own asks that come between.
   */
  private copyAsker(): CopyAsker {
    return (ask) => {
      const answer = new Promise<Extract<Message, { t: 'copy-part' | 'copy-no' }>>((resolve, reject) => { this.awaiting.push({ resolve, reject }); });
      const sent = (this.askSent = this.askSent.then(() => this.wire.send({ t: 'copy-ask', ...ask })));
      sent.then(() => this.readAnswers(), (err: unknown) => this.failAsks(err));
      return answer;
    };
  }

  /** Asks sent and not yet answered, oldest first. */
  private readonly awaiting: { resolve: (m: Extract<Message, { t: 'copy-part' | 'copy-no' }>) => void; reject: (err: unknown) => void }[] = [];
  private askSent: Promise<void> = Promise.resolve();
  private answering: Promise<void> | null = null;

  private failAsks(err: unknown): void {
    for (const w of this.awaiting.splice(0)) w.reject(err);
  }

  private readAnswers(): void {
    if (this.answering) return;
    this.answering = (async () => {
      try {
        while (this.awaiting.length > 0) {
          const m = await this.wire.takeLink();
          if (m.t === 'copy-part' || m.t === 'copy-no') {
            // Counted as the inviter counts what it sent (`serveCopy`), and the screen told: it heard the part arrive
            // before it was counted.
            if (m.t === 'copy-part') { this.wire.report.copyTaken.parts += 1; this.wire.moved(); }
            this.awaiting.shift()!.resolve(m);
          }
          // One Have comes per session: a second while a newcomer waits on a part is a teammate filling its memory (security review, 2026-11-10).
          else if (m.t === 'have' && !this.wire.opt().join && !this.wire.stash.some((x) => x.t === 'have')) this.wire.stash.push(m);
          // Documents after the events: a teammate that lacked none may say it is done while this phone still asks (review P4).
          else if (m.t === 'done' && this.docsServedLate() && !this.wire.stash.some((x) => x.t === 'done')) this.wire.stash.push(m);
          // So may it say whether it wants files (review P3).
          else if (m.t === 'wants' && this.wantsAhead() && !this.wire.stash.some((x) => x.t === 'wants')) this.wire.stash.push(m);
          // Or what it holds, which it says just before (`lib-list`, 2026-12-29).
          else if (m.t === 'lib-print' && this.docsServedLate() && !this.wire.stash.some((x) => x.t === 'lib-print')) this.wire.stash.push(m);
          else if (m.t === 'copy-ask') await this.serveCopy(m);
          else throw new SayBye('protocol', `${m.t} during a copy`);
        }
      } catch (err) {
        this.failAsks(err);
      } finally {
        this.answering = null;
        // An ask that came while the last answer was taken is read now.
        if (this.awaiting.length > 0) this.readAnswers();
      }
    })();
  }

  /** How this phone asks the other for documents: only what it holds when it can say, and with `pipeShare` a share of the Bluetooth pipe. */
  private docsAsk(pipeShare: boolean): LibraryDocsAsk {
    this.docsSeen ??= new Set();
    return {
      seen: this.docsSeen,
      held: !!this.wire.theirHello()?.can.includes(COPY_LIBRARY_ABILITY),
      ...(pipeShare && !this.wire.link().canMoveFiles ? { budgetChars: NEARBY_TOP_UP_PIPE_CHARS } : {}),
      local: (work) => this.wire.local(work),
      ...(this.wire.theirHello()?.can.includes(COPY_LABELS_ABILITY) ? { labels: true } : {}),
      ...(this.wire.theirHello()?.can.includes(COPY_SHARED_ABILITY) ? { shared: true } : {})
    };
  }

  /**
   * A copy from this teammate. The report holds it as whole as soon as the passages are filled,
   * before names and documents (2026-11-24, review item 3), and `whole` is heard then, so a link
   * that goes during them still leaves the person set. Such a drop ends the session as dropped,
   * with the copy whole and `docs.cut`, rather than going on to steps no link can carry.
   */
  async takeCopyFrom(target: Omit<StartingCopyTarget, 'sha256'>, whole?: () => Promise<void>): Promise<void> {
    try {
      // A newcomer's copy takes every document it can over any link: setting the person waits on none of them.
      const taken = await takeStartingCopy(this.copyAsker(), { ...target, sha256: this.wire.crypto.sha256 }, this.docsAsk(false), async (soFar) => {
        this.wire.report.copy = soFar;
        if (soFar.filled > 0) this.wire.report.changed = true;
        this.wire.moved();
        if (whole) await this.wire.local(whole);
      });
      this.wire.report.copy = taken;
      if (taken.filled > 0) this.wire.report.changed = true;
      if (taken.docs.cut) throw new OfflineError('the link went after the copy was whole');
    } catch (err) {
      if (err instanceof CopyRefused) {
        this.wire.report.copyRefused = err.reason;
        return;
      }
      // This phone could not keep it, whoever gives it (2026-12-23): the screens say so in place of "any teammate can finish it".
      if (!isDrop(err) && !(err instanceof SayBye) && !(err instanceof HeardBye) && !this.wire.report.copy?.whole) this.wire.report.copyNotKept = true;
      throw err;
    }
  }

  /** After an ordinary Hello: a newcomer whose copy is not whole yet asks a teammate that offers one, on the same versions. */
  async askCopy(): Promise<void> {
    const target = this.wire.opt().takeCopy;
    if (!target || !this.wire.theirHello()?.can.includes('starting-copy')) return;
    // A room passes a target while its person's copy may be short or lost; once it is whole, nobody is asked (review item 26).
    if (target.wanted && !(await this.wire.local(() => target.wanted!()))) return;
    // A teammate on another version can never finish it: say so, so the newcomer is told why and looks for another.
    if (!this.sameVersions()) {
      this.wire.report.versionsDiffer = true;
      this.wire.report.copyRefused = 'versions';
      return;
    }
    await this.takeCopyFrom(target);
  }

  /**
   * After an ordinary Hello, any member (14.1, 2026-11-24): the documents its language uses that it
   * lacks, from a teammate that serves them, so a copy that came short, or a guide a teammate
   * fetched online, reaches this phone. Nothing is asked when nothing is lacking.
   */
  async topUp(part: 'whole' | 'setup' | 'rest'): Promise<void> {
    const library = this.wire.opt().library;
    if (!library || !this.wire.theirHello()?.can.includes(COPY_LIBRARY_ABILITY)) return;
    // Each document kept shows in the progress line as it comes (2026-12-07): after the files, the session's last minute.
    const before = this.wire.report.topUp;
    let kept = 0;
    const onKept = () => {
      kept += 1;
      this.wire.report.topUp = addTaken(before, { kept, refused: 0, missing: 0, capped: false });
      this.wire.opt().onProgress?.(this.wire.report);
    };
    const how: LibraryDocsAsk = { ...this.docsAsk(true), ...(part === 'whole' ? {} : { part }), onKept };
    // The rest after the files (2026-12-07) is documents only: the rows and the names came with the setup.
    const withNames = part !== 'rest';
    // The rows of the Bibles other organizations share that the team reads first, so the list the documents come from names them (review item 9).
    const shared = withNames && how.shared && library.shared ? await takeShared(this.copyAsker(), library.shared) : 0;
    const docs = await takeLibraryDocs(this.copyAsker(), library, { sha256: this.wire.crypto.sha256 }, how);
    // The names its library items go by in the app's language, while what it keeps came from no server (review item 13).
    const labels = withNames && how.labels && library.labels
      ? await takeLabels(this.copyAsker(), library.labels, async () => labelKeysOf(library.org() ?? { library: {} }, await this.wire.local(() => docsListOf(library))))
      : 0;
    const taken = { ...docs, ...(labels > 0 ? { labels } : {}), ...(shared > 0 ? { shared } : {}) };
    if (taken.kept + taken.refused + taken.missing + labels + shared > 0 || taken.capped) this.wire.report.topUp = addTaken(before, taken);
    if (taken.kept > 0 || labels > 0 || shared > 0) this.wire.report.changed = true;
    // Last, over a link that moves files: the sizes of what this phone left out, for its download's list (`doc-sizes`).
    if (part !== 'setup') await this.askSizes();
  }

  /**
   * The sizes this phone lacks for a download's list (docs/offline-content-plan.md section 6), asked only when both
   * phones name `doc-sizes` and the link moves files: an answer for a publisher's guides is hundreds of KB, which the
   * Bluetooth pipe would spend a session on.
   */
  private async askSizes(): Promise<void> {
    const library = this.wire.opt().library;
    const key = this.wire.report.peer?.installKey;
    if (!library?.sizes || !key || !this.wire.link().canMoveFiles) return;
    if (!this.wire.myCan().includes(DOC_SIZES_ABILITY) || !this.wire.theirHello()?.can.includes(DOC_SIZES_ABILITY)) return;
    const answered = await takeDocSizes(this.copyAsker(), library, key, (work) => this.wire.local(work));
    if (answered > 0) this.wire.report.sizesAsked = answered;
  }

  /**
   * Once the events are in (2026-11-24, review item 15): the documents were asked for from the state as it was before
   * them, and an event in this session can name a template, flow, book names or material no ask covered. They are worked
   * out again, and when the list grew past what was seen, or a top-up or copy stopped at a bound, the pair is not
   * recorded as finished, so the room picks it again. Only with a teammate that serves documents: no other can help.
   */
  async docsAfterEvents(): Promise<void> {
    const opt = this.wire.opt();
    const { report } = this.wire;
    if (!opt.library || !this.docsSeen || !this.wire.theirHello()?.can.includes(COPY_LIBRARY_ABILITY)) return;
    const seen = this.docsSeen;
    // What the walk before the events found is this language's list too: kept, so it is served once newer data lists other versions (review item 17).
    await this.wire.local(async () => { await this.listedDocs()?.note([...seen]).catch(() => undefined); });
    if (report.topUp?.capped || report.copy?.docs.capped) {
      report.docsAgain = true;
      return;
    }
    const lacking = await this.wire.local(() => docsLackingOf(opt.library!));
    if (lacking.some((h) => !seen.has(h))) report.docsAgain = true;
  }

  /**
   * A phone here only to finish its own starting copy, and this teammate gives none, or none is wanted (2026-12-23): nothing
   * between the two needs Wi-Fi, which an iPhone, that never gives a copy, would ask its person to join.
   */
  async nothingForWifi(): Promise<boolean> {
    const { takeCopy, files, copy, library } = this.wire.opt();
    return !!takeCopy && !files && !copy && !library && !(await this.copySoon());
  }

  /** This phone will ask the other for a starting copy in this session (`askCopy`), which wants the link that moves files at once. */
  async copySoon(): Promise<boolean> {
    const target = this.wire.opt().takeCopy;
    if (!target || !this.wire.theirHello()?.can.includes('starting-copy') || !this.sameVersions()) return false;
    return target.wanted ? await this.wire.local(() => target.wanted!()).catch(() => true) : true;
  }

  /** Both phones run this reducer and lines version, so a starting copy can move between them. */
  sameVersions(): boolean {
    const h = this.wire.theirHello();
    return !!h && h.reducerVersion === REDUCER_VERSION && h.linesVersion === LINES_VERSION;
  }

  /** Both sides work this out alike: documents wait for the events on a link that moves no files, when both said so (review P4). */
  docsLater(): boolean {
    return !this.wire.link().canMoveFiles && this.wire.myCan().includes(DOCS_AFTER_EVENTS_ABILITY) && !!this.wire.theirHello()?.can.includes(DOCS_AFTER_EVENTS_ABILITY);
  }

  /** Both sides work this out alike: the rest of the documents come after the files, on any link (2026-12-07). */
  docsAfterFiles(): boolean {
    return this.wire.myCan().includes(DOCS_AFTER_FILES_ABILITY) && !!this.wire.theirHello()?.can.includes(DOCS_AFTER_FILES_ABILITY);
  }

  /** A teammate may still be asking for documents when this phone has gone on to `wants` or `done`: either rule above. */
  docsServedLate(): boolean {
    return this.docsLater() || this.docsAfterFiles();
  }
}
