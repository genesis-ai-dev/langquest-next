import { useEffect, useState } from 'react';

/**
 * Whole seconds since the recording began, for the time under a note's
 * button; 0 as each one starts. Read off the clock, not counted: a phone
 * that was busy for a while shows the right time at its next tick.
 */
export function useRecordingSeconds(recording: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!recording) return;
    const began = Date.now();
    setSeconds(0);
    const timer = setInterval(() => setSeconds(Math.round((Date.now() - began) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [recording]);
  return seconds;
}
