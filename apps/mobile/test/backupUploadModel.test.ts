import '../src/backup/backupWords';
import { readAgainMs, resultLines, stillOpening, uploadErrorLine, uploadLine, uploadsSummary, waitLine, type UploadShown } from '../src/backup/backupUploadModel';

/** The web app's Upload a backup in words (src/backup/backupUploadModel.ts, docs/backups.md). */
describe('backup uploads in words', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  const base: UploadShown = { status: 'queued', sizeBytes: 5 * 1024 * 1024, createdAt: '2026-12-18T11:58:00Z', error: null, result: null };
  const result = {
    byAuthor: [
      { delivered: 10, already: 2, refused: { NOT_MEMBER: 1 }, waiting: 0 },
      { delivered: 3, already: 0, refused: { BAD_BATCH: 2 }, waiting: 4 }
    ],
    files: { stored: 5, already: 1, waiting: 0, damaged: 0 },
    damaged: 0
  };

  it('says what the server did, summed over authors, with nothing for a zero', () => {
    expect(resultLines(result)).toEqual([
      '13 changes delivered', '5 recordings stored', '3 were already on the server', '3 refused', '4 wait for their authors\' own backups or phones'
    ]);
    expect(resultLines({ byAuthor: [], files: { stored: 0, already: 0, waiting: 0, damaged: 0 }, damaged: 1 })).toEqual(['1 damaged piece left out']);
    expect(resultLines({ byAuthor: [], files: { stored: 0, already: 0, waiting: 0, damaged: 0 }, damaged: 0 })).toEqual(['Done']);
  });

  it('says which recordings it did not store, in amber, since the file goes from the server', () => {
    const left = { byAuthor: [{ delivered: 1, already: 0, refused: {}, waiting: 0 }], files: { stored: 0, already: 0, waiting: 2, damaged: 0 }, damaged: 0 };
    expect(uploadLine({ ...base, status: 'done', result: left }, now)).toMatchObject({
      line: '1 change delivered · 2 recordings left out: their changes are not on the server', tone: 'amber'
    });
  });

  it('says each state, in amber when work waits and red when it failed', () => {
    expect(uploadLine(base, now)).toMatchObject({ line: 'Uploaded. The server will open it soon.', tone: null });
    expect(uploadLine(base, now).title).toMatch(/^5(\.0)? MB, uploaded 2 min ago$/);
    expect(uploadLine({ ...base, status: 'uploading' }, now).tone).toBe('amber');
    expect(uploadLine({ ...base, status: 'done', result }, now).tone).toBe('amber');
    expect(uploadLine({ ...base, status: 'failed', error: 'wrong-password' }, now)).toMatchObject({ tone: 'red', line: 'The server could not open it. Upload it again.' });
    expect(uploadLine({ ...base, status: 'failed', error: 'unfinished' }, now).line).toBe('This backup was not finished when it was saved. Save a new one.');
    expect(uploadLine({ ...base, status: 'expired' }, now).line).toBe('Removed after 7 days');
  });

  it('names a refusal the Worker gave, and never shows a code', () => {
    expect(uploadErrorLine('not-allowed')).toMatch(/not turned on/);
    expect(uploadErrorLine('too-many')).toMatch(/too many backup uploads under way/);
    expect(uploadErrorLine('too-long')).toBe('That is not a LangQuest backup. Choose every file of the backup, or the folder it is kept in.');
    expect(uploadErrorLine('newer')).toMatch(/newer LangQuest/);
    for (const code of ['mismatch', 'server-error', 'part-size', undefined]) expect(uploadErrorLine(code)).toBe('The server could not open it. Upload it again.');
  });

  it('reads the list again only while the server is opening one', () => {
    expect(stillOpening([{ status: 'done' }, { status: 'opening' }])).toBe(true);
    expect(stillOpening([{ status: 'done' }, { status: 'failed' }])).toBe(false);
    expect(uploadsSummary([], now).line).toBe('No backups uploaded yet.');
  });

  it('says how long the server takes and that the result comes by itself, and looks often only at first', () => {
    expect(waitLine(0)).toBe('This usually takes less than a minute, and longer for a large backup. The result shows here by itself.');
    expect(readAgainMs(0)).toBeLessThanOrEqual(3_000);
    expect(waitLine(4 * 60_000)).toMatch(/longer than usual.*You can leave this page/);
    expect(readAgainMs(4 * 60_000)).toBeGreaterThan(readAgainMs(0));
  });
});
