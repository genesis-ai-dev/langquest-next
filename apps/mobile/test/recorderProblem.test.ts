// Why: an audio session another app or a call took (iOS `!pri`, a browser's
// AbortError) was reported as a recorder fault with an id and counted as a
// failed start, so the watch for user issues saw faults no fix could remove.
// It is expected now, as a refused microphone is: noted, and counted as
// `interrupted` (src/recording/recorderState.ts `recorderProblem`).
import { describe, expect, it, vi } from 'vitest';
import { t } from '../src/i18n';
import { recorderProblem } from '../src/recording/recorderState';

const calls: string[] = [];
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('../src/diagnostics/report', () => ({
  reportError: (where: string, _e: unknown, _fatal: boolean, code?: string) => { calls.push(`error ${where} ${code}`); return 'E-TEST01'; },
  noteExpected: (where: string, _e: unknown, code?: string) => { calls.push(`expected ${where} ${code}`); }
}));
vi.mock('../src/audio/audioTally', () => ({ countAudio: (_l: unknown, counter: string) => { calls.push(`count ${counter}`); } }));

const native = (message: string) => new Error(message);

describe('what recording failing says and records', () => {
  it('an interrupted audio session is noted and counted as interrupted, not reported as a fault', () => {
    calls.length = 0;
    const said = recorderProblem('start', native('Failed to start: (OSStatus error 561017449.)'), 'startFail', null);
    expect(said).toBe(t('common.tryAgain'));
    expect(calls).toEqual(['count interrupted', 'expected recorder:start interrupted']);
  });

  it('a refused microphone is still said in words and noted', () => {
    calls.length = 0;
    const said = recorderProblem('start', native('Microphone permission not granted'), 'startFail', null);
    expect(said).toBe(t('recording.recorder.micOff'));
    expect(calls).toEqual(['count micRefused', 'expected recorder:start perm']);
  });

  it('a full phone is said in words, and still reported', () => {
    calls.length = 0;
    const said = recorderProblem('native', native('Could not save recording (chunk_1.wav): write failed: ENOSPC (No space left on device)'), 'native', null);
    expect(said).toBe(t('offline.group.noRoom'));
    expect(calls).toEqual(['count saveFail', 'error recorder:native nospace']);
  });

  it('anything else is a fault with its code and an id', () => {
    calls.length = 0;
    const said = recorderProblem('start', native('Failed to start'), 'startFail', null);
    expect(said).toBe(t('common.somethingWentWrong', { code: 'E-TEST01' }));
    expect(calls).toEqual(['count startFail', 'error recorder:start engine']);
  });
});
