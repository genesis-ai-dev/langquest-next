import fc from 'fast-check';
// @ts-expect-error CommonJS app config, read for its helper
import appConfig from '../app.config.js';
import { formatDayTime } from '../src/i18n/format';
import { runningBuildLines, storeVersionTime, updateFailureNote, updateStatus, type UpdateSignals } from '../src/appVersion/updateStatus';

const idle: UpdateSignals = {
  isChecking: false,
  isDownloading: false,
  isUpdatePending: false,
  isRestarting: false,
};

describe('update banner wording', () => {
  it('says nothing while merely checking, so launches are not noisy', () => {
    expect(updateStatus(idle)).toBeNull();
    expect(updateStatus({ ...idle, isChecking: true })).toBeNull();
  });

  it('offers the restart that is the only way a downloaded update takes effect', () => {
    const status = updateStatus({ ...idle, isUpdatePending: true });
    expect(status).toEqual({ kind: 'ready', text: 'Update ready — tap to restart', action: 'restart' });
  });

  it('reports download progress so a slow link looks like progress, not a hang', () => {
    expect(updateStatus({ ...idle, isDownloading: true, downloadShare: 0.423 })?.text)
      .toBe('Downloading update… 42%');
    expect(updateStatus({ ...idle, isDownloading: true })?.text).toBe('Downloading update…');
    expect(updateStatus({ ...idle, isDownloading: true, downloadShare: null })?.text).toBe('Downloading update…');
  });

  it('never says 100% while the update is not ready', () => {
    expect(updateStatus({ ...idle, isDownloading: true, downloadShare: 1 })?.text).toBe('Downloading update… 99%');
  });

  // Why: expo-updates' number counts files. 28 of an update's 29 were on the phone already, so the
  // line said 97% at once and stayed there while the whole 7 MB came.
  it("does not show expo-updates' own number, which counts files the phone already has", () => {
    const u = { ...idle, isDownloading: true, downloadProgress: 28 / 29 };
    expect(updateStatus(u)?.text).toBe('Downloading update…');
  });

  it('keeps the restart offer when a later check errors: the bundle is already here', () => {
    const status = updateStatus({ ...idle, isUpdatePending: true, checkError: new Error('offline') });
    expect(status?.action).toBe('restart');
  });

  // A failed check is almost always a phone offline, which Android words as
  // "Unable to resolve host u.expo.dev": nothing on screen for it, only
  // diagnostics (decisions.md 166).
  it('shows no banner for a check or download that failed', () => {
    for (const message of [
      'Failed to download remote update: Unable to resolve host "u.expo.dev": No address associated with hostname',
      'Network request failed',
      'bundle signature mismatch'
    ]) {
      expect(updateStatus({ ...idle, checkError: new Error(message) })).toBeNull();
      expect(updateStatus({ ...idle, downloadError: new Error(message) })).toBeNull();
    }
  });

  // Why: expo-updates' errors are plain `{ message }` objects, so every failure was counted as an
  // `object` with no code; a broken update that would not download was filed as a failed check; and
  // each change of expo-updates' state (a download's progress) counted the same failure again.
  describe('a failed check or download, as diagnostics count it', () => {
    const at = new Date('2026-12-04T10:00:00Z');
    const plain = (message: string) => ({ message }) as Error;

    it('says which it was, with a code from its words and never the words', () => {
      const check = updateFailureNote({ ...idle, lastCheckForUpdateTimeSinceRestart: at, checkError: plain('Failed to download manifest: Unable to resolve host "u.expo.dev"') });
      expect(check).toMatchObject({ where: 'update check', code: 'offline' });
      const download = updateFailureNote({ ...idle, lastCheckForUpdateTimeSinceRestart: at, checkError: plain('x'), downloadError: plain('Asset download failed with status 404') });
      expect(download).toMatchObject({ where: 'update download', code: 'notFound' });
      expect(updateFailureNote({ ...idle, downloadError: plain('Failed to download asset: server answered 503') })?.code).toBe('http5xx');
      expect(updateFailureNote({ ...idle, downloadError: plain('File hash mismatch for asset') })?.code).toBe('hash');
      expect(updateFailureNote({ ...idle, downloadError: plain('No space left on device') })?.code).toBe('disk');
      expect(updateFailureNote({ ...idle, checkError: plain('bundle signature mismatch') })?.code).toBe('other');
    });

    it('is the same failure when expo-updates hands it over again, and a new one at the next check', () => {
      const first = updateFailureNote({ ...idle, lastCheckForUpdateTimeSinceRestart: at, checkError: plain('Network request failed') });
      const again = updateFailureNote({ ...idle, lastCheckForUpdateTimeSinceRestart: new Date(at), isChecking: true, checkError: plain('Network request failed') });
      const next = updateFailureNote({ ...idle, lastCheckForUpdateTimeSinceRestart: new Date(at.getTime() + 60_000), checkError: plain('Network request failed') });
      expect(again?.key).toBe(first?.key);
      expect(next?.key).not.toBe(first?.key);
    });

    it('says nothing when nothing failed, or the update is already here', () => {
      expect(updateFailureNote(idle)).toBeNull();
      expect(updateFailureNote({ ...idle, isUpdatePending: true, downloadError: plain('x') })).toBeNull();
    });
  });

  it('names the store build and the update on top of it, each with its date, so a tester can say which code they are on', () => {
    const store = { version: '2026.1030.1319', build: '48' };
    const built = formatDayTime(new Date('2026-10-30T13:19:00Z'));
    const published = new Date('2026-11-12T16:05:00Z');
    const updateId = '4f2a1c9d-0000-0000-0000-000000000000';
    // The store build's own bundle: the date comes from its version, not the bundle.
    expect(runningBuildLines({ store, isEmbeddedLaunch: true, createdAt: published }))
      .toEqual([`store build 2026.1030.1319 (48) · ${built}`, 'no update']);
    expect(runningBuildLines({ store, isEmbeddedLaunch: false, updateId, createdAt: published }))
      .toEqual([`store build 2026.1030.1319 (48) · ${built}`, `update 4f2a1c9 · ${formatDayTime(published)}`]);
    // A build that is not a store build has no time in its version: running its own bundle, that is its time.
    const local = { version: '1.0.0', build: '4' };
    expect(runningBuildLines({ store: local, isEmbeddedLaunch: true, createdAt: published }))
      .toEqual([`store build 1.0.0 (4) · ${formatDayTime(published)}`, 'no update']);
    expect(runningBuildLines({ store: local, isEmbeddedLaunch: false, updateId, createdAt: published })[0]).toBe('store build 1.0.0 (4)');
    // A browser has no store build.
    expect(runningBuildLines({ isEmbeddedLaunch: false })).toEqual(['update unknown']);
  });

  it('reads the time of the merge back from a store version (app.config.js)', () => {
    expect(storeVersionTime('2026.1022.1830')).toEqual(new Date('2026-10-22T18:30:00Z'));
    expect(storeVersionTime('2027.105.5')).toEqual(new Date('2027-01-05T00:05:00Z'));
    for (const v of ['1.0.0', '2026.1022', '2026.1340.1830', '2026.1022.2575', '2026.0230.1200', '2026.1022.1830.1', '']) {
      expect(storeVersionTime(v)).toBeNull();
    }
    fc.assert(fc.property(fc.integer({ min: Date.UTC(2025, 0, 1), max: Date.UTC(2100, 0, 1) }), (ms) => {
      const minute = new Date(ms - (ms % 60_000));
      expect(storeVersionTime(appConfig.storeVersion(minute.toISOString()))).toEqual(minute);
    }));
  });
});
