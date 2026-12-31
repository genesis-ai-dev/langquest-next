import type { Count } from '@langquest-next/own-content';
import { limitState, noWorse, shareShown, talkOf, type AssistantMessage } from '../src/ownContent/assistantModel';

const by = (i: number, changed: number, out: number, left_out = 0): Count['by'] => ({ in: i, changed, out, left_out });
const message = (over: Partial<AssistantMessage>): AssistantMessage => ({ id: 1, by: 'admin', text: 'x', answers: [], askTeam: false, ...over });

describe('the assistant beside the preview', () => {
  it('says when the day\'s limit is near, and when it is reached', () => {
    expect([0, 0.79, 0.8, 0.999, 1].map((used) => limitState({ used, again: '' }))).toEqual(['plain', 'plain', 'near', 'near', 'full']);
  });

  it('counts what the admin left out neither way, and says 100 only when all of the rest is in', () => {
    expect(shareShown(by(50, 22, 28, 40))).toBe(72);
    expect(shareShown(by(999, 0, 1))).toBe(99);
    expect(shareShown(by(3, 0, 0, 5))).toBe(100);
    expect(shareShown(by(0, 0, 0, 5))).toBe(100);
  });

  it('keeps its first try only when no less of the content is in the app', () => {
    expect(noWorse(by(5, 1, 4), by(3, 3, 4))).toBe(true);
    expect(noWorse(by(5, 1, 4), by(5, 0, 1, 4))).toBe(false);
  });

  it('sends the last of the talk, with what the admin undid', () => {
    const talk = talkOf([...Array.from({ length: 14 }, (_x, i) => message({ text: `${i}` })), message({ by: 'assistant', text: 'Done.', undone: true })]);
    expect(talk).toHaveLength(12);
    expect(talk.at(-1)).toEqual({ by: 'assistant', text: 'Done. (The admin undid this change.)' });
    expect(talkOf([message({ text: 'y'.repeat(5000), undone: true })])[0]!.text).toHaveLength(2000);
  });
});
