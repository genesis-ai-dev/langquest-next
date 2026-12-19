import { backupFileName, backupLine, backupNow, backupOrgs, backupWorking, setPasswordLine, holdsLine, missingLine, outcomeLine, restoredLines, type BackupOutcome } from '../src/backup/backupModel';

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
    expect(backupLine(null, false, now)).toEqual({ line: 'No backup saved yet', tone: null });
    const record = { at: now - 5 * 60_000, where: 'file' as const, recordings: 1, changes: 2, people: 1, bytes: 10, parts: 1 };
    expect(backupLine(record, false, now).line).toBe('Last saved 5 min ago');
    expect(backupLine(record, true, now).line).toMatch(/^Kept in a folder · updated/);
    expect(backupLine({ ...record, folderGone: now }, true, now)).toEqual({ line: 'The backup folder is missing or full', tone: 'amber' });
  });

  it('says what a backup holds in plain words', () => {
    expect(holdsLine({ recordings: 12, changes: 340, people: 3, bytes: 410 * 1024 * 1024 })).toMatch(/^12 recordings and 340 changes, from 3 people · 410/);
    expect(holdsLine({ recordings: 0, changes: 1, people: 1, bytes: 900 })).toMatch(/^1 change · /);
  });

  it('has words for every way a backup can end', () => {
    const outcomes: Exclude<BackupOutcome, 'ok'>[] = ['nothing', 'wrong-password', 'no-key', 'not-a-backup', 'newer', 'unfinished', 'damaged', 'someone-else', 'no-room', 'gone', 'cancelled', 'failed'];
    for (const o of outcomes) expect(outcomeLine(o), o).not.toMatch(/^backup\./);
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
    // Before writing, a save seals with the password (seconds on a phone): a moving bar and a line, never an empty bar.
    expect(backupWorking('save', null, false)).toEqual({ percent: null, line: 'Sealing it with your password and gathering your work…' });
    expect(backupWorking('folder', { done: 0, total: 0 }, false)).toEqual({ percent: null, line: 'Sealing it with your password and gathering your work…' });
    expect(backupWorking('update', null, false)).toEqual({ percent: null, line: 'Gathering what is new…' });
    expect(backupWorking('restore', null, false)).toEqual({ percent: null, line: 'Opening the backup with your password…' });
    expect(backupWorking('restore', null, true)).toEqual({ percent: null, line: 'Restoring…' });
    // A percent, 0 to 100, as ProgressBar takes it (a fraction left it under 1%).
    const half = backupWorking('save', { done: 512 * 1024, total: 1024 * 1024 }, false);
    expect(half.percent).toBe(50);
    expect(half.line).toMatch(/^512 KB of 1(\.0)? MB$/);
    expect(backupWorking('restore', { done: 3, total: 2 }, true).percent).toBe(100);
  });
});

describe('what the Backup fold says of the work a backup would hold now', () => {
  it('offers no Save with nothing unsent, and names what waits otherwise', () => {
    // Not counted yet: Save, as before.
    expect(backupNow(null, false)).toEqual({ save: true, line: null });
    // Nothing unsent, online or not: Save would ask for a password and a folder only to write nothing.
    expect(backupNow({ changes: 0, recordings: 0 }, true)).toEqual({ save: false, line: 'The server has all your work. Nothing to back up.' });
    expect(backupNow({ changes: 0, recordings: 0 }, false).save).toBe(false);
    expect(backupNow({ changes: 12, recordings: 3 }, false)).toEqual({ save: true, line: 'Not on the server yet: 3 recordings and 12 changes.' });
    expect(backupNow({ changes: 1, recordings: 0 }, false).line).toBe('Not on the server yet: 1 change.');
    // A recording whose change went up but whose audio did not.
    expect(backupNow({ changes: 0, recordings: 2 }, false)).toEqual({ save: true, line: 'Not on the server yet: 2 recordings.' });
    // Sync live: it is going now, and Save stays, since a send can stall.
    expect(backupNow({ changes: 4, recordings: 0 }, true)).toEqual({ save: true, line: 'Not on the server yet: 4 changes. It is going there now.' });
  });

  it('the fold\'s line says there is nothing to back up, unless the kept folder is in trouble', () => {
    const at = Date.UTC(2026, 11, 15);
    const record = { at, where: 'file' as const, recordings: 1, changes: 2, people: 1, bytes: 10, parts: 1 };
    expect(backupLine(record, false, at + 86_400_000, true)).toEqual({ line: 'The server has all your work', tone: null });
    expect(backupLine(null, false, at, true)).toEqual({ line: 'The server has all your work', tone: null });
    expect(backupLine({ ...record, folderGone: at }, true, at, true).tone).toBe('amber');
    expect(backupLine(null, false, at).line).toBe('No backup saved yet');
  });
});

describe('what the Set a password sheet says of the password set for a backup', () => {
  it('names the sign-in name someone who joined by invite signs in with, as Edit Profile does', () => {
    expect(setPasswordLine(true, 'nyibol-deng-482')).toBe('It becomes your password for signing in too, the next time this phone is online. You sign in with nyibol-deng-482 and this password. Write the name down.');
    // An own email: nothing to write down.
    expect(setPasswordLine(true, null)).toBe('It becomes your password for signing in too, the next time this phone is online.');
    // The account has a password already: it is the one to type.
    expect(setPasswordLine(false, 'nyibol-deng-482')).toBe('Type the password you sign in with. Without it, nobody can open this backup.');
  });
});
