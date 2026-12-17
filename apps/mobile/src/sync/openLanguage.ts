import { LanguageSession, ensureDeviceId, type LanguageSessionOptions } from '@langquest-next/sync';
import type { BlobRef } from '@langquest-next/core';
import type { BlobStore } from './blobs';
import type { RateMeter } from './rate';
import type { TransferTimings } from '../diagnostics/diagnostics';
import { keepSaves } from '../storage/savesBeforeRestart';

/** What the phone brings to a language session: its store, files, transport and the app's own measuring. */
export interface LanguagePlatform {
  store: LanguageSessionOptions['store'];
  files: BlobStore;
  transport: LanguageSessionOptions['transport'];
  budget: LanguageSessionOptions['budget'];
  limits: LanguageSessionOptions['limits'];
  isDeferred: LanguageSessionOptions['isDeferred'];
  client: LanguageSessionOptions['client'];
  aroundSync: LanguageSessionOptions['aroundSync'];
  build: LanguageSessionOptions['build'];
  /** A random id; every install keeps one (decisions.md 104). */
  newId: () => string;
  /** The wire: send or fetch one file, reporting what it took. */
  send: (orgId: string, languageId: string, ref: BlobRef, files: BlobStore, timings: TransferTimings) => Promise<void>;
  fetch: (orgId: string, languageId: string, ref: BlobRef, files: BlobStore, timings: TransferTimings) => Promise<void>;
  /** Time one transfer and tally it for diagnostics. */
  timedTransfer: (dir: 'up' | 'down', where: { orgId: string; streamId: string }, run: (timings: TransferTimings) => Promise<number>) => Promise<unknown>;
  /** Report the device's upload backlog while the session lives; returns the stop. */
  registerProbe: (name: string, probe: () => ReturnType<LanguageSession['probe']>) => () => void;
  /** A sync has settled: a moment to send diagnostics. */
  settled: (files: BlobStore, blobsWanted: number) => void;
  /** Something the language opened without failed: report it (diagnostics.ts). */
  reportError: (where: string, error: unknown) => void;
  /** The client's nearby half (`nearbyClient`), which only the Android app gives (docs/nearby-sync-plan.md 5.12). */
  nearby?: (orgId: string, actorId: string) => Promise<NonNullable<LanguageSessionOptions['client']>['nearby']>;
  /** Teammates' files over a nearby link (`nearbyFiles`, a `fetchFile`, the hold choice), which only the Android app gives (5.6). */
  nearbyFiles?: (orgId: string, actorId: string, languageId: string, files: BlobStore) => Promise<Pick<LanguageSessionOptions, 'fetchFile' | 'nearbyFiles' | 'holdChoice' | 'mayUpload'>>;
}

export interface OpenLanguageInput {
  orgId: string;
  languageId: string;
  actorId: string;
  upMeter: RateMeter;
  downMeter: RateMeter;
  /** The server answered a sync (decisions.md 166). */
  onAnswered: (at: number) => void;
  /**
   * The session and its file store are open, before the first `onChange`. A caller that holds them
   * for its own calls has them before any state is published: React may draw that state, and run
   * the effects that make those calls, before `openLanguage` resolves (2026-12-03).
   */
  onOpen: (session: LanguageSession, files: BlobStore) => void;
  /** The session changed (and once it started): read `session.state` and `session.status`. */
  onChange: (session: LanguageSession) => void;
  /** A web recording's playable URL is ready. */
  onUrlReady: () => void;
}

export interface OpenedLanguage {
  session: LanguageSession;
  files: BlobStore;
  /** Stop the subscriptions and the session. */
  close: () => void;
}

/**
 * Open one language's stream on this device (decisions.md 37, 104): the
 * session with its transfers metered, then follow it. Plain code, so it is
 * tested without rendering; the `useLanguage` effect calls it and closes it.
 * Resolves to null when `isCancelled` turned true while it opened, with
 * nothing left running.
 */
export async function openLanguage(
  input: OpenLanguageInput,
  platform: LanguagePlatform,
  isCancelled: () => boolean = () => false
): Promise<OpenedLanguage | null> {
  const { orgId, languageId, actorId } = input;
  const { store, files } = platform;
  // One random id per install, persisted. Every device must differ or
  // clocks can tie and the fold becomes order-dependent.
  const deviceId = await ensureDeviceId(store, platform.newId);
  // i18n-ignore: the places named here are for diagnostics (`reportError`), never shown.
  const nearby = await withoutIfFailed(platform, 'nearby: language', () => platform.nearby?.(orgId, actorId));
  // Only with the client's nearby half: holdings live in its meta rows (i18n-ignore, as above).
  const nearbyFiles = nearby ? await withoutIfFailed(platform, 'nearby: language files', () => platform.nearbyFiles?.(orgId, actorId, languageId, files)) : undefined;
  const where = { orgId, streamId: languageId };
  const session = await LanguageSession.open({
    orgId, languageId, actorId, deviceId, store, files,
    transport: platform.transport,
    upload: (ref) => metered(platform, input.upMeter, files, ref, 'up', where, (timings) => platform.send(orgId, languageId, ref, files, timings)),
    download: (ref) => metered(platform, input.downMeter, files, ref, 'down', where, (timings) => platform.fetch(orgId, languageId, ref, files, timings)),
    budget: platform.budget,
    limits: platform.limits,
    // Recording comes first: transfers, and the whole-state clone a checkpoint takes, wait.
    isDeferred: platform.isDeferred,
    client: nearby ? { ...platform.client, nearby } : platform.client,
    ...nearbyFiles,
    aroundSync: platform.aroundSync,
    onAnswered: input.onAnswered,
    // Recordings and file verdicts stay on the phone; memory holds the passages on screen (decisions.md 143).
    keepOnDisk: true,
    build: platform.build,
    onSettled: ({ blobsWanted }) => platform.settled(files, blobsWanted)
  });
  if (isCancelled()) { session.close(); return null; }
  const stops: (() => void)[] = [];
  const close = () => { for (const stop of stops) stop(); session.close(); };
  try {
    // The app's own restarts wait for this language's writes, including those queued just before it closed (LAN-458).
    stops.push(keepSaves(session.client));
    input.onOpen(session, files);
    const publish = () => input.onChange(session);
    stops.push(session.subscribe(publish));
    // Uploads waiting and how long, for the device record (diagnostics.ts); gone with the session.
    stops.push(platform.registerProbe(`language:${orgId}/${languageId}`, () => session.probe()));
    // Web: a recording's playable URL is read from the browser's files on first ask; draw again once it is.
    stops.push(files.onUrlReady(input.onUrlReady));
    session.start();
    publish();
  } catch (error) {
    // The caller opens it again (`keepOpening`): this one must not go on syncing beside the next.
    close();
    throw error;
  }
  return { session, files, close };
}

/** How long to wait before the next try after `failures` failed opens: one second, doubling, at most thirty. */
export function reopenDelay(failures: number): number {
  return Math.min(1000 * 2 ** Math.max(0, failures - 1), 30_000);
}

/**
 * Open until it opens or the caller leaves (`isCancelled`), and null then. A failed open used to leave
 * the person on "Loading…" for good: nothing opened the language again, so a new phone never left
 * Sign In (2026-12-04). The first failure is reported; the next tries wait `reopenDelay`.
 */
export async function keepOpening<T>(
  open: () => Promise<T | null>,
  isCancelled: () => boolean,
  report: (error: unknown) => void,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
): Promise<T | null> {
  for (let failures = 1; ; failures += 1) {
    try {
      return await open();
    } catch (error) {
      if (isCancelled()) return null;
      if (failures === 1) report(error);
      await wait(reopenDelay(failures));
      if (isCancelled()) return null;
    }
  }
}

/**
 * Sharing nearby is extra: a language opens without it, as on an iPhone, rather than not at all. The marks'
 * table failing to open ("database is locked") left new phones on "Loading…" after signing in, on every
 * launch (2026-12-04). Reported, since it is a bug; the next open tries again.
 */
async function withoutIfFailed<T>(platform: Pick<LanguagePlatform, 'reportError'>, where: string, open: () => Promise<T> | undefined): Promise<T | undefined> {
  try {
    return await open();
  } catch (error) {
    platform.reportError(where, error);
    return undefined;
  }
}

/** Time one transfer, credit its bytes to the meter once it succeeds, and tally it for diagnostics either way. */
async function metered(
  platform: Pick<LanguagePlatform, 'timedTransfer'>,
  meter: RateMeter,
  store: BlobStore,
  ref: BlobRef,
  dir: 'up' | 'down',
  where: { orgId: string; streamId: string },
  run: (timings: TransferTimings) => Promise<void>
): Promise<void> {
  await platform.timedTransfer(dir, where, async (timings) => {
    await run(timings);
    const bytes = store.sizeOf(ref.hash) ?? 0;
    meter.add(bytes);
    return bytes;
  });
}
