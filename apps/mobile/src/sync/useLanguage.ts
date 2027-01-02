import { saysOffline } from './networkWake';
import { readOsNetworkAgain } from './osNetwork';
import { onlineNow } from './reachModel';
import { useOsNetwork } from './useOsNetwork';
import { useServerReach } from './useServerReach';
import { NO_WORK, type LanguageSpace, type LanguageSession, type LanguageStatus, type SyncClient, type SyncInspection } from '@langquest-next/sync';
import {
  CommandError, emptyLanguageState, languageLines, updatesFor as coreUpdatesFor, type BlobRef, type EventPayloads, type EventSpec, type EventType,
  type LanguageState, type LostFilesView, type PassageLines, type Update
} from '@langquest-next/core';
import type { BlobFile, BlobStore } from './blobs';
import { streamUrl, wholeFileUri } from '../server/blobTransport';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RateMeter } from './rate';
import { keepOpening, openLanguage, type OpenedLanguage } from './openLanguage';
import { recoverRecordings } from './recoverRecordings';
import { appLanguagePlatform, appRecoveryEnv } from './appLanguage';
import { onGateOpen } from './firstContactGate';
import { onWake } from './wake';
import { stateCopier } from './publishedState';
import { countTap } from '../storage/savesBeforeRestart';
import { NO_LANGUAGE_STATUS, StatusStore, type LanguageStatusStore, type LanguageSyncStatus } from './syncStatusStore';
import { t } from '../i18n';
import { noteExpected, reportError } from '../diagnostics/report';

/** The open language's session as Share nearby uses it, and nothing else of it. */
export interface NearbyLanguage {
  client: SyncClient;
  /** Teammates' files over a link; null where this platform keeps none. */
  moves: ReturnType<LanguageSession['nearbyMoves']>;
}

export interface LanguageHandle {
  orgId: string;
  languageId: string;
  state: LanguageState | null;
  /**
   * Did the server answer? null until the first sync attempt, false only
   * when it could not be reached. A refusal is an answer: see `refused`.
   */
  online: boolean | null;
  /** The server refuses this app version; work is kept locally until an upgrade. */
  tooOld: boolean;
  /**
   * The server answered and refused this actor for this language (not a
   * member), with its reason. Syncing again will not clear it; only a
   * membership change or a different account will.
   */
  refused: string | null;
  /**
   * Events of this language the server refused one by one (a role changed,
   * say), kept on this device and listed on Sync. Never silently dropped
   * (PLAN.md invariant 1): My Work and Me say there are some.
   */
  refusedEvents: number;
  /**
   * This session has read the language up to date from the server at least
   * once. Writes that must not race what others already wrote (starting a
   * language) wait for it.
   */
  pulled: boolean;
  /** Blob transfer state (PLAN.md section 14). Downloads follow `keptUnits` plus the actor's own work. */
  /** The realtime channel is up: appends elsewhere reach this phone in seconds. */
  live: boolean;
  /** Fold revision, bumped on every local or pulled change. */
  revision: number;
  /** The local log as the sync screen shows it; null before load. */
  inspect: () => Promise<SyncInspection | null>;
  /**
   * What Share nearby needs of this language's session, while one is open (docs/nearby-sync-plan.md
   * 5.12): its client, which is the session's port, and its file moves. Null before it opens and
   * for a read-only session (readOnly.ts), so a Global Viewer never starts an exchange.
   */
  nearby: () => NearbyLanguage | null;
  /**
   * What changes while syncing (pending, lastSync, transfer counts, the files
   * here, how much of each kept passage is here) is not on this handle: it would redraw every screen on every tick.
   * Components that show it call `useSyncStatus()`; the app gives it this store.
   */
  syncStatus: LanguageStatusStore;
  blobs: {
    /** Bytes per second over the last ten seconds. */
    rates: () => { up: number; down: number };
    uriFor: (ref: BlobFile) => string | null;
    /** A link to play a file the server has, without keeping it here; rejects offline. */
    streamUri: (ref: BlobFile) => Promise<string>;
    /** A file the server has, fetched whole into the phone's cache to play (an iPhone's streamed parts, LAN-323); rejects offline. */
    wholeUri: (ref: BlobFile) => Promise<string>;
    store: BlobStore | null;
    keptUnits: ReadonlySet<string>;
    /** Keep a passage offline, with its reference material, or stop keeping it; a book's or a section's passages go as one list. */
    keepOffline: (unitIds: string | readonly string[], keep: boolean) => Promise<void>;
    /** What keeping these passages would bring down (the session's `offlineCost`); null before a session is open. */
    offlineCost: (unitIds: readonly string[]) => Promise<{ files: number; bytes: number; freeable: number; here: number } | null>;
    /** Each passage's audio files on this device, by hash (the session's `filesHere`); null before a session is open. */
    filesHere: (unitIds: readonly string[]) => Promise<ReadonlyMap<string, readonly string[]> | null>;
    /** The room this language takes, and removing it by hand (offlineSpace/); null before a session is open. */
    space: () => LanguageSpace | null;
    /** Recordings here the server has not confirmed: what a hand-over must still send (handOver.ts). */
    unsent: () => Promise<BlobRef[]>;
    /** The passages this person keeps offline by default (asked of them or worked in). */
    scope: ReadonlySet<string>;
    /** What these files a phone lost were (decisions.md 92). */
    lost: (hashes: readonly string[]) => Promise<LostFilesView>;
  };
  /**
   * Each passage's line: what lists of passages read (Map, Progress, My
   * Work, the Inbox badge), so none needs every passage's record in memory
   * (decisions.md 143). A new object whenever a line changed.
   */
  lines: PassageLines;
  /**
   * Hold these passages' records in memory: the one a screen shows and
   * those next to it (decisions.md 143). Others stay on the phone's disk.
   */
  loadUnits: (unitIds: readonly string[]) => void;
  /** Is this passage's whole record in memory, so a screen may read it from `state`? */
  isLoaded: (unitId: string) => boolean;
  /** Are all this passage's rows on this device, rather than still on the server while the language fills in (decisions.md 147)? */
  isFilled: (unitId: string) => boolean;
  /**
   * Passages on this device of those the server has rows for, while a first
   * download fills them in (decisions.md 147); null once all are here.
   */
  fill: { filled: number; total: number } | null;
  /** The language with these passages' records read in from disk, for a screen that lists a few passages beyond those in memory. */
  withPassages: (unitIds: readonly string[]) => Promise<LanguageState | null>;
  /** The passages whose versions tied in this key term. */
  passagesLinkingTerm: (termId: string) => Promise<string[]>;
  /** The passage a take is in; null when it is nowhere. */
  passageOfTake: (takeId: string) => Promise<string | null>;
  /** What happened that concerns this person (core `updatesFor`), read from the passages that concern them. */
  updatesFor: (actorId: string) => Promise<Update[]>;
  /** Call after recording: clears upload backoff and starts a pass now. */
  triggerUpload: () => void;
  /** Call after a restore wrote to this language: reads it again, so what came back shows, counts and goes. */
  restored: () => Promise<void>;
  /** Sync now: clear download backoff and fetch what is missing at once. */
  triggerDownload: () => void;
  append: <T extends EventType>(type: T, payload: EventPayloads[T], parentEventId?: string) => Promise<void>;
  /** Many events, one store transaction: template instantiation, bulk assignment. */
  appendMany: <T extends EventType>(items: { type: T; payload: EventPayloads[T] }[]) => Promise<void>;
  /**
   * Apply a command's events (core `commands()`), one store transaction,
   * with the command's stable ids. Screens describe the operation; core
   * decides the events.
   */
  run: (specs: EventSpec[]) => Promise<void>;
  /** One bounded sync slice. Resolves to whether work remains. */
  sync: () => Promise<{ more: boolean }>;
}

const NO_LINES: PassageLines = languageLines(emptyLanguageState());

const NOTHING_YET: LanguageStatus = {
  revision: 0, pending: 0, refusedEvents: 0, lastSync: 'never', online: null, tooOld: false,
  refused: null, pulled: false, live: false, pendingUp: 0, pendingDown: 0, holding: 0,
  present: new Set(), keptUnits: new Set(), keptOffline: null, offlineSummary: null, scope: new Set(), lines: NO_LINES, fill: null,
  uploads: new Map(), sent: [], uploading: new Set(), downloading: new Set(), work: NO_WORK
};

/**
 * The open language's stream for screens. The stream itself (its
 * SyncClient, transfers, scheduler and reclaim) is a `LanguageSession` in
 * packages/sync (decisions.md 104); this hook opens one with the phone's
 * store, files and transport, follows it into React state, and adds what is
 * the phone's own: playable URLs, transfer speeds, and finishing a
 * recording a crash interrupted. Screens read `state` and call `append`;
 * nothing else in the app touches events or sync.
 */
export function useLanguage(orgId: string, openId: string | null, actorId: string, membershipEpoch = 0): LanguageHandle {
  // Before the organization has a language there is no stream to sync: an
  // empty language, and every write a no-op.
  const languageId = openId ?? '';
  const sessionRef = useRef<LanguageSession | null>(null);
  const filesRef = useRef<BlobStore | null>(null);
  // Held with the language it is of: a draw that names another language comes before the effect below clears this,
  // and two languages on one template have the same passage ids, so nothing else tells their states apart (LAN-657).
  const [held, setHeld] = useState<{ of: string; state: LanguageState } | null>(null);
  const state = held?.of === languageId ? held.state : null;
  // What changes rarely, as React state; what ticks goes to `syncStatus` (see LanguageHandle).
  const [status, setStatus] = useState<LanguageStatus>(NOTHING_YET);
  const syncStatus = useMemo<LanguageStatusStore>(() => new StatusStore<LanguageSyncStatus>(NO_LANGUAGE_STATUS), []);
  // The file store, once opened: `blobs.store` follows it.
  const [files, setFiles] = useState<BlobStore | null>(null);
  // Bumped when a web recording's URL is ready (blobs.ts uriFor); only its re-render matters.
  const [, setUrlsReady] = useState(0);
  const upMeter = useRef(new RateMeter());
  const downMeter = useRef(new RateMeter());

  // Back on screen or back online: sync now rather than at the end of a backoff.
  const wakeSession = useCallback(() => sessionRef.current?.wake(), []);
  useEffect(() => onWake(wakeSession), [wakeSession]);
  // And when a newcomer's first contact opens the gate that turned every sync away (firstContactGate.android.ts).
  useEffect(() => onGateOpen(wakeSession), [wakeSession]);
  // Whether the server answers, not just whether the phone has a network (decisions.md 166):
  // a VPN with no internet behind it says "connected". Back from quiet, sync at once.
  // Read again where Android sends no event (osNetwork.ts): back in front after another app, Sync now, and while offline.
  const network = useOsNetwork();
  const osOffline = saysOffline(network);
  const reach = useServerReach(osOffline, wakeSession);
  const { heard } = reach;

  // The organization stream changed someone's membership or a role: work
  // the server refused for want of one may be accepted now (NOT_MEMBER).
  useEffect(() => {
    if (membershipEpoch === 0) return;
    void sessionRef.current?.membershipChanged().catch((e: unknown) => noteExpected('membership change requeue', e));
  }, [membershipEpoch]);

  // A language that would not open (its store, its files) goes to the error boundary with its id,
  // rather than leaving every screen loading with nothing said (`open language`).
  const [openFailed, setOpenFailed] = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;
    let opened: OpenedLanguage | null = null;
    // The fold mutates in place, so copy the top level, but only when the
    // fold changed: identity is the revision (publishedState.ts).
    const copy = stateCopier();
    const publish = (session: LanguageSession) => {
      const next = copy(session.state, session.status.revision);
      if (next) setHeld({ of: languageId, state: next });
      const now = session.status;
      // Only a change in what is shown redraws the shell; the ticking part goes to its own store.
      setStatus((prev) => (slowSame(prev, now) ? prev : now));
      syncStatus.set({
        pending: now.pending, lastSync: now.lastSync, pendingUp: now.pendingUp, pendingDown: now.pendingDown, holding: now.holding,
        present: now.present, uploads: now.uploads, sent: now.sent,
        uploading: now.uploading, downloading: now.downloading, work: now.work,
        keptOffline: now.keptOffline, offlineSummary: now.offlineSummary
      });
    };
    // Another language opened (docs/decisions.md 37): nothing from the last
    // language may show under this one while it loads.
    setHeld(null);
    setStatus(NOTHING_YET);
    setFiles(null);
    syncStatus.set({ ...NO_LANGUAGE_STATUS });
    if (!openId) {
      const empty = emptyLanguageState();
      setHeld({ of: languageId, state: empty });
      setStatus({ ...NOTHING_YET, pulled: true, lines: languageLines(empty) });
      return;
    }
    (async () => {
      // Opened again until it opens: a failed open left the person on "Loading…" (2026-12-04).
      const language = await keepOpening(async () => {
        const platform = await appLanguagePlatform();
        return openLanguage({
          orgId, languageId, actorId,
          upMeter: upMeter.current, downMeter: downMeter.current,
          onAnswered: heard,
          // Held before the first state is published, as useOrg holds its session before subscribing: React draws that
          // state and runs the effects it starts in a microtask before this await resumes, and an effect that called
          // `nearby()` then found no session. The quiet room gave up and shared nothing for minutes (2026-12-03).
          onOpen: (session, files) => {
            sessionRef.current = session;
            filesRef.current = files;
            setFiles(files);
          },
          onChange: publish,
          onUrlReady: () => setUrlsReady((n) => n + 1)
        }, platform, () => cancelled);
      }, () => cancelled, (error) => { reportError('language: open', error); });
      if (!language) return;
      // Left before this await resumed: the cleanup had nothing to close.
      if (cancelled) { language.close(); return; }
      opened = language;
      // Finish any save a crash or kill interrupted; after the workers start, so the upload pass sees the recovered card.
      await recoverRecordings(language.session, language.files, { orgId, languageId, actorId }, appRecoveryEnv(), () => cancelled);
    })().catch((e: unknown) => {
      // Left meanwhile (a sign-out closing the store, another language): nothing waits on it.
      if (cancelled) { noteExpected('open language', e); return; }
      // Open already, it was finishing a save a crash cut short: the language stands.
      if (opened) { reportError('recording recovery', e); return; }
      reportError('open language', e);
      setOpenFailed(e instanceof Error ? e : new Error('open language failed'));
    });
    return () => {
      cancelled = true;
      opened?.close();
      sessionRef.current = null;
      filesRef.current = null;
    };
  }, [orgId, languageId, openId, actorId, syncStatus, heard]);

  // Sync now: the person says the phone is online, so the network state is read again too (osNetwork.ts).
  const sync = useCallback(() => { readOsNetworkAgain(); return sessionRef.current?.sync() ?? Promise.resolve({ more: false }); }, []);

  const append = useCallback(
    async <T extends EventType>(type: T, payload: EventPayloads[T], parentEventId?: string) => {
      await countTap(sessionRef.current?.append(type, payload, parentEventId));
    },
    []
  );

  const appendMany = useCallback(
    async <T extends EventType>(items: { type: T; payload: EventPayloads[T] }[]) => {
      await countTap(sessionRef.current?.appendMany(items));
    },
    []
  );

  const run = useCallback(async (specs: EventSpec[]) => {
    const session = sessionRef.current;
    if (specs.length === 0) return;
    // Nothing to write into yet: say so, rather than skip it and let the screen
    // say it was saved (REC-035). ctx.act shows it as "Not saved: …".
    if (!session) throw new CommandError(t('translate.languageLoading'));
    await countTap(session.run(specs));
  }, []);

  const keepOffline = useCallback(async (unitIds: string | readonly string[], keep: boolean) => {
    await sessionRef.current?.keepOffline(unitIds, keep);
  }, []);
  const offlineCost = useCallback(async (unitIds: readonly string[]) => (await sessionRef.current?.offlineCost(unitIds)) ?? null, []);
  const filesHere = useCallback(async (unitIds: readonly string[]) => (await sessionRef.current?.filesHere(unitIds)) ?? null, []);

  const space = useCallback(() => sessionRef.current?.space ?? null, []);

  // Stable, so the lost-files alert asks again only when what was lost changes.
  const lost = useCallback(async (hashes: readonly string[]): Promise<LostFilesView> =>
    sessionRef.current ? sessionRef.current.lost(hashes) : { safe: 0, unsent: 0, unitIds: [] }, []);
  const loadUnits = useCallback((unitIds: readonly string[]) => { void sessionRef.current?.loadUnits(unitIds); }, []);
  // A language with no stream yet (none opened) is empty and whole.
  const isLoaded = useCallback((unitId: string) => sessionRef.current?.isLoaded(unitId) ?? !openId, [openId]);
  const isFilled = useCallback((unitId: string) => sessionRef.current?.isFilled(unitId) ?? true, []);
  const withPassages = useCallback(async (unitIds: readonly string[]) => (sessionRef.current ? sessionRef.current.withPassages(unitIds) : null), []);
  const passagesLinkingTerm = useCallback(async (termId: string) => sessionRef.current?.passagesLinkingTerm(termId) ?? [], []);
  const passageOfTake = useCallback(async (takeId: string) => sessionRef.current?.passageOfTake(takeId) ?? null, []);
  const updatesFor = useCallback(async (who: string) => {
    const session = sessionRef.current;
    return session ? session.updatesFor(who) : coreUpdatesFor(emptyLanguageState(), who);
  }, []);
  const uriFor = useCallback((ref: BlobFile) => filesRef.current?.uriFor(ref) ?? null, []);
  const streamUri = useCallback((ref: BlobFile) => streamUrl(orgId, languageId, ref), [orgId, languageId]);
  const wholeUri = useCallback((ref: BlobFile) => wholeFileUri(orgId, languageId, ref), [orgId, languageId]);
  const rates = useCallback(() => ({ up: upMeter.current.perSecond(), down: downMeter.current.perSecond() }), []);
  const unsent = useCallback(() => sessionRef.current?.unsent() ?? Promise.resolve([]), []);
  const { keptUnits, scope } = status;
  // One object until something it shows changes.
  const blobs = useMemo(
    () => ({ uriFor, streamUri, wholeUri, store: files, keptUnits, keepOffline, offlineCost, filesHere, space, rates, unsent, scope, lost }),
    [uriFor, streamUri, wholeUri, files, keptUnits, keepOffline, offlineCost, filesHere, space, rates, unsent, scope, lost]
  );
  const triggerUpload = useCallback(() => sessionRef.current?.triggerUpload(), []);
  const restored = useCallback(async () => { await sessionRef.current?.restored(); }, []);
  const triggerDownload = useCallback(() => sessionRef.current?.triggerDownload(), []);
  const inspect = useCallback(() => sessionRef.current?.inspect() ?? Promise.resolve(null), []);
  const nearby = useCallback((): NearbyLanguage | null => {
    const session = sessionRef.current;
    return session ? { client: session.client, moves: session.nearbyMoves() } : null;
  }, []);
  const { tooOld, refused, refusedEvents, pulled, live, revision } = status;
  // Offline when the phone itself says it has no network, at once; when the server
  // stopped answering checks; or when it did not answer the last sync (decisions.md 166):
  // no screen offers or claims a transfer the device cannot make.
  const online = onlineNow({ osOffline, quiet: reach.quiet, synced: status.online });

  const { lines } = status;
  // A new object only when a count moves, not on every publish.
  const filled = status.fill?.filled;
  const total = status.fill?.total;
  const fill = useMemo(() => (filled === undefined || total === undefined ? null : { filled, total }), [filled, total]);
  // One object until something it shows changes, so `ctx` can be one too.
  const handle = useMemo(
    () => ({
      orgId, languageId, state, online, tooOld, refused, refusedEvents, pulled, live, revision, inspect, nearby, syncStatus, blobs,
      lines, loadUnits, isLoaded, isFilled, fill, withPassages, passagesLinkingTerm, passageOfTake, updatesFor, triggerUpload, restored, triggerDownload, append, appendMany, run, sync
    }),
    [orgId, languageId, state, online, tooOld, refused, refusedEvents, pulled, live, revision, inspect, nearby, syncStatus, blobs,
      lines, loadUnits, isLoaded, isFilled, fill, withPassages, passagesLinkingTerm, passageOfTake, updatesFor, triggerUpload, restored, triggerDownload, append, appendMany, run, sync]
  );
  // To the nearest error boundary, which says so with an id to read to support, rather than every screen loading for ever.
  if (openFailed) throw openFailed;
  return handle;
}

/** Whether nothing that changes slowly differs between two statuses (the ticking fields are not compared). */
function slowSame(a: LanguageStatus, b: LanguageStatus): boolean {
  return a.revision === b.revision && a.refusedEvents === b.refusedEvents && a.online === b.online && a.tooOld === b.tooOld
    && a.refused === b.refused && a.pulled === b.pulled && a.live === b.live && a.keptUnits === b.keptUnits
    && a.scope === b.scope && a.lines === b.lines
    && a.fill?.filled === b.fill?.filled && a.fill?.total === b.fill?.total;
}
