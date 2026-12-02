import type { Ctx } from '../shell/ctx';
import type { ServerDownload } from './bookDownloadModel';

/**
 * The book download under way is a phone's to follow (bookDownload.native.ts, docs/book-download-plan.md): on the web a
 * download keeps its own progress bar, so nothing is kept here and every call does nothing.
 */

export interface EventualDownload {
  orgId: string;
  languageId: string;
  what: string;
  unitIds: readonly string[];
}

export interface BookDownloadState {
  server: ServerDownload | null;
  teammate: { orgId: string; languageId: string; what: string } | null;
  sheet: boolean;
  eventual: readonly EventualDownload[];
}

const NONE: BookDownloadState = { server: null, teammate: null, sheet: false, eventual: [] };

export function onBookDownload(_hear: () => void): () => void {
  return () => undefined;
}

export function bookDownloadState(): BookDownloadState {
  return NONE;
}

export function downloadRunning(): string | null {
  return null;
}

export function serverDownloadStart(_d: Omit<ServerDownload, 'phase' | 'at'>, _now: number): void {}

export function serverDownloadTick(_now: number, _o: { complete: boolean; online: boolean }): void {}

export function serverDownloadStop(): readonly string[] {
  return [];
}

export function serverDownloadDismiss(): void {}

export function downloadSheetOpen(_open: boolean): void {}

export function teammateDownloadIs(_t: BookDownloadState['teammate']): void {}

export function eventualAdd(_e: EventualDownload): void {}

export function eventualDrop(_gone: readonly EventualDownload[]): void {}

export function serverDownloadOf(_s: BookDownloadState, _orgId: string, _languageId: string, _what: string): ServerDownload | null {
  return null;
}

export function mayStartDownload(_ctx: Ctx, _what: string): boolean {
  return true;
}
