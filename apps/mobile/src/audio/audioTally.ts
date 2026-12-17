// Recording and playback counts for field diagnostics (docs/diagnostics.md):
// the hourly `audio` tally, per language. Counts and how long plays waited
// for sound only; which passage, whose voice and what was said are never
// part of it (decisions.md 39).
import type { AudioCounter, AudioWaitParts } from '@langquest-next/sync';
import { diagnostics } from '../diagnostics/diagnostics';
import { noteExpected } from '../diagnostics/report';
import { PlaybackError, playerErrorCode, type PlayerErrorCode } from './playerErrorModel';

/** The language a take or a player belongs to; its stream is the language's own (decision 63). */
export interface AudioLanguage {
  orgId: string;
  languageId: string;
}

/**
 * Add to a counter on the open language's tally. Without a language (no
 * organization open yet, a recorder not tied to one) the count still goes
 * on a tally of its own, with no ids rather than made-up ones.
 */
export function countAudio(language: AudioLanguage | null | undefined, counter: AudioCounter, by = 1): void {
  diagnostics.audio(whereOf(language), counter, by);
}

/** A play reached sound `ms` after its tap (decision 182, amended 2026-11-04), and where the time went (playWait.ts): on the open language's tally. */
export function countWait(language: AudioLanguage | null | undefined, ms: number, parts?: AudioWaitParts): void {
  diagnostics.audioWait(whereOf(language), ms, parts);
}

/**
 * A player's status said it could not play: `playFail` on the language's
 * tally, and its cause (playerErrorModel.ts) noted under `where` on the
 * `expected` tally, so the failures can be told apart.
 */
export function countLoadFail(language: AudioLanguage | null | undefined, where: string, status: { error: string | null; errorCode?: PlayerErrorCode }): void {
  countAudio(language, 'playFail');
  const code = playerErrorCode(status);
  noteExpected(where, new PlaybackError(code), code);
}

/** A browser would not start a play without a tap (it waits for one): noted under `where`, and not a failure to play. */
export function noteRefused(where: string): void {
  noteExpected(where, new PlaybackError('refused'), 'refused');
}

function whereOf(language: AudioLanguage | null | undefined): { orgId?: string; streamId?: string } {
  return language?.orgId ? { orgId: language.orgId, ...(language.languageId ? { streamId: language.languageId } : {}) } : {};
}
