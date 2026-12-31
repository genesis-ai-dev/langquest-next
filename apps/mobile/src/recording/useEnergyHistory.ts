// The recorder's live level meter.
import { useEffect, useInsertionEffect, useRef, useState } from 'react';
import MicrophoneEnergy from '../../modules/microphone-energy';
import { framePublishDue } from './livePartsModel';

/**
 * Live meter history for one small component. The native energy stream
 * (about 20 events a second) lands here and nowhere else, so the screen
 * around the meter does not re-render per frame; `captured` is the only
 * input from outside and it changes rarely.
 */
export function useEnergyHistory(captured: boolean, bars = 60) {
  const [history, setHistory] = useState<{ energy: number; captured: boolean }[]>(
    () => Array.from({ length: bars }, () => ({ energy: 0, captured: false }))
  );
  const capturedRef = useRef(captured);
  useInsertionEffect(() => { capturedRef.current = captured; });
  useEffect(() => {
    // Every event is kept, but the meter is told at about ten a second (the same pace as the waveform).
    let heard = Array.from({ length: bars }, () => ({ energy: 0, captured: false }));
    let shownAt: number | null = null;
    const sub = MicrophoneEnergy.addListener('onEnergyResult', (e) => {
      heard = [...heard.slice(1), { energy: e.energy, captured: capturedRef.current }];
      if (!framePublishDue(shownAt, e.timestamp)) return;
      shownAt = e.timestamp;
      setHistory(heard);
    });
    return () => sub.remove();
  }, [bars]);
  return history;
}
