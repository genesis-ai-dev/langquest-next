import { File, FileMode, Paths } from 'expo-file-system';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { noteExpected } from '../diagnostics/report';
import { CODE_HEADER_BYTES, codeFileInProgress, codeFileSize, downloadShare, type CodeFileLook } from './updateDownloadModel';

const LOOK_EVERY_MS = 500;

/** The code file as it is on the disk now; null when it is not there yet, or too little of it to tell its size. */
function lookAt(path: string): CodeFileLook | null {
  const file = new File(Paths.document, path);
  if (!file.exists) return null;
  const read = file.open(FileMode.ReadOnly);
  try {
    const whole = codeFileSize(read.readBytesSync(CODE_HEADER_BYTES));
    return whole ? { here: file.size, whole } : null;
  } finally { read.close(); }
}

/**
 * The share of an over-the-air update that has come, 0 to 1, while it
 * downloads (updateDownloadModel.ts); null when the phone cannot know it:
 * before the file starts, when it cannot be read, or on an iPhone build from
 * before the patch that writes it.
 */
export function useUpdateDownload(downloading: boolean, manifest: unknown): number | null {
  const [share, setShare] = useState<number | null>(null);
  const path = downloading ? codeFileInProgress(manifest, Platform.OS) : null;
  useEffect(() => {
    if (!path) return;
    let first: CodeFileLook | null = null;
    const timer = setInterval(() => {
      try {
        const now = lookAt(path);
        first ??= now;
        const next = downloadShare(first, now);
        // Gone again once it is whole and moved into place: the last share stands until expo-updates says it is ready.
        if (next !== null) setShare(next);
      } catch (e) {
        // The line goes on without a number.
        clearInterval(timer);
        setShare(null);
        noteExpected('update download share', e);
      }
    }, LOOK_EVERY_MS);
    return () => { clearInterval(timer); setShare(null); };
  }, [path]);
  return share;
}
