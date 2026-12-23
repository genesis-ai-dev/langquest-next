import '../src/backup/backupWords';
import { apartLine, BackupNoRoom, cardsIn, troubleHelp, type FolderTrouble, backupFileName, backupLine, backupNow, backupRecords, backupWorking, cardGoesLine, folderPlace, goesWithPhone, inBackupLine, keptTrouble, mayWorkAgain, setPasswordLine, holdsLine, missingLine, outcomeLine, restoredLines, roomGuard, type BackupOutcome, type BackupWaiting } from '../src/backup/backupModel';
import { backupOrgs } from '../src/backup/backupOrgsModel';

/** Backups' names and words (src/backup/backupModel.ts, docs/backups.md). */
describe('backup names and words', () => {
  const at = new Date(2026, 11, 17, 14, 30);

  it('names a file plainly on a disguised phone, and says what it is otherwise, part by part', () => {
    expect(backupFileName(at, false, 1)).toBe('langquest-backup-2026-12-17-1430.lqb');
    expect(backupFileName(at, false, 2)).toBe('langquest-backup-2026-12-17-1430-part2.lqb');
    expect(backupFileName(at, true, 1)).toBe('backup-20261217.bin');
    expect(backupFileName(at, true, 3)).toBe('backup-20261217-part3.bin');
    // Nothing of LangQuest in a disguised phone's name.
    expect(backupFileName(at, true, 1)).not.toMatch(/langquest|lq/i);
  });

  it('holds only organizations staff turned backups on for, and none before the server has said', () => {
    expect(backupOrgs({ o2: ['nearby', 'backup'], o1: ['backup'], o3: ['nearby'] })).toEqual(['o1', 'o2']);
    expect(backupOrgs(null)).toEqual([]);
  });

  it('says when the last backup was saved, and that a kept folder is missing, as a line and not a nudge', () => {
    const now = at.getTime();
    const none = { saved: null, folder: null };
    expect(backupLine(none, null, now)).toEqual({ line: 'No backup saved yet', tone: null });
    const holds = { recordings: 1, changes: 2, people: 1, bytes: 10, parts: 1 };
    const saved = { at: now - 3 * 3_600_000, where: 'file' as const, ...holds };
    const folder = { at: now - 5 * 60_000, where: 'folder' as const, ...holds };
    expect(backupLine({ saved, folder: null }, null, now).line).toBe('Last saved 3 h ago');
    // Android's is the card inside the phone, an iPhone's a folder on a stick.
    expect(backupLine({ saved, folder }, 'card', now).line).toBe('On the memory card · updated 5 min ago');
    expect(backupLine({ saved, folder }, 'folder', now).line).toBe('Kept in a folder · updated 5 min ago');
    expect(backupLine({ saved, folder: { ...folder, folderGone: now } }, 'card', now)).toEqual({ line: 'The copy on the memory card could not be updated', tone: 'amber' });
    expect(backupLine({ saved, folder: { ...folder, folderGone: now } }, 'folder', now)).toEqual({ line: 'The backup folder is missing or full. Put the card or stick back, or free some space.', tone: 'amber' });
    // Turned off: the backup the person saved counts, however new the folder's last update.
    expect(backupLine({ saved, folder: { ...folder, folderGone: now } }, null, now)).toEqual({ line: 'Last saved 3 h ago', tone: null });
    // On, and never written yet.
    expect(backupLine({ saved: null, folder: { ...folder, at: 0 } }, 'card', now).line).toBe('No backup saved yet');
  });

  it('says which of three things is wrong with the card, and what to do about it', () => {
    // Why: a renamed folder said "The memory card is out or full", and the person looked at a card that was well.
    const record = { at: 1, where: 'folder' as const, recordings: 1, changes: 2, people: 1, bytes: 10, parts: 1, folderGone: 2 };
    const says = (folderWhy?: FolderTrouble) => {
      const folder = { ...record, ...(folderWhy ? { folderWhy } : {}) };
      return [keptTrouble({ saved: null, folder }, 'card'), troubleHelp(folder)];
    };
    expect(says('folder')).toEqual(['The backup folder was renamed or removed', 'Choose it again, or another folder on the memory card. No password is asked.']);
    expect(says('out')).toEqual(['The backup\'s memory card is not in the phone', 'The folder cannot be reached. Put the card or stick back, or choose another folder.']);
    expect(says('full')).toEqual(['The memory card is full', 'The card or stick is full. Free some space, or choose another.']);
    expect(says()).toEqual(['The copy on the memory card could not be updated', 'The folder cannot be reached. Put the card or stick back, or choose another folder.']);
  });

  it('reads which cards are in from Android\'s own list of what is mounted, or that it does not say', () => {
    // As an Android 16 emulator gives it to the app, with a card in.
    const mounts = [
      'tmpfs /storage tmpfs rw,seclabel,nosuid,nodev,noexec,relatime,mode=755,gid=1000 0 0',
      '/dev/fuse /storage/emulated fuse rw,lazytime,nosuid,nodev,noexec,noatime,user_id=0,group_id=0,allow_other 0 0',
      '/dev/block/dm-54 /data_mirror/storage_area ext4 rw,seclabel,nosuid,nodev,noatime,resgid=1065,errors=panic 0 0'
    ];
    const card = '/dev/fuse /storage/47A9-1202 fuse rw,lazytime,nosuid,nodev,noexec,noatime,user_id=0,group_id=0,allow_other 0 0';
    expect(cardsIn([...mounts, card].join('\n'))).toEqual(['47A9-1202']);
    // As an older Android: the phone's storage under each person, and itself.
    expect(cardsIn(['/data/media /storage/emulated sdcardfs rw 0 0', 'tmpfs /storage/self tmpfs rw 0 0', '/mnt/media_rw/47A9-1202 /storage/47A9-1202 sdcardfs rw 0 0'].join('\n'))).toEqual(['47A9-1202']);
    expect(cardsIn(mounts.join('\n'))).toEqual([]);
    expect(cardsIn('')).toBeNull();
    expect(cardsIn(card)).toBeNull();
  });

  /** A line that only says what went wrong stops a person there: one restoring on a new phone did not try another copy. */
  it('tells the person what to try next when a backup cannot be saved or opened', () => {
    const step = /\.\s+[A-Z][^.]*\.$/;
    const canAct: Exclude<BackupOutcome, 'ok'>[] = ['not-a-backup', 'newer', 'unfinished', 'damaged', 'no-room', 'gone', 'other-backup', 'failed'];
    for (const o of canAct) expect(outcomeLine(o), o).toMatch(step);
    expect(outcomeLine('damaged')).toMatch(/another copy of it, or an older backup/);
    const folder = { at: 1, where: 'folder' as const, recordings: 1, changes: 2, people: 1, bytes: 10, parts: 1, folderGone: 2 };
    expect(backupLine({ saved: null, folder }, 'folder', 3).line).toMatch(step);
  });

  it('keeps the date of a backup the person saved apart from the kept folder\'s, which moves after each session', () => {
    const holds = { recordings: 1, changes: 2, people: 1, bytes: 10, parts: 1 };
    const saved = { at: 1, where: 'file' as const, ...holds };
    const folder = { at: 2, where: 'folder' as const, ...holds };
    expect(backupRecords(saved, folder)).toEqual({ saved, folder });
    // From before there were two: one record, whichever came later.
    expect(backupRecords(folder, null)).toEqual({ saved: null, folder });
    expect(backupRecords(saved, null)).toEqual({ saved, folder: null });
    expect(backupRecords(null, null)).toEqual({ saved: null, folder: null });
  });

  it('tells a folder on the phone itself from one on a card or a stick, by the address Android gives', () => {
    const android = 'content://com.android.externalstorage.documents/tree/';
    expect(folderPlace(`${android}1A2B-3C4D%3ABackups`)).toBe('removable');
    expect(folderPlace(`${android}1A2B-3C4D%3A`)).toBe('removable');
    expect(folderPlace(`${android}1A2B-3C4D%3ABackups/document/1A2B-3C4D%3ABackups`)).toBe('removable');
    expect(folderPlace(`${android}primary%3ABackups`)).toBe('phone');
    expect(folderPlace(`${android}primary:Backups/document/primary:Backups`)).toBe('phone');
    // Documents has a root of its own, on the phone.
    expect(folderPlace(`${android}home%3ALangQuest`)).toBe('phone');
    // A folder on the phone named like a card's.
    expect(folderPlace(`${android}primary%3A1A2B-3C4D%3A`)).toBe('phone');
    expect(folderPlace('content://com.android.providers.downloads.documents/tree/downloads')).toBe('phone');
    // Another app's folder is as safe as that app makes it (Google Drive).
    expect(folderPlace('content://org.example.cloud.documents/tree/1%3Aroot')).toBe('cloud');
    // An iPhone mounts a stick apart from iCloud Drive; its own folders and other apps' share a place.
    expect(folderPlace('file:///private/var/mobile/Library/LiveFiles/com.apple.filesystems.userfsd/STICK/Backups/')).toBe('removable');
    expect(folderPlace('file:///private/var/mobile/Library/Mobile%20Documents/com~apple~CloudDocs/Backups/')).toBe('cloud');
    expect(folderPlace('file:///private/var/mobile/Containers/Shared/AppGroup/1F/File%20Provider%20Storage/Backups/')).toBe('unsure');
  });

  it('says to keep a saved backup away from the phone, and that a copy on the phone\'s card is lost with it', () => {
    // Why: "Take the card out" came for Google Drive and the phone itself too, and before Android had written the last of it.
    expect(apartLine('removable', false)).toBe('Before you take the card or stick out, open the phone\'s storage settings and tap Eject. Then keep it away from the phone.');
    expect(apartLine('removable', true)).toBe('Wait a few seconds, then take the stick out and keep it away from the phone.');
    expect(apartLine('cloud', false)).toMatch(/once that app has uploaded it/);
    expect(apartLine('unsure', true)).toMatch(/^Check that this folder is not on the phone itself/);
    expect(apartLine('phone', false)).toMatch(/^This backup is on the phone itself/);
    const now = at.getTime();
    const saved = { at: now - 9 * 86_400_000, where: 'file' as const, recordings: 1, changes: 2, people: 1, bytes: 10, parts: 1 };
    expect(cardGoesLine(saved, now)).toMatch(/^If the phone is lost or taken, this copy goes with it\. Last backup you saved yourself: .+\.$/);
    // One saved on the phone or on the card inside it is not kept apart, so it does not count.
    expect(cardGoesLine({ ...saved, withPhone: true }, now)).toMatch(/Save a backup too, and keep it away from the phone\.$/);
    expect(cardGoesLine(null, now)).toBe(cardGoesLine({ ...saved, withPhone: true }, now));
  });

  it('counts a backup saved on the phone, or on the card its kept copy is on, as going with the phone', () => {
    const android = 'content://com.android.externalstorage.documents/tree/';
    const card = `${android}6BFE-131A%3ALangQuest`;
    expect(goesWithPhone(`${android}primary%3ADocuments`, null)).toBe(true);
    // Android's picker opens again at the folder picked last, so the same card is the likely slip.
    expect(goesWithPhone(card, card)).toBe(true);
    expect(goesWithPhone(`${android}6BFE-131A%3AOther`, card)).toBe(true);
    // A stick beside the card, and the card when no copy is kept on it (the person takes it out).
    expect(goesWithPhone(`${android}1A2B-3C4D%3ALangQuest`, card)).toBe(false);
    expect(goesWithPhone(card, null)).toBe(false);
    // An iPhone's address says nothing.
    expect(goesWithPhone('file:///private/var/stick/', 'file:///private/var/stick/')).toBe(false);
  });

  it('says what a backup holds in plain words', () => {
    expect(holdsLine({ recordings: 12, changes: 340, people: 3, bytes: 410 * 1024 * 1024 })).toMatch(/^12 recordings and 340 changes, from 3 people · 410/);
    expect(holdsLine({ recordings: 0, changes: 1, people: 1, bytes: 900 })).toMatch(/^1 change · /);
  });

  it('has words for every way a backup can end', () => {
    const outcomes: Exclude<BackupOutcome, 'ok'>[] = ['nothing', 'wrong-password', 'no-key', 'not-a-backup', 'newer', 'unfinished', 'damaged', 'someone-else', 'no-room', 'phone-full', 'gone', 'other-backup', 'restore-first', 'cancelled', 'failed'];
    for (const o of outcomes) expect(outcomeLine(o), o).not.toMatch(/^backup\./);
    // Another try is offered only where the same tap may work: a card put back, not a backup of someone else's.
    expect(outcomes.filter(mayWorkAgain)).toEqual(['no-room', 'phone-full', 'gone', 'other-backup', 'cancelled', 'failed']);
  });

  it('says what a restore did, what waits for its author, and the files still missing', () => {
    const lines = restoredLines({
      own: 3, teammates: 2, rejected: 1, already: 0, waiting: 1, refused: 0, files: 2, filesAlready: 0, damaged: { events: 0, files: 1, changes: 0 },
      streams: [{ orgId: 'o', streamId: 'here' }, { orgId: 'o', streamId: 'away' }]
    }, 1);
    expect(lines).toEqual([
      '3 of your changes will go to the server when you are next online.',
      '2 of your teammates\' changes will be delivered for them.',
      '2 recordings came back.',
      '1 change the server had refused is shown again.',
      '1 teammate\'s change can go only from their own phone or backup.',
      'Damaged and left out: 1 recording.',
      'Download 1 more language to see all of it.'
    ]);
    // Saving says "It is 3 files": the restore names the same files, as their names end (LAN-568).
    expect(missingLine({ have: [1, 3], missing: [2], knownTotal: 3 })).toBe('Files still missing: …-part2. Restore them when you have them.');
    expect(missingLine({ have: [2], missing: [1, 3], knownTotal: 3 })).toBe('Files still missing: the first file, with no part number in its name and …-part3. Restore them when you have them.');
    expect(missingLine({ have: [1], missing: [], knownTotal: null })).toMatch(/may have more files/);
    expect(missingLine({ have: [1], missing: [], knownTotal: 1 })).toBeNull();
    // Nothing is said of a zero, and an empty backup says it was empty.
    const zero = { own: 0, teammates: 0, rejected: 0, already: 0, waiting: 0, refused: 0, files: 0, filesAlready: 0, damaged: { events: 0, files: 0, changes: 0 }, streams: [] };
    expect(restoredLines({ ...zero, already: 4 }, 0)).toEqual(['4 were already on this phone.']);
    expect(restoredLines(zero, 0)).toEqual(['There was nothing in this backup.']);
  });

  it('says what a damaged backup lost as changes and recordings, never as pieces (LAN-568)', () => {
    const counts = { own: 0, teammates: 0, rejected: 0, already: 0, waiting: 0, refused: 0, files: 0, filesAlready: 0, streams: [] };
    // One damaged piece of changes held 420 of them: the person reads 420, not "1 piece".
    expect(restoredLines({ ...counts, damaged: { events: 1, files: 0, changes: 420 } }, 0)).toContain('Damaged and left out: 420 changes.');
    expect(restoredLines({ ...counts, damaged: { events: 2, files: 3, changes: 700 } }, 0)).toContain('Damaged and left out: 3 recordings and 700 changes.');
    expect(restoredLines({ ...counts, damaged: { events: 0, files: 0, changes: 0 } }, 0).some((l) => l.startsWith('Damaged'))).toBe(false);
  });
});

describe('what the Backup sheet shows while it works', () => {
  it('moves and says what it does before the first byte, then fills to a percent', () => {
    // Before writing, a save seals with the password (seconds on a phone): the bar fills with it, and moves before and after, never empty.
    const sealing = 'Locking it with your password and gathering your work…';
    expect(backupWorking('save', null, false, null)).toEqual({ percent: null, line: sealing });
    expect(backupWorking('save', null, false, 40)).toEqual({ percent: 40, line: sealing });
    expect(backupWorking('save', null, false, 100)).toEqual({ percent: null, line: sealing });
    expect(backupWorking('folder', { done: 0, total: 0 }, false, 100)).toEqual({ percent: null, line: sealing });
    expect(backupWorking('update', null, false, null)).toEqual({ percent: null, line: 'Gathering what is new…' });
    expect(backupWorking('restore', null, false, 7)).toEqual({ percent: 7, line: 'Opening the backup with your password…' });
    // Opened: the restore starts from nothing again, whatever the opening reached.
    expect(backupWorking('restore', null, true, 99)).toEqual({ percent: null, line: 'Restoring…' });
    // A percent, 0 to 100, as ProgressBar takes it (a fraction left it under 1%).
    const half = backupWorking('save', { done: 512 * 1024, total: 1024 * 1024 }, false, 100);
    expect(half.percent).toBe(50);
    expect(half.line).toMatch(/^512 KB of 1(\.0)? MB$/);
    expect(backupWorking('restore', { done: 3, total: 2 }, true, null).percent).toBe(100);
  });
});

describe('what the Backup fold says of the work a backup would hold now', () => {
  const waits = (changes: number, recordings: number, o: Partial<BackupWaiting> = {}): BackupWaiting => ({ changes, recordings, refused: 0, apart: null, card: null, off: { changes: 0, recordings: 0 }, ...o });
  const all = { changes: 0, recordings: 0 };

  it('offers no Save with nothing unsent, and names what waits otherwise', () => {
    // Not counted yet: Save, as before.
    expect(backupNow(null, false)).toEqual({ save: true, line: null, also: [] });
    // Nothing unsent, online or not: Save would ask for a password and a folder only to write nothing.
    expect(backupNow(waits(0, 0), true)).toEqual({ save: false, line: 'The server has all your work. Nothing to back up.', also: [] });
    expect(backupNow(waits(0, 0), false).save).toBe(false);
    expect(backupNow(waits(12, 3), false)).toEqual({ save: true, line: 'Not on the server yet: 3 recordings and 12 changes.', also: [] });
    expect(backupNow(waits(1, 0), false).line).toBe('Not on the server yet: 1 change.');
    // A recording whose change went up but whose audio did not.
    expect(backupNow(waits(0, 2), false)).toEqual({ save: true, line: 'Not on the server yet: 2 recordings.', also: [] });
    // Sync live: it is going now, and Save stays, since a send can stall.
    expect(backupNow(waits(4, 0), true)).toEqual({ save: true, line: 'Not on the server yet: 4 changes. It is going there now.', also: [] });
    // What the server refused is not going anywhere.
    expect(backupNow(waits(4, 0, { refused: 1 }), true).line).toBe('Not on the server yet: 4 changes.');
  });

  it('never says the server has it all while work of an organization with backups off waits', () => {
    // Why: only organizations with backups on were counted, so work that no backup would hold was said to be safe.
    const off = { changes: 2, recordings: 1 };
    const line = 'Not on the server yet: 1 recording and 2 changes, in an organization where backups are off. No backup holds it.';
    expect(backupNow(waits(0, 0, { off }), true)).toEqual({ save: false, line: null, also: [line] });
    expect(backupNow(waits(4, 0, { off }), false)).toEqual({ save: true, line: 'Not on the server yet: 4 changes.', also: [line] });
    expect(backupLine({ saved: null, folder: null }, null, 0, waits(0, 0, { off })).line).toBe('No backup saved yet');
  });

  it('never says the server has it all while some of it is only in the kept folder', () => {
    // Why: a recording whose file the phone lost, its change sent, was on the card alone, and the screen said all was safe.
    const only = { changes: 0, recordings: 2 };
    const line = 'Only in the backup you keep, not on this phone: 2 recordings. Restore it to send it.';
    expect(backupNow(waits(0, 0), true, only)).toEqual({ save: false, line: null, also: [line] });
    expect(backupNow(null, true, only).also).toEqual([line]);
    expect(backupNow(waits(0, 0), true, { changes: 0, recordings: 0 }).line).toBe('The server has all your work. Nothing to back up.');
    const at = Date.UTC(2026, 11, 15);
    const folder = { at, where: 'folder' as const, recordings: 2, changes: 0, people: 1, bytes: 10, parts: 1, only };
    expect(backupLine({ saved: null, folder }, 'card', at + 5 * 60_000, waits(0, 0)).line).toBe('On the memory card · updated 5 min ago');
    expect(backupLine({ saved: null, folder }, null, at, waits(0, 0)).line).toBe('The server has all your work');
  });

  it('says whether that work is in a backup already, which is what a person opens it to learn', () => {
    expect(inBackupLine(null, 'apart')).toBeNull();
    expect(inBackupLine(waits(3, 1), 'apart')).toBeNull();
    // The server has it all: whether a backup does too is no longer the question.
    expect(inBackupLine(waits(0, 0, { apart: all, card: all }), 'apart')).toBeNull();
    expect(inBackupLine(waits(3, 1, { apart: all }), 'apart')).toBe('All of it is in your last backup.');
    expect(inBackupLine(waits(9, 5, { apart: { changes: 6, recordings: 5 } }), 'apart')).toBe('Not in your last backup: 5 recordings and 6 changes.');
    // The last one saved is on the phone's own card: "your last backup" would name that one, and it goes with the phone.
    expect(inBackupLine(waits(3, 1, { apart: all }), 'apart', { at: 1, where: 'file', recordings: 1, changes: 2, people: 1, bytes: 10, parts: 1, withPhone: true })).toBeNull();
    expect(inBackupLine(waits(9, 5, { card: { changes: 1, recordings: 0 } }), 'card')).toBe('Not on the card yet: 1 change.');
    expect(inBackupLine(waits(9, 5, { card: all }), 'card')).toBe('All of it is on the card.');
  });

  it('the fold\'s line says there is nothing to back up, or that all of it is backed up, unless the kept folder is in trouble', () => {
    const at = Date.UTC(2026, 11, 15);
    const record = { at, where: 'file' as const, recordings: 1, changes: 2, people: 1, bytes: 10, parts: 1 };
    const none = { saved: null, folder: null };
    const gone = { saved: null, folder: { ...record, where: 'folder' as const, folderGone: at } };
    expect(backupLine({ saved: record, folder: null }, null, at + 86_400_000, waits(0, 0))).toEqual({ line: 'The server has all your work', tone: null });
    expect(backupLine(none, null, at, waits(0, 0))).toEqual({ line: 'The server has all your work', tone: null });
    expect(backupLine(gone, 'card', at, waits(0, 0)).tone).toBe('amber');
    expect(backupLine(none, null, at).line).toBe('No backup saved yet');
    expect(backupLine({ saved: record, folder: null }, null, at + 5 * 60_000, waits(3, 1, { apart: all })).line).toBe('All in your last backup · 5 min ago');
    expect(backupLine({ saved: record, folder: null }, null, at + 5 * 60_000, waits(3, 1, { apart: { changes: 1, recordings: 0 } })).line).toBe('Last saved 5 min ago');
    expect(backupLine({ saved: { ...record, withPhone: true }, folder: { ...record, where: 'folder' as const } }, 'card', at + 5 * 60_000, waits(3, 1, { apart: all })).line)
      .toBe('On the memory card · updated 5 min ago');
    // An iPhone's kept folder is on a stick: its update is the last backup, when it is the newer.
    const later = { ...record, at: at + 4 * 60_000, where: 'folder' as const };
    expect(backupLine({ saved: record, folder: later }, 'folder', at + 5 * 60_000, waits(3, 1, { apart: all })).line).toBe('All in your last backup · 1 min ago');
    // The same words on Me, and only while the copy is kept.
    expect(keptTrouble(gone, 'card')).toBe('The copy on the memory card could not be updated');
    expect(keptTrouble(gone, null)).toBeNull();
    expect(keptTrouble(none, 'card')).toBeNull();
  });
});

describe('what the Set a password sheet says of the password set for a backup', () => {
  it('names the sign-in name someone who joined by invite signs in with, as Edit Profile does', () => {
    expect(setPasswordLine(true, 'nyibol-deng-482')).toBe('It becomes your password for signing in too, the next time this phone is online. You sign in with nyibol-deng-482 and this password. Write the name down.');
    // An own email: nothing to write down.
    expect(setPasswordLine(true, null)).toBe('It becomes your password for signing in too, the next time this phone is online.');
    // The account has a password already: it is the one to type.
    expect(setPasswordLine(false, 'nyibol-deng-482')).toBe('Type the password you sign in with. You need it to open this backup later.');
  });
});

describe('the room kept for recording', () => {
  it('stops a write that would leave less than the room kept, counting what went since the room was last read', () => {
    let free = 1_000;
    let reads = 0;
    const room = roomGuard(() => { reads += 1; return free; }, 500, 300);
    room(200);
    free -= 200;
    room(100);
    free -= 100;
    // Read once for both: 1 000 less the 300 written leaves 700, and 250 more would leave 450.
    expect(reads).toBe(1);
    expect(() => room(250)).toThrow(BackupNoRoom);
    expect(reads).toBe(2);
    room(200);
    expect(() => room(1)).toThrow(BackupNoRoom);
  });

  it('stops nothing when the phone does not say how much room is free', () => {
    const room = roomGuard(() => null, 500);
    expect(() => room(10_000_000)).not.toThrow();
  });
});
