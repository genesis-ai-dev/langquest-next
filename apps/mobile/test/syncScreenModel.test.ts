import { t } from '../src/i18n';
import { meSyncLine, offlineCount } from '../src/account/meModel';
import { waitingWords } from '../src/sync/uploadsModel';
import { foldsOpenAtFirst, installBlock, joined, readyLine, refusedLine, refusedRows, stripLink, uploadsLine } from '../src/sync/syncScreenModel';

/**
 * Sync and offline (docs/decisions/2026-11-18-sync-and-offline-one-screen.md). Why these tests: the
 * screen starts with its lists folded, so each fold's one line is all a person reads; it must say
 * what needs doing (amber, red) and never claim more than the device knows offline. The strip
 * draws the same standing the status word says, and Me's row says first what needs noticing.
 */

describe('the strip', () => {
  it('draws the standing: solid while live, dashed while polling or too old, broken while nothing reaches the server, an alert where it refuses', () => {
    expect(stripLink('live')).toBe('live');
    expect(stripLink('connected')).toBe('checking');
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

  const still = { offline: false, moving: false };
  const all = { kept: 14, ready: 14, bytesToFetch: 0 };
  const some = { kept: 14, ready: 12, bytesToFetch: 0 };
  const READY = '14 passages on this device';
  const SOME = '12 of 14 passages ready on this device';

  it('packs for a trip: passages and, for someone who can let a new person in, the install file; amber while either still needs doing', () => {
    expect(readyLine(all, null, still)).toEqual({ line: READY, tone: null });
    expect(readyLine(some, null, still)).toEqual({ line: SOME, tone: 'amber' });
    expect(readyLine(all, 'ready', still)).toEqual({ line: joined(READY, t('nearby.installFile.readyShort')), tone: null });
    expect(readyLine(all, 'not-got', still)).toEqual({ line: joined(READY, t('nearby.installFile.notGot')), tone: 'amber' });
    expect(readyLine(some, 'older', still).tone).toBe('amber');
    // Downloaded is not in hand: the file is still to choose, so the line stays amber.
    expect(readyLine(all, 'downloaded', still)).toEqual({ line: joined(READY, t('nearby.installFile.notChosen')), tone: 'amber' });
    // A kept copy behind this phone's app, while online: amber on the folded line, since the newer app
    // may hold fixes the newcomer needs (Carl, 2026-11-19). The caller says so only while online.
    expect(readyLine(all, 'ready', { ...still, newer: true })).toEqual({ line: joined(READY, t('nearby.installFile.newerShort')), tone: 'amber' });
    expect(readyLine(all, 'ready', { ...still, newer: false })).toEqual(readyLine(all, 'ready', still));
    expect(readyLine(all, 'older', { ...still, newer: true })).toEqual(readyLine(all, 'older', still));
    // Nothing kept is nothing to finish, and an unread count is not a problem yet.
    expect(readyLine({ kept: 0, ready: 0, bytesToFetch: 0 }, null, still).tone).toBeNull();
    expect(readyLine(null, null, still).tone).toBeNull();
  });

  // The fold's line and a card inside it said this twice, the second with a bar, the size and "Connect to finish" (docs/decisions/2026-12-23-each-status-is-true-and-said-once.md).
  it('says how much audio is still to download, and that files come only while they do, in place of the install file until they are here', () => {
    const left = { ...some, bytesToFetch: 3 * 1024 * 1024 };
    expect(readyLine(left, null, still).line).toBe(`${SOME} · 3 MB of audio to download`);
    expect(readyLine(left, null, { ...still, moving: true, rate: '120 KB/s' })).toEqual({ line: `${SOME} · 3 MB of audio to download · Downloading for offline · 120 KB/s`, tone: 'amber' });
    expect(readyLine(some, 'not-got', { ...still, moving: true }).line).toBe(`${SOME} · Downloading for offline`);
    expect(readyLine(all, 'not-got', { ...still, moving: true }).tone).toBe('amber');
    // Every passage is ready: what is left of some other count is not theirs to wait for.
    expect(readyLine({ ...all, bytesToFetch: 5 }, null, still)).toEqual(readyLine(all, null, still));
  });

  it('offline, says to connect only while a passage is short, and never that anything downloads', () => {
    const left = { ...some, bytesToFetch: 3 * 1024 * 1024 };
    expect(readyLine(left, 'ready', { offline: true, moving: false })).toEqual({ line: `${SOME} · 3 MB of audio to download · Connect to finish downloading`, tone: 'amber' });
    expect(readyLine(all, 'ready', { offline: true, moving: false })).toEqual(readyLine(all, 'ready', still));
  });

  it("counts a language's first download while it runs: until it ends a passage may not be here at all (decision 147)", () => {
    const none = { kept: 0, ready: 0, bytesToFetch: 0 };
    expect(readyLine(none, null, { ...still, moving: true, fill: { filled: 3, total: 40 } })).toEqual({ line: joined(offlineCount({ kept: 40, ready: 3 }), t('offline.fill.title')), tone: 'amber' });
    expect(readyLine(none, null, { offline: true, moving: false, fill: { filled: 3, total: 40 } }).line).toBe(joined(offlineCount({ kept: 40, ready: 3 }), 'Connect to finish downloading'));
    expect(readyLine(null, null, { ...still, fill: { filled: 0, total: 40 } }).tone).toBe('amber');
    const here = { kept: 2, ready: 2, bytesToFetch: 0 };
    expect(readyLine(here, null, { ...still, fill: { filled: 40, total: 40 } })).toEqual(readyLine(here, null, still));
    expect(readyLine(here, null, { ...still, fill: { filled: 0, total: 0 } })).toEqual(readyLine(here, null, still));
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
  const none = { passages: 0, teammates: 0, other: 0 };
  const quiet = { refused: null, refusedEvents: 0, work: none, offline: { kept: 14, ready: 12 }, offersOffline: true };
  it('says first what needs noticing, then how ready this device is for offline', () => {
    expect(meSyncLine({ ...quiet, refused: 'NOT_MEMBER', work: { ...none, other: 2 } })).toBe(t('account.more.syncRefused'));
    expect(meSyncLine({ ...quiet, refusedEvents: 2, work: { ...none, other: 3 } })).toBe(t('account.sync.refusedCount', { n: 2 }));
    // What waits in the words of the sync icon and the Uploads fold (UI audit, finding 118), whatever the connection (decisions.md 166).
    expect(meSyncLine({ ...quiet, work: { ...none, passages: 2 } })).toBe('2 passages waiting to upload');
    expect(meSyncLine({ ...quiet, work: { ...none, other: 5 } })).toBe('5 changes waiting to upload');
    expect(meSyncLine({ ...quiet, work: { ...none, passages: 2, other: 5 } })).toBe(waitingWords({ ...none, passages: 2, other: 5 }));
    // Nothing waiting: the screen says live or offline; Me says what comes along.
    expect(meSyncLine(quiet)).toBe(offlineCount(quiet.offline));
  });
  it('in a browser, which offers nothing to keep, says that all is uploaded once it has counted', () => {
    const web = { ...quiet, offersOffline: false };
    expect(meSyncLine(web)).toBe('All uploaded');
    expect(meSyncLine({ ...web, offline: null })).toBe(t('map.me.checking'));
    expect(meSyncLine({ ...web, work: { ...none, passages: 2 } })).toBe('2 passages waiting to upload');
    expect(meSyncLine({ ...web, refusedEvents: 2 })).toBe(t('account.sync.refusedCount', { n: 2 }));
  });
});
