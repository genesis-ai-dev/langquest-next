// The phone flows of the Backup fold (maestro/flows/BKUP-*.yaml, maestro/common/open-backup.yaml). The open fold can be
// as tall as the screen, so a flow that scrolled to its foot may no longer see its first line, what waits to upload (LAN-679).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../src/backup/i18n/en.json';

const MAESTRO = join(__dirname, 'maestro');
/** A flow's commands, each as its own text, without its comments and its head. */
const commands = (file: string) => readFileSync(join(MAESTRO, file), 'utf8').split('\n---\n')[1]!
  .split('\n').filter((l) => !/^\s*#/.test(l)).join('\n').split(/^(?=- )/m).filter((c) => c.trim());
/** What a command looks for, as the words or the id between its quotes. */
const wanted = (command: string) => /(?:element|visible|assertVisible|id): "(.+)"/.exec(command)?.[1]?.replaceAll('\\\\', '\\') ?? '';
const shows = (command: string, words: string) => wanted(command) !== '' && new RegExp(`^(?:${wanted(command)})$`).test(words);

const WAITS = en.backup.now.waiting.replace('{{what}}', '1 change');
const NOTHING = en.backup.now.nothing;
const isLine = (command: string) => shows(command, WAITS) || shows(command, NOTHING);

/** Whether the fold's first line is sure to be in view after a command, given whether it was before. */
function lineInView(command: string, before: boolean): boolean {
  if (command.includes('common/open-backup.yaml')) return commands('common/open-backup.yaml').reduce((seen, c) => lineInView(c, seen), false);
  if (!command.startsWith('- scrollUntilVisible:')) return before;
  return isLine(command) || (wanted(command) === 'sync-backup' && command.includes('direction: UP'));
}

describe('the phone flows of the Backup fold', () => {
  const flows = readdirSync(join(MAESTRO, 'flows')).map((f) => `flows/${f}`).filter((f) => commands(f).some((c) => c.includes('common/open-backup.yaml')));

  it('are found', () => { expect(flows).toEqual(expect.arrayContaining(['flows/BKUP-005.yaml', 'flows/BKUP-006.yaml'])); });

  it('open the fold with its first line in view, whether work waits or not', () => {
    const last = commands('common/open-backup.yaml').at(-1)!;
    expect(last).toMatch(/^- scrollUntilVisible:/);
    for (const line of [WAITS, NOTHING]) expect(shows(last, line), line).toBe(true);
  });

  for (const f of flows) {
    it(`${f}: looks at the first line only where the flow brought it into view`, () => {
      let seen = false;
      let looks = 0;
      for (const c of commands(f)) {
        seen = lineInView(c, seen);
        if (!/^- (assertVisible|extendedWaitUntil):/.test(c) || !isLine(c)) continue;
        looks += 1;
        expect(seen, c).toBe(true);
      }
      expect(looks).toBeGreaterThan(0);
    });
  }
});
