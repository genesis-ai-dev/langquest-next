import { backupFileName, backupLine, backupOrgs, holdsLine, missingLine, outcomeLine, restoredLines, type BackupOutcome } from '../src/backup/backupModel';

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

  it('says what a restore did, what waits for its author, and the parts still missing', () => {
    const lines = restoredLines({
      own: 3, teammates: 2, rejected: 1, already: 0, waiting: 1, refused: 0, files: 2, filesAlready: 0, damaged: { events: 0, files: 1 },
      streams: [{ orgId: 'o', streamId: 'here' }, { orgId: 'o', streamId: 'away' }]
    }, 1);
    expect(lines).toEqual([
      '3 of your changes will go to the server when you are next online.',
      '2 of your teammates\' changes will be delivered for them.',
      '2 recordings came back.',
      '1 change the server had refused is shown again.',
      '1 teammate\'s change can go only from their own phone or backup.',
      '1 piece of the backup is damaged and was left out.',
      'Download 1 more language to see all of it.'
    ]);
    expect(missingLine({ have: [1, 3], missing: [2], knownTotal: 3 })).toBe('Parts still missing: 2. Restore them when you have them.');
    expect(missingLine({ have: [1], missing: [], knownTotal: null })).toMatch(/may have more parts/);
    expect(missingLine({ have: [1], missing: [], knownTotal: 1 })).toBeNull();
  });
});
