import { useCallback, useRef, useState } from 'react';
import { reportError } from '../diagnostics/report';
import { useKeepAwake } from '../ui/useKeepAwake';
import { BackupStopped } from './backupModel';

/**
 * One piece of backup work at a time, for the Backup fold and its sheets: which button started it,
 * so that button says so and a second tap does nothing; a Cancel, which takes hold between two
 * chunks; how far it is; and the screen kept awake, since a phone that sleeps stops writing.
 */
export function useBackupWork<K extends string>() {
  const [busy, setBusy] = useState<K | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // How far the phone is with stretching the password (seconds on a slow phone), a percent at a time.
  const [sealing, setSealing] = useState<number | null>(null);
  const going = useRef(false);
  const stop = useRef(false);
  // Which filling of the bar is the last: one left behind (a password typed anew, the sheet closed) no longer moves it.
  const filling = useRef(0);
  useKeepAwake('backup', busy !== null);

  const stopped = useCallback(() => stop.current, []);
  const cancel = useCallback(() => { stop.current = true; setCancelling(true); }, []);
  const clear = useCallback(() => { filling.current += 1; setProgress(null); setSealing(null); }, []);
  const moved = useCallback((done: number, total: number) => setProgress({ done, total }), []);
  /** Hears how far scrypt is, fills the bar with it, and stops it when the person pressed Cancel. */
  const fillsBar = useCallback(() => {
    const mine = ++filling.current;
    let shown = 0;
    setSealing(null);
    return (done: number) => {
      if (filling.current !== mine) return;
      if (stop.current) throw new BackupStopped();
      const percent = Math.floor(done * 100);
      if (percent > shown) { shown = percent; setSealing(percent); }
    };
  }, []);
  /** `failed` is told of anything thrown: `BackupStopped` when the person pressed Cancel. */
  const run = useCallback((key: K, fn: () => Promise<void>, failed: (e: unknown) => void) => () => {
    if (going.current) return;
    going.current = true;
    stop.current = false;
    setCancelling(false);
    setBusy(key);
    void fn().catch((e: unknown) => {
      if (!(e instanceof BackupStopped)) reportError('backup', e);
      failed(e);
    }).finally(() => { going.current = false; setBusy(null); setCancelling(false); });
  }, []);
  return { busy, run, cancel, cancelling, stopped, progress, moved, sealing, fillsBar, clear };
}

export type BackupWork = ReturnType<typeof useBackupWork>;
