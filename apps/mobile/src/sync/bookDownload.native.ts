import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import { serverDownloadNow, serverDownloadRuns, type ServerDownload } from './bookDownloadModel';

/**
 * The book download under way, for its sheet and its book's line (docs/book-download-plan.md, Carl, 2026-12-01): one at
 * a time, as a save from a teammate's phone is. This store keeps a download from the server; a save from a teammate's
 * phone is the nearby save store's (nearby/nearbySave.native.ts), which says here which book it is saving, so neither
 * starts while the other runs. It also keeps the books kept "Get when possible", offline with nobody to deliver them, so
 * the app can say once when each finished. Nothing here outlives the app: a download cut by a restart has kept its
 * passages, which come as any kept passage's files do.
 */

/** A book kept offline with nothing to deliver it then: said once when every file that can come is here. */
export interface EventualDownload {
  orgId: string;
  languageId: string;
  what: string;
  unitIds: readonly string[];
}

export interface BookDownloadState {
  server: ServerDownload | null;
  /** The book a save from a teammate's phone is saving now, as the nearby store says it; null when none runs. */
  teammate: { orgId: string; languageId: string; what: string } | null;
  /** The sheet of the download under way, or just ended, is open. */
  sheet: boolean;
  eventual: readonly EventualDownload[];
}

const START: BookDownloadState = { server: null, teammate: null, sheet: false, eventual: [] };
let state: BookDownloadState = START;
const listeners = new Set<() => void>();

function set(next: BookDownloadState): void {
  if (next === state) return;
  state = next;
  for (const hear of [...listeners]) hear();
}

export function onBookDownload(hear: () => void): () => void {
  listeners.add(hear);
  return () => { listeners.delete(hear); };
}

export function bookDownloadState(): BookDownloadState {
  return state;
}

/** What runs now, by its book's name, where a new download must wait for it: a server download or a teammate's save. */
export function downloadRunning(): string | null {
  if (serverDownloadRuns(state.server)) return state.server!.what;
  return state.teammate?.what ?? null;
}

/** A download from the server began: its sheet opens. The caller has kept the passages. */
export function serverDownloadStart(d: Omit<ServerDownload, 'phase' | 'at'>, now: number): void {
  set({ ...state, server: { ...d, phase: 'moving', at: now }, sheet: true });
}

/** The counts or the connection moved, or time passed: the server download's phase follows (`serverDownloadNow`). */
export function serverDownloadTick(now: number, o: { complete: boolean; online: boolean }): void {
  const { server } = state;
  if (!server) return;
  const next = serverDownloadNow(server, now, o);
  if (next !== server) set({ ...state, server: next, ...(next ? {} : { sheet: false }) });
}

/** Stop: the download goes. Answers the passages it kept, which the caller lets go. */
export function serverDownloadStop(): readonly string[] {
  const { server } = state;
  if (!server) return [];
  set({ ...state, server: null, sheet: false });
  return serverDownloadRuns(server) ? server.added : [];
}

/** A result read: it goes, with its sheet. */
export function serverDownloadDismiss(): void {
  if (state.server && !serverDownloadRuns(state.server)) set({ ...state, server: null, sheet: false });
}

/** Open or hide the sheet of the download under way. Hide never stops it. */
export function downloadSheetOpen(open: boolean): void {
  if (state.sheet !== open) set({ ...state, sheet: open });
}

/** The nearby save store says which book a teammate's phone is saving now, or none. */
export function teammateDownloadIs(t: BookDownloadState['teammate']): void {
  const same = t === state.teammate || (!!t && !!state.teammate && t.orgId === state.teammate.orgId && t.languageId === state.teammate.languageId && t.what === state.teammate.what);
  if (!same) set({ ...state, teammate: t });
}

/** A book kept "Get when possible": said once when it finished. The same book again replaces it. */
export function eventualAdd(e: EventualDownload): void {
  const others = state.eventual.filter((x) => !(x.orgId === e.orgId && x.languageId === e.languageId && x.what === e.what));
  set({ ...state, eventual: [...others, e] });
}

/** These are said, or let go: they go. */
export function eventualDrop(gone: readonly EventualDownload[]): void {
  if (gone.length === 0) return;
  const drop = new Set(gone);
  set({ ...state, eventual: state.eventual.filter((e) => !drop.has(e)) });
}

/** The server download of this book, in the open language, or null. */
export function serverDownloadOf(s: BookDownloadState, orgId: string, languageId: string, what: string): ServerDownload | null {
  const d = s.server;
  return d && d.orgId === orgId && d.languageId === languageId && d.what === what ? d : null;
}

/**
 * Before a download starts: another book's, under way, makes this one wait, said in a toast (Carl's answer, 2026-12-01:
 * one download at a time). True when it may start.
 */
export function mayStartDownload(ctx: Ctx, what: string): boolean {
  const running = downloadRunning();
  if (!running || running === what) return true;
  ctx.toast(t('offline.bookDownload.oneAtATime', { what: running }));
  return false;
}
