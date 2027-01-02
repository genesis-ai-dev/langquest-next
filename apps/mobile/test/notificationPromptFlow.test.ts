// The iPhone's notifications prompt in the phone flows (maestro/flows). Told "allow" or "deny", Maestro's driver presses
// that button by itself each time it reads the screen. A flow that presses too can press just after the prompt closed,
// and its press lands on the row behind it: ACCT-008 opened "Languages I know" (LAN-640).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const MAESTRO = join(__dirname, 'maestro');
/** A flow's top commands that an iPhone runs, each as its own text, without comments. */
const onIPhone = (file: string) => readFileSync(join(MAESTRO, file), 'utf8').split('\n---\n')[1]!
  .split('\n').filter((l) => !/^\s*#/.test(l)).join('\n').split(/^(?=- )/m)
  .filter((c) => c.trim() && !/^- runFlow:\s+when:\s+(?:\w+: .*\s+)*?platform: Android/.test(c));
/** What a command leaves the driver to answer the notifications prompt with, if it says. */
const answer = (command: string) => /(?:notifications|all): (allow|deny|unset)/.exec(command)?.[1];
/** How many times a command presses Don't Allow: a tap names it in its own line or in its `text`. */
const refusals = (command: string) => command.match(/- tapOn:\s+(?:text: )?".*Don\.t Allow/g)?.length ?? 0;

describe('the notifications prompt on an iPhone', () => {
  const flows = readdirSync(join(MAESTRO, 'flows')).filter((f) => f.endsWith('.yaml')).map((f) => `flows/${f}`);
  const asking = flows.filter((f) => onIPhone(f).some((c) => c.startsWith('- tapOn: "Notifications')));

  it('shows in ACCT-008', () => { expect(asking).toContain('flows/ACCT-008.yaml'); });

  for (const f of asking) {
    it(`${f}: is answered once, by the flow, with the driver told to leave it alone`, () => {
      const commands = onIPhone(f);
      const ask = commands.findIndex((c) => c.startsWith('- tapOn: "Notifications'));
      // common/launch.yaml starts the app with every permission allowed, so a flow that says nothing leaves "allow".
      const told = commands.slice(0, ask).map(answer).filter(Boolean).at(-1) ?? 'allow';
      expect(told).toBe('unset');
      expect(commands.slice(ask).reduce((n, c) => n + refusals(c), 0)).toBe(1);
    });
  }

  for (const f of flows.filter((x) => onIPhone(x).some((c) => ['allow', 'deny'].includes(answer(c) ?? '')))) {
    it(`${f}: leaves the prompt to the driver it told how to answer`, () => {
      expect(onIPhone(f).reduce((n, c) => n + refusals(c), 0)).toBe(0);
    });
  }
});
