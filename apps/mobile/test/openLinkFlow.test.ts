// The phone flows' shared step that opens a link (maestro/common/open-link.yaml). After the iPhone's Open box, iOS can
// hold the link before the app has it, so the step looks for the link's screen for longer than one look (LAN-582).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const MAESTRO = join(__dirname, 'maestro');
const read = (file: string) => readFileSync(join(MAESTRO, file), 'utf8');
/** A flow's commands, without its comments. */
const commands = (file: string) => read(file).split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

describe('the step that opens a link', () => {
  const step = commands('common/open-link.yaml');
  const afterOpen = step.split('- tapOn: "Open"')[1] ?? '';

  it('looks for the screen of the link for over a minute after Open, and stops as soon as it shows', () => {
    const loop = /- repeat:\s+times: (\d+)\s+while:\s+notVisible: \$\{SHOWS\}\s+commands:\s+- evalScript: .*Date\.now\(\) \+ (\d+);/.exec(afterOpen);
    expect(loop, 'a look for SHOWS that repeats after Open').not.toBeNull();
    expect(Number(loop![1]) * Number(loop![2])).toBeGreaterThan(60_000);
  });

  it('opens the link once, so a link that the app loses still fails the flow', () => {
    expect(step.match(/- openLink:/g)).toHaveLength(1);
  });
});

describe('the flows that open a link with it', () => {
  const flows = ['flows', 'rec'].flatMap((dir) => readdirSync(join(MAESTRO, dir)).filter((f) => f.endsWith('.yaml')).map((f) => `${dir}/${f}`))
    .filter((f) => commands(f).includes('common/open-link.yaml'));

  it('are found', () => { expect(flows).toContain('flows/AUTH-035.yaml'); });
  for (const f of flows) {
    it(`${f}: says what the link's screen shows`, () => {
      const after = commands(f).split('common/open-link.yaml').slice(1);
      for (const part of after) expect(part).toMatch(/^\s+env:\s+LINK: .+\s+SHOWS: ".+"/);
    });
  }
  it('wait for the same words after it', () => {
    for (const f of flows.filter((x) => x.startsWith('flows/'))) {
      const [, shows, then] = /SHOWS: "(.+)"\s+- extendedWaitUntil:\s+visible: "(.+)"/.exec(commands(f)) ?? [];
      expect(shows, f).toBeTruthy();
      expect(then, f).toBe(shows);
    }
  });
});
