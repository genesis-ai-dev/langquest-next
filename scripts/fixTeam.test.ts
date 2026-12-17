import { noteDispatch, noteLines, NOTE_MAX } from './fix-team.mjs';

describe('npm run fix-team', () => {
  it('dispatches fix-team-note.yml on main with the issue and the words, checked', () => {
    expect(noteDispatch('LAN-385', '  Hide the old rows in the same write. ')).toEqual({ ref: 'main', inputs: { issue: 'LAN-385', text: 'Hide the old rows in the same write.' } });
    expect(() => noteDispatch('385', 'words')).toThrow('the issue');
    expect(() => noteDispatch('LAN-385', ' ')).toThrow('the words');
    expect(() => noteDispatch('LAN-385', 'x'.repeat(NOTE_MAX + 1))).toThrow('the words');
  });

  it('shows who wrote each note, what Claude read it as, and its steps with their states', () => {
    const lines = noteLines({
      at: '2026-12-14T21:43:36Z', text: 'Go with the\nrecommended approach', thread: null, tries: 1, run_url: 'https://github.com/x/runs/1',
      answered_at: null, kind: 'a change to make', steps_at: '2026-12-14T21:49:16Z',
      steps: [{ words: 'Read the code', state: 'done' }, { words: 'Write a test', state: 'running' }, { words: 'Run the tests', state: 'waiting' }]
    });
    expect(lines).toEqual([
      '- 2026-12-14T21:43Z admin, taken by https://github.com/x/runs/1',
      '  "Go with the recommended approach"',
      '  Claude reads it as: a change to make (steps at 21:49:16Z)',
      '    ✓ Read the code',
      '    ✱ Write a test',
      '    ○ Run the tests'
    ]);
    expect(noteLines({ at: '2026-12-14T22:00:00Z', text: 'Add a test of a big language', thread: 'CalJosKos', tries: 0, answered_at: null })[0])
      .toBe('- 2026-12-14T22:00Z Claude thread (CalJosKos), waiting for a run');
  });
});
