// How long the speaker in a video is heard: until the finger stops the
// recording, as a person stops talking when they tap Stop, not until the
// recording they read from ends. "How LangQuest works" stops 15 seconds into a
// reading of 63, and the rest of it played on under the next ten lines
// (Caleb, 2026-12-30).
import type { Step } from './tutorial';

/** What the speaker said into the microphone: when they started, and when the finger stopped the recording, on the film's clock. */
export interface Spoken { t: number; file: string; stopped?: number }

/** The step that stops the recording: it waits on the speech, then taps. */
export const stopsSpeech = (step: Pick<Step, 'atSpeech' | 'tap'>): boolean => step.atSpeech !== undefined && step.tap === true;

/** How many seconds of the recording are heard. */
export const heardSeconds = (spoken: Spoken, recording: number): number =>
  spoken.stopped === undefined ? recording : Math.min(recording, Math.max(0, spoken.stopped - spoken.t));

/** The steps (counted from 1) that start the speaker with no later step that stops them: they would talk on over the rest of the video. */
export function neverStopped(steps: readonly Pick<Step, 'atSpeech' | 'tap' | 'speak'>[]): number[] {
  return steps.flatMap((step, i) => {
    if (step.speak === undefined) return [];
    const after = steps.slice(i + 1);
    const next = after.findIndex((s) => s.speak !== undefined);
    return (next < 0 ? after : after.slice(0, next)).some(stopsSpeech) ? [] : [i + 1];
  });
}
