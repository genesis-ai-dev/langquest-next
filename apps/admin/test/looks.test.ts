import { describe, expect, it, vi } from 'vitest';
import { Looks } from '../map/looks';
import { TODAY } from '../map/today';

/** Claude's warnings in the panel "Show throughput" (docs/stage-map.md). */

const warning = (on: string, over = {}) => ({ on, see: 'It goes round & round.', do: 'Read it.', now: false, ...over });
function panel(lookNow = async () => {}) {
  const editor = {
    today: TODAY, panelName: 'throughput', signs: { isWanted: true }, waiting: { videoName: (id: string) => id }, panel: { draw: vi.fn() }, say: vi.fn(), select: vi.fn(),
    view: { show: vi.fn() }, walk: { open: vi.fn() }, host: { lookNow, openVideo: vi.fn(() => true) }
  };
  return { editor, looks: new Looks(editor) };
}
const now = () => Date.now() / 1000;

describe("Claude's warnings", () => {
  it('do not show on a database that keeps none, and say when Claude did not look yet', () => {
    const { looks } = panel();
    expect(looks.html()).toBe('');
    looks.set(null);
    expect(looks.html()).toContain('Claude did not look yet.');
    looks.set({ at: now() - 7200, warnings: [] });
    expect(looks.html()).toContain('Claude looked 2 hours ago.');
    expect(looks.html()).toContain('Claude found no stuck work.');
  });
  it('name a stage as the map does, leave out a stage that is gone, and show three until a person wants all', () => {
    const { looks } = panel();
    looks.set({ at: now(), warnings: [warning('stage:yes'), warning('stage:gone-now'), warning('issue:LAN-1'), warning('issue:LAN-2'), warning('issue:LAN-3')] });
    expect(looks.html()).toContain(TODAY.stages.find((s) => s.id === 'yes')!.name);
    expect(looks.html()).toContain('round &#38; round');
    expect(looks.html().match(/class="rev warn/g)).toHaveLength(3);
    expect(looks.html()).toContain('Show all 4 warnings');
    looks.press('all');
    expect(looks.html().match(/class="rev warn/g)).toHaveLength(4);
  });
  it('say how much time of a person they need, and what became of the advice before', () => {
    const { looks } = panel();
    looks.set({ at: now(), warnings: [warning('issue:LAN-1')] });
    expect(looks.html()).not.toContain('Time of a person');
    expect(looks.html()).not.toContain('advice before');
    const was = (result: string, n: number) => ({ about: `issue:LAN-${n}`, result, shows: 'So.' });
    looks.set({ at: now(), warnings: [warning('issue:LAN-1', { minutes: 0 }), warning('issue:LAN-2', { minutes: 10 }), warning('issue:LAN-3', { minutes: 210 })], earlier: [was('helped', 4), was('no help', 5), was('not done', 6), was('not done', 7)] });
    for (const words of ['none', 'about 10 min in the next 30 days', 'about 4 hours in the next 30 days']) expect(looks.html()).toContain(`<b>Time of a person:</b> ${words}`);
    expect(looks.html()).toContain('advice before: 1 helped; 1 did not help, so Claude dropped that advice; 2 not done yet.');
  });
  it('open what they are about', () => {
    const { looks, editor } = panel();
    looks.set({ at: now(), warnings: [warning('stage:yes'), warning('issue:LAN-12'), warning('video:record-a-passage/es')] });
    for (const i of ['0', '1', '2']) looks.press(i);
    expect(editor.select).toHaveBeenCalledWith('yes');
    expect(editor.walk.open).toHaveBeenCalledWith(12, null);
    expect(editor.host.openVideo).toHaveBeenCalledWith('record-a-passage/es');
  });
  it('stand on the way of their issue only while "Show throughput" is on', () => {
    const { looks, editor } = panel();
    looks.set({ at: now(), warnings: [warning('issue:LAN-12', { now: true })] });
    expect(looks.aboutHtml(12)).toContain('Read it.');
    expect(looks.aboutHtml(1)).toBe('');
    editor.signs.isWanted = false;
    expect(looks.aboutHtml(12)).toBe('');
  });
  it('say that Claude looks now until the new look is there, and why a look did not start', async () => {
    const good = panel();
    good.looks.set({ at: now() - 60, warnings: [] });
    good.looks.press('now');
    good.looks.set({ at: now() - 60, warnings: [] });
    expect(good.looks.html()).toContain('Claude looks now.');
    good.looks.set({ at: now() + 60, warnings: [] });
    expect(good.looks.html()).toContain('Look now');
    const bad = panel(async () => { throw new Error('GitHub did not start it.'); });
    bad.looks.set(null);
    bad.looks.press('now');
    await vi.waitFor(() => expect(bad.editor.say).toHaveBeenCalledWith('GitHub did not start it.'));
    expect(bad.looks.html()).toContain('Look now');
  });
});
