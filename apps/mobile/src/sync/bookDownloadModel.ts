import { countTogether, type ContentTypeId } from '@langquest-next/core';
import type { KeptOffline, Material } from './offlineText';

/**
 * A book's download as one thing the person can watch and that ends with a result (docs/book-download-plan.md, Carl,
 * 2026-12-01): from the server, or from a teammate's phone nearby (nearby/nearbySaveModel.ts holds that one's phases).
 * Pure: the store (bookDownload.ts) keeps the one under way, and the download sheet (DownloadSheet.tsx) draws what this
 * says. A download opens its sheet only when something can deliver now; offline with nobody to deliver, the book is
 * kept "Get when possible" and says when it finished.
 */

/** How long a result stays on the book's line before it goes by itself, as a save's does. */
export const DOWNLOAD_SHOWN_MS = 10 * 60_000;

/** A download from the server: `moving` while connected, `dropped` once the connection went, `done` once all that can come is here. */
type ServerDownloadPhase = 'moving' | 'dropped' | 'done';

export interface ServerDownload {
  orgId: string;
  languageId: string;
  /** What is being downloaded, as the Map names it: a book's name. */
  what: string;
  unitIds: readonly string[];
  /** The passages this download kept that were not kept before: Stop lets these go again. */
  added: readonly string[];
  phase: ServerDownloadPhase;
  /** When the phase began. */
  at: number;
}

/**
 * As time passes and the counts move: done once every file that can come is here, whatever brought it; dropped when the
 * connection goes before then, and moving again when it comes back (the passages stay kept, so it goes on by itself).
 * Null once a result has been shown long enough.
 */
export function serverDownloadNow(d: ServerDownload, now: number, o: { complete: boolean; online: boolean }): ServerDownload | null {
  if (d.phase !== 'done' && o.complete) return { ...d, phase: 'done', at: now };
  if (d.phase === 'moving' && !o.online) return { ...d, phase: 'dropped', at: now };
  if (d.phase === 'dropped' && o.online) return { ...d, phase: 'moving', at: now };
  if (d.phase === 'done' && now - d.at >= DOWNLOAD_SHOWN_MS) return null;
  return d;
}

export const serverDownloadRuns = (d: ServerDownload | null): boolean => !!d && d.phase !== 'done';

/** Here of all, of one part. */
export interface PartCount { here: number; total: number }

/**
 * How much of each part is here, for the sheet: the team's recordings and each type of the download's list, as the
 * sheet that asked showed them (docs/decisions/2026-12-16-a-downloads-sheet-counts-by-the-lists-types.md), counted in
 * files: a Bible's text by book (a library Bible's) or by chapter (Bible Brain's), a Bible's audio by chapter.
 */
export interface DownloadParts {
  recordings: PartCount;
  types: Record<ContentTypeId, PartCount>;
  /**
   * Files that cannot come to this phone now, and are left out of the totals: study files their source refused, and
   * reference audio and Bible text that cannot be downloaded now (offline Bible Brain's, a failed link) or reference
   * audio that has no room kept for it. Each passage names its own.
   */
  cannot: number;
  /**
   * Recordings the phone that made them has not uploaded, so no server can bring them (decision 61): left out of the
   * totals too. The sheet counted them among those to come, so it stopped short of its total while the book's bar was full.
   */
  notUploaded: number;
  /**
   * The passages ready, of all: each by its own count, which waits until its study guide, reference audio and Bible
   * text are worked out (decisions.md 166). Done is every passage ready, never only the files counted so far: a book
   * just kept counted 0 of 0 files, and was called done before its guides were looked up (the emulator, 2026-12-01).
   */
  ready: number;
  count: number;
}

/**
 * The parts of these passages, a file that several of them share counted once: their recordings from the language's own
 * counts, their reference material as `materialOf` counts it (offlineText.ts). 'checking' while a passage just kept is
 * not counted yet.
 */
export function downloadPartsOf(unitIds: readonly string[], counted: ReadonlyMap<string, KeptOffline>, materialOf: (unitIds: readonly string[]) => Material): DownloadParts | 'checking' {
  const units: KeptOffline[] = [];
  for (const unitId of unitIds) {
    const u = counted.get(unitId);
    if (!u?.reason) return 'checking';
    units.push(u);
  }
  const audio = countTogether(units);
  const { study, reference, text, cannot } = materialOf(unitIds);
  return {
    recordings: { here: audio.here, total: audio.here + audio.toFetch },
    types: { 'bible-text': text, 'bible-audio': reference, guides: study.guides, helps: study.helps, videos: study.videos },
    cannot, notUploaded: audio.notSent, ready: units.filter((u) => u.ready).length, count: unitIds.length
  };
}

/** All of the parts together: the sheet's large count and bar, and the book's own bar (offlineModel.ts `groupProgress`). */
export function partsTotal(p: DownloadParts): PartCount {
  const all = { ...p.recordings };
  for (const c of Object.values(p.types)) { all.here += c.here; all.total += c.total; }
  return all;
}

/** Every passage is ready: every file that can come is here, and each passage's guide and reference audio are worked out. */
export const partsComplete = (p: DownloadParts | 'checking'): boolean => p !== 'checking' && p.ready >= p.count;

/** A download's phase, whatever its source: a teammate's (`NearbySavePhase`) or the server's, with `dropped` the server's own. */
type DownloadPhase = 'waiting' | 'moving' | 'done' | 'partial' | 'gone' | 'dropped' | 'noRoom';

/** The buttons a download's sheet offers, in order: under way it can be hidden or stopped; ended, closed, or continued where trying again can help. */
type DownloadButton = 'hide' | 'stop' | 'continue' | 'done';

/** What a download's sheet says, by its phase: whether it is under way, its colour, and its buttons. The words are its source's. */
export interface DownloadState {
  phase: DownloadPhase;
  /** Waiting or moving: files may still come, and Stop is offered. */
  running: boolean;
  tone: 'moving' | 'done' | 'amber';
  buttons: readonly DownloadButton[];
}

export function downloadStateOf(phase: DownloadPhase): DownloadState {
  switch (phase) {
    case 'waiting': case 'moving':
      return { phase, running: true, tone: 'moving', buttons: ['hide', 'stop'] };
    case 'done':
      return { phase, running: false, tone: 'done', buttons: ['done'] };
    case 'gone': case 'noRoom':
      // Bringing the phones together, or freeing room, is something the person can do now, and then go on.
      return { phase, running: false, tone: 'amber', buttons: ['continue', 'done'] };
    case 'partial': case 'dropped':
      // What is left comes by itself: from another teammate or online, or once connected again.
      return { phase, running: false, tone: 'amber', buttons: ['done'] };
  }
}

/** A server download's words, by phase: catalog keys of a title and a line under it, with `{{what}}`, `{{here}}` and `{{total}}`. */
export const SERVER_DOWNLOAD_WORDS = {
  moving: { title: 'offline.bookDownload.movingTitle', sub: 'offline.stayConnected' },
  dropped: { title: 'offline.bookDownload.droppedTitle', sub: 'offline.bookDownload.droppedSub' },
  done: { title: 'offline.bookDownload.doneTitle', sub: null }
} as const satisfies Record<ServerDownloadPhase, { title: string; sub: string | null }>;

/**
 * Why a book's kept passages still wait offline, for its line (docs/book-download-plan.md, section 4): files coming from
 * a teammate's phone now, a teammate in range whose phone has none of them, one in range whose phone has not said what it
 * holds (`unsaid`, 2026-12-29), or nobody in range. Each with the count.
 */
export type WaitReason = { t: 'coming'; name: string } | { t: 'near'; name: string } | { t: 'unsaid'; name: string } | { t: 'nobody' };
