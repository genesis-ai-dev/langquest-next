// Where a guide's audio or picture plays from (study@2): a file in the blob
// store by SHA-256, kept on the device like a recording so it works offline,
// or a URL elsewhere (FIA's). A file not on the device yet is fetched once
// from the organization's guide files (`<org>/_org/<hash>.<ext>`, where the
// guide editor puts them, and where the Worker finds LangQuest's copy of
// FIA's). The URL stands in only once that fetch failed: FIA moves its files
// when it publishes a new version, so its address may be gone while our copy
// is not (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md).
import { transferFailureCode } from '@langquest-next/sync';
import { useEffect, useState } from 'react';
import { getBlobStore, type BlobStore } from '../sync/blobs';
import { isStoredFormat, type StoredFile } from '../storage/storedFile';
import { noteExpected } from '../diagnostics/report';
import { fetchGuideFile, GuideFileHeld } from './guideFileFetch';
import type { StudyFile } from './guides';

/** The blob store's name for a guide file, or null when its format is not one the store keeps. */
function storedFileOf(file: StudyFile | undefined): StoredFile | null {
  return file && isStoredFormat(file.format) ? { hash: file.hash, format: file.format } : null;
}

/**
 * The URI to play or show: the stored file when it is on the device (asking
 * the server for it once), else the URL once that fetch failed. `waiting`
 * while a stored file is being read or fetched; `failed` when that fetch
 * failed (offline) and there is no URL either. `fetch` false: only a copy
 * already on the device, and the URL does not stand in for one that is not
 * (a key word's recording before its first tap, useKeyWordAudio.ts).
 */
export function useStudyFileUri(orgId: string | null | undefined, file: StudyFile | undefined, url: string | undefined, opts: { fetch?: boolean; streamId?: string | undefined } = {}): { uri: string | undefined; waiting: boolean; failed: boolean } {
  const ref = storedFileOf(file);
  const fetching = opts.fetch ?? true;
  const [store, setStore] = useState<BlobStore | null>(null);
  const [, bump] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!ref) return;
    let live = true;
    let off: (() => void)[] = [];
    void getBlobStore().then((s) => {
      if (!live) return;
      setStore(s);
      const redraw = () => bump((n) => n + 1);
      // Its own file, not every one that lands in a download.
      let here = s.has(ref.hash);
      off = [s.onChange(() => { if (s.has(ref.hash) !== here) { here = !here; redraw(); } }), s.onUrlReady(redraw)];
    }).catch((e: unknown) => {
      noteExpected('guide file: store', e);
      // No store to read or fetch into: the URL stands in.
      if (live) setFailed(true);
    });
    return () => { live = false; off.forEach((f) => f()); };
  }, [ref?.hash]); // eslint-disable-line react-hooks/exhaustive-deps -- keyed by the file's hash: a new ref for the same file does not listen again

  useEffect(() => {
    if (!store) return;
    setFailed(false);
    if (!fetching || !ref || store.has(ref.hash) || !orgId) return;
    let live = true;
    fetchGuideFile(orgId, ref, store, opts.streamId).catch((e: unknown) => {
      // Offline, or a file another organization keeps: the URL (or a stand-in) is shown instead.
      // One held back after a failure was noted when it failed, not again by every screen showing it.
      if (!(e instanceof GuideFileHeld)) noteExpected('guide file: fetch', e, transferFailureCode(e));
      if (live) setFailed(true);
    });
    return () => { live = false; };
  }, [store, ref?.hash, orgId, fetching, opts.streamId]); // eslint-disable-line react-hooks/exhaustive-deps -- keyed by the file's hash: a new ref for the same file does not fetch again

  if (!ref) return { uri: url, waiting: false, failed: false };
  const local = store?.has(ref.hash) ? store.uriFor(ref) : null;
  if (local) return { uri: local, waiting: false, failed: false };
  if (!fetching) return { uri: undefined, waiting: false, failed: false };
  // Our copy is coming: the URL waits until it cannot.
  if (orgId && !failed) return { uri: undefined, waiting: true, failed: false };
  return { uri: url, waiting: false, failed: !url && failed };
}
