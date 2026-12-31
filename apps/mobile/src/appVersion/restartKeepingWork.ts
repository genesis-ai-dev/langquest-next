// The restart a tap on the update line asks for, on phones and in a browser (UpdateBanner.tsx, UpdateBanner.web.tsx).
import { flushDrafts } from '../drafts/flushDrafts';
import { isRecording } from '../recording/recorderState';
import { keepOpenPage } from '../shell/reopen';
import { waitForSaves } from '../storage/savesBeforeRestart';

/**
 * Write what is being typed and each tap's write, keep the page, then `restart`. The writes can take seconds
 * (`SAVE_WAIT_MS`), and a recording may start meanwhile, which the restart would cut off with nothing of it kept
 * (LAN-729): then nothing restarts, the update stays ready for a later tap, and this answers false.
 */
export async function restartKeepingWork(restart: () => void | Promise<void>): Promise<boolean> {
  await flushDrafts();
  await waitForSaves();
  if (isRecording()) return false;
  await keepOpenPage();
  // Keeping the page takes a moment too: nothing may come between this look and the restart.
  if (isRecording()) return false;
  await restart();
  return true;
}
