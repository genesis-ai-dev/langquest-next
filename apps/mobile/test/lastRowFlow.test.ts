// A page's last row can never reach the middle of the screen. Maestro's centring scroll swipes on at the page's foot and
// takes the row only at its sixth look, so on the iPhone its 20 seconds ran out with the row in plain view: SYNC-015
// failed at "What works offline" once the page above it grew (LAN-744). Just in sight is not enough either: the row can
// be behind the footer's Sync now or under the down arrow. So a flow scrolls until it sees the row, then to the page's foot.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const MAESTRO = join(__dirname, 'maestro');
/** The rows that end Sync and offline (screens/sync.tsx): which one is last depends on what the organization has turned on and on the open fold. */
const LAST_ROWS = ['What works offline', 'sync-ready', 'sync-share-nearby'];
/** A flow's commands, each as its own text, without its comments and its head. */
const commands = (file: string) => readFileSync(join(MAESTRO, file), 'utf8').split('\n---\n')[1]!
  .split('\n').filter((l) => !/^\s*#/.test(l)).join('\n').split(/^(?=- )/m).filter((c) => c.trim());
const lastRowOf = (command: string) => LAST_ROWS.find((row) => command.startsWith('- scrollUntilVisible:') && command.includes(`"${row}"`));

const scrolls = ['common', 'flows'].flatMap((d) => readdirSync(join(MAESTRO, d)).filter((f) => f.endsWith('.yaml')).map((f) => `${d}/${f}`))
  .flatMap((file) => commands(file).flatMap((command, i, all) => {
    const row = lastRowOf(command);
    return row ? [{ file, row, command, next: all[i + 1]?.trim() }] : [];
  }));

describe('the last row of Sync and offline in the phone flows', () => {
  it('is scrolled to in the flows that need it', () => {
    expect(scrolls.map((s) => `${s.file} ${s.row}`)).toEqual(expect.arrayContaining([
      'flows/SYNC-015.yaml sync-ready', 'flows/SYNC-015.yaml What works offline', 'flows/NEAR-001.yaml sync-share-nearby', 'flows/NEAR-002.yaml sync-ready'
    ]));
  });

  for (const s of scrolls) {
    it(`${s.file}: brings up ${s.row} at the page's foot, never to the middle`, () => {
      expect(s.command).not.toContain('centerElement: true');
      expect(s.next).toBe('- scroll');
    });
  }
});
