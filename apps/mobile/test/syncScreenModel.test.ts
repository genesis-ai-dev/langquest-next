import { downloadsNow } from '../src/sync/syncStanding';
import { t } from '../src/i18n';
import { syncSummary } from '../src/account/model';
import { offlineCount } from '../src/account/meModel';
import { comingLine, foldsOpenAtFirst, installBlock, joined, meSyncLine, readyLine, refusedLine, refusedRows, stripLink, uploadsLine } from '../src/sync/syncScreenModel';

/**
 * Sync and offline (docs/decisions/2026-11-18-sync-and-offline-one-screen.md). Why these tests: the
 * screen starts with its lists folded, so each fold's one line is all a person reads; it must say
 * what needs doing (amber, red) and never claim more than the device knows offline. The strip
 * draws the same standing the status word says, and Me's row says first what needs noticing.
 */

describe('the strip', () => {
  it('draws the standing: solid while live, dashed while polling or too old, broken while nothing reaches the server, an alert where it refuses', () => {
    expect(stripLink('live')).toBe('live');
    expect(stripLink('checking')).toBe('checking');
    expect(stripLink('tooOld')).toBe('checking');
    expect(stripLink('offline')).toBe('offline');
    // A sign-in waiting to be renewed sends nothing either: the line is broken, as offline.
    expect(stripLink('signIn')).toBe('offline');
    expect(stripLink('refused')).toBe('refused');
  });
});

describe('each fold\'s line', () => {
  it('says what waits to upload, amber only while it cannot go', () => {
    const waiting = { waiting: true, title: '3 passages waiting to upload', sub: 'Saved on this device' };
    expect(uploadsLine(waiting, false)).toEqual({ line: joined(waiting.title, waiting.sub), tone: null });
    expect(uploadsLine(waiting, true).tone).toBe('amber');
    expect(uploadsLine({ waiting: false, title: t('uploads.allUploaded'), sub: null }, true)).toEqual({ line: t('uploads.allUploaded'), tone: null });
  });

  it('says how fast uploads go, only while something waits', () => {
    expect(uploadsLine({ waiting: true, title: '3 passages waiting to upload', sub: t('uploads.uploading') }, false, '120 KB/s').line).toBe('3 passages waiting to upload · Uploading · 120 KB/s');
    expect(uploadsLine({ waiting: false, title: t('uploads.allUploaded'), sub: null }, false, '120 KB/s').line).toBe(t('uploads.allUploaded'));
  });

  it('says what is still coming down, and nothing where this device knows of nothing: offline that is not "Up to date" (decision 166)', () => {
    expect(comingLine({ recordings: 0, files: 0 }, null)).toBeNull();
    expect(comingLine({ recordings: 4, files: 4 }, null)).toBe('4 recordings to receive');
    expect(comingLine({ recordings: 12, files: 12 }, '120 KB/s')).toBe('12 recordings to receive · 120 KB/s');
  });

  it("counts a kept passage's study files and reference audio coming down, not only its recordings (Caleb, 2026-12-03)", () => {
    // Asked to record a passage: its recordings came in seconds, and its study files and Bible audio kept coming.
    const down = downloadsNow({ pendingDown: 0, recordingsMoving: false, study: 13, reference: 2 });
    expect(down).toEqual({ recordings: 0, files: 15, moving: true });
    expect(comingLine(down, null)).toBe('15 files to receive');
    expect(comingLine(downloadsNow({ pendingDown: 1, recordingsMoving: true, study: 0, reference: 0 }), null)).toBe('1 recording to receive');
    expect(comingLine(downloadsNow({ pendingDown: 0, recordingsMoving: false, study: 1, reference: 0 }), null)).toBe('1 file to receive');
    expect(downloadsNow({ pendingDown: 3, recordingsMoving: true, study: 2, reference: 0 })).toEqual({ recordings: 3, files: 5, moving: true });
    // Recordings known to be missing while nothing is fetched (offline): counted, and no package moves.
    expect(downloadsNow({ pendingDown: 3, recordingsMoving: false, study: 0, reference: 0 })).toEqual({ recordings: 3, files: 3, moving: false });
    expect(downloadsNow({ pendingDown: 0, recordingsMoving: false, study: 0, reference: 0 })).toEqual({ recordings: 0, files: 0, moving: false });
  });

  it('packs for a trip: passages and, for someone who can let a new person in, the install file; amber while either still needs doing', () => {
    const all = { kept: 14, ready: 14 };
    const some = { kept: 14, ready: 12 };
    expect(readyLine(all, null)).toEqual({ line: offlineCount(all), tone: null });
    expect(readyLine(some, null)).toEqual({ line: offlineCount(some), tone: 'amber' });
    expect(readyLine(all, 'ready')).toEqual({ line: joined(offlineCount(all), t('nearby.installFile.readyShort')), tone: null });
    expect(readyLine(all, 'not-got')).toEqual({ line: joined(offlineCount(all), t('nearby.installFile.notGot')), tone: 'amber' });
    expect(readyLine(some, 'older').tone).toBe('amber');
    // Downloaded is not in hand: the file is still to choose, so the line stays amber.
    expect(readyLine(all, 'downloaded')).toEqual({ line: joined(offlineCount(all), t('nearby.installFile.notChosen')), tone: 'amber' });
    // A kept copy behind this phone's app, while online: amber on the folded line, since the newer app
    // may hold fixes the newcomer needs (Carl, 2026-11-19). The caller says so only while online.
    expect(readyLine(all, 'ready', { newer: true })).toEqual({ line: joined(offlineCount(all), t('nearby.installFile.newerShort')), tone: 'amber' });
    expect(readyLine(all, 'ready', { newer: false })).toEqual(readyLine(all, 'ready'));
    expect(readyLine(all, 'older', { newer: true })).toEqual(readyLine(all, 'older'));
    // Nothing kept is nothing to finish, and an unread count is not a problem yet.
    expect(readyLine({ kept: 0, ready: 0 }, null).tone).toBeNull();
    expect(readyLine(null, null).tone).toBeNull();
  });

  // Downloads was a fold of its own that repeated this one and never opened (docs/decisions/2026-12-10-sync-and-offline-says-each-thing-once.md).
  it('says what is still coming down, in place of the install file until it is here, and stays amber for the file', () => {
    const all = { kept: 14, ready: 14 };
    const some = { kept: 14, ready: 12 };
    expect(readyLine(some, null, { coming: '12 files to receive · 120 KB/s' })).toEqual({ line: '12 of 14 passages ready on this device · 12 files to receive · 120 KB/s', tone: 'amber' });
    expect(readyLine(some, 'not-got', { coming: '12 files to receive' }).line).toBe('12 of 14 passages ready on this device · 12 files to receive');
    expect(readyLine(all, 'not-got', { coming: '1 file to receive' }).tone).toBe('amber');
    expect(readyLine(all, null, { coming: null })).toEqual(readyLine(all, null));
  });

  it("counts a language's first download while it runs: until it ends a passage may not be here at all (decision 147)", () => {
    const none = { kept: 0, ready: 0 };
    expect(readyLine(none, null, { fill: { filled: 3, total: 40 } })).toEqual({ line: offlineCount({ kept: 40, ready: 3 }), tone: 'amber' });
    expect(readyLine(null, null, { fill: { filled: 0, total: 40 } }).tone).toBe('amber');
    expect(readyLine({ kept: 2, ready: 2 }, null, { fill: { filled: 40, total: 40 } })).toEqual(readyLine({ kept: 2, ready: 2 }, null));
    expect(readyLine({ kept: 2, ready: 2 }, null, { fill: { filled: 0, total: 0 } })).toEqual(readyLine({ kept: 2, ready: 2 }, null));
  });

  it('says of the install file only what is so, and offers the step that is next', () => {
    // Why: the item said "Got" for a press that only opened the browser, and told a carrier with a
    // kept copy to delete "this file" without saying which (Carl, 2026-11-19).
    expect(installBlock('not-got', true, false)).toEqual({ good: false, body: t('nearby.installFile.lineHelp'), way: 'get' });
    expect(installBlock('older', true, false)).toEqual({ good: false, body: t('nearby.installFile.old'), way: 'get' });
    // Getting it needs the internet; choosing a file already downloaded does not.
    expect(installBlock('not-got', true, true).way).toBe('offline');
    expect(installBlock('older', true, true).way).toBe('offline');
    expect(installBlock('downloaded', true, false)).toEqual({ good: false, body: t('nearby.installFile.downloaded'), way: 'choose' });
    expect(installBlock('downloaded', true, true).way).toBe('choose');
    expect(installBlock('ready', true, false)).toEqual({ good: true, body: t('nearby.installFile.ready'), way: null });
    // A phone that keeps no copy has one file, in Downloads: only there is it told when to delete it.
    expect(installBlock('ready', false, false).body).toContain(t('nearby.letIn.fileHelp'));
    expect(installBlock('ready', true, false).body).not.toContain(t('nearby.letIn.fileHelp'));
  });

  it('says a newer file is ready once the kept copy is behind this phone\'s app, in amber, while online', () => {
    // Why: the old copy still lets a new phone join, but the newer app may hold fixes or features the
    // newcomer needs offline, so it is as hard to miss as a file for an older version (Carl,
    // 2026-11-19; docs/decisions/2026-11-19-carried-build-refreshed-daily.md, amended).
    const behind = installBlock('ready', true, false, true);
    expect(behind).toEqual({ good: false, body: `${t('nearby.installFile.ready')} ${t('nearby.installFile.newer')}`, way: 'newer' });
    // Offline there is nothing to do about it, so nothing is said.
    expect(installBlock('ready', true, true, true)).toEqual(installBlock('ready', true, true));
    expect(installBlock('ready', true, false, false)).toEqual(installBlock('ready', true, false));
    // Only a ready file can be behind: the other states already say what to do.
    expect(installBlock('downloaded', true, false, true)).toEqual(installBlock('downloaded', true, false));
  });

  it('counts what the server refused', () => {
    expect(refusedLine(1)).toBe('1 change');
    expect(refusedLine(2)).toBe('2 changes');
    // Teammates' work the server would not take from this phone is named, alone or after this phone's own.
    expect(refusedLine(0, 'Ana and Ben')).toBe('Ana and Ben');
    expect(refusedLine(2, 'Ana')).toBe('2 changes · Ana');
  });

  it('lists refused work by passage, in plain words, what is about no passage last', () => {
    const passage = new Map<string, string | null>([['a', 'u1'], ['b', null], ['c', 'u1'], ['d', 'u2'], ['e', 'u1']]);
    const rows = refusedRows([
      { eventId: 'a', code: 'NOT_ALLOWED' }, { eventId: 'b', code: 'INVALID' }, { eventId: 'c', code: 'NOT_MEMBER' }, { eventId: 'd', code: 'UNKNOWN' }, { eventId: 'e', code: 'INVALID' }
    ], (id) => passage.get(id) ?? null);
    expect(rows).toEqual([
      { unitId: 'u1', count: 2, why: t('account.sync.refusedWhy.role') },
      { unitId: 'u2', count: 1, why: t('account.sync.refusedWhy.other') },
      { unitId: 'u1', count: 1, why: t('account.sync.refusedWhy.other') },
      { unitId: null, count: 1, why: t('account.sync.refusedWhy.other') }
    ]);
  });
});

describe('which folds open by themselves', () => {
  it('opens Refused, the one thing to act on, and the fold a link asked for; nothing else', () => {
    expect([...foldsOpenAtFirst(undefined)]).toEqual(['refused']);
    expect([...foldsOpenAtFirst('uploads')].sort()).toEqual(['refused', 'uploads']);
    expect([...foldsOpenAtFirst('ready')].sort()).toEqual(['ready', 'refused']);
    expect([...foldsOpenAtFirst('offline')]).toEqual(['refused']);
    expect([...foldsOpenAtFirst('details')]).toEqual(['refused']);
    expect([...foldsOpenAtFirst(3)]).toEqual(['refused']);
  });
});

describe('Me\'s row for Sync and offline', () => {
  const quiet = { refused: null, refusedEvents: 0, work: { passages: 0, teammates: 0, other: 0 }, live: true, online: true, lastSync: 'up to date', offline: { kept: 14, ready: 12 } };
  it('says first what needs noticing, then how ready this device is for offline', () => {
    expect(meSyncLine({ ...quiet, refused: 'NOT_MEMBER', work: { passages: 0, teammates: 0, other: 2 } })).toBe(t('account.more.syncRefused'));
    expect(meSyncLine({ ...quiet, refusedEvents: 2, work: { passages: 0, teammates: 0, other: 3 } })).toBe(t('account.sync.refusedCount', { n: 2 }));
    expect(meSyncLine({ ...quiet, work: { passages: 2, teammates: 0, other: 0 } })).toBe(syncSummary({ ...quiet, work: { passages: 2, teammates: 0, other: 0 } }));
    expect(meSyncLine({ ...quiet, work: { passages: 0, teammates: 0, other: 5 } })).toBe(syncSummary({ ...quiet, work: { passages: 0, teammates: 0, other: 5 } }));
    // Live or offline with nothing waiting: the screen says so; Me says what comes along.
    expect(meSyncLine(quiet)).toBe(offlineCount(quiet.offline));
    expect(meSyncLine({ ...quiet, online: false, live: false })).toBe(offlineCount(quiet.offline));
  });
});
