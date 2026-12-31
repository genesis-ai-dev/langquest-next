import { describe, expect, it } from 'vitest';
import { handleStuckLook, STUCK_LOOK_RULE, type StuckLookDeps } from '../worker/stuckLook';
import { keptOf, parseStuckLook, partsOf, StuckLookError, WARNING_TEXT_MAX, WARNINGS_MAX, type StuckLook } from '../../../server/stuckLook';

/** Claude's look for stuck work (docs/stage-map.md, "Claude's warnings"): who may send one, and what it may hold. */

const RUN = 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/123456';
const warning = { on: 'issue:LAN-12', see: 'Claude tried it 9 times.', do: 'A developer reads it.', now: true };

function deps() {
  const kept: StuckLook[] = [];
  const d: StuckLookDeps = {
    verify: async (token, rule) => (token === 'good' && rule === STUCK_LOOK_RULE ? { runId: '123456', workflowRef: rule.workflowRef } as never : null),
    keep: async (look) => { kept.push(look); return look.warnings.length; }
  };
  return { d, kept };
}
const send = (d: StuckLookDeps, body: unknown, auth = 'good', method = 'POST') => handleStuckLook(new Request('https://next.langquest.org/api/stuck-look',
  { method, headers: { authorization: `Bearer ${auth}` }, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) }), d);

describe('the door of the look', () => {
  it('keeps the warnings of the workflow on main, and of nobody else', async () => {
    const { d, kept } = deps();
    expect((await send(d, { runUrl: RUN, warnings: [warning] }, 'bad')).status).toBe(401);
    expect((await send(d, null, 'good', 'GET')).status).toBe(405);
    expect(kept).toEqual([]);
    const res = await send(d, { runUrl: RUN, warnings: [warning] });
    expect([res.status, await res.json()]).toEqual([200, { kept: 1 }]);
    expect(kept).toEqual([{ runUrl: RUN, warnings: [warning], earlier: [] }]);
  });
  it('refuses what is not a look, one of another run, and one that is too long', async () => {
    const { d, kept } = deps();
    expect((await send(d, 'no')).status).toBe(400);
    expect((await send(d, { runUrl: RUN.replace('123456', '9'), warnings: [] })).status).toBe(400);
    expect((await send(d, 'x'.repeat(33 * 1024))).status).toBe(413);
    expect(kept).toEqual([]);
  });
});

describe('a look', () => {
  it('may have no warning, and one about a stage, an issue or a video', () => {
    expect(parseStuckLook({ runUrl: RUN, warnings: [] }).warnings).toEqual([]);
    for (const on of ['stage:s-night', 'issue:LAN-300', 'video:record-a-passage/zh-Hans', 'video:record-a-passage/es']) expect(parseStuckLook({ runUrl: RUN, warnings: [{ ...warning, on }] }).warnings[0]!.on).toBe(on);
  });
  it('says what became of the look before, in one list that the page takes apart again', () => {
    const earlier = [{ about: 'issue:LAN-12', result: 'no help', shows: 'The issue opened again.' }];
    const look = parseStuckLook({ runUrl: RUN, warnings: [{ ...warning, minutes: 10 }], earlier });
    expect(look).toEqual({ runUrl: RUN, warnings: [{ ...warning, minutes: 10 }], earlier });
    expect(keptOf(look)).toHaveLength(2);
    expect(partsOf(keptOf(look))).toEqual({ warnings: look.warnings, earlier: look.earlier });
    for (const bad of [[{ ...earlier[0], result: 'better' }], [{ ...earlier[0], shows: '' }], [earlier[0], earlier[0]], 'no']) expect(() => parseStuckLook({ runUrl: RUN, warnings: [], earlier: bad })).toThrow(StuckLookError);
    for (const minutes of [-1, 1.5, '10', 99_999]) expect(() => parseStuckLook({ runUrl: RUN, warnings: [{ ...warning, minutes }] })).toThrow(StuckLookError);
  });
  it('refuses a warning about something else, the same thing twice, no words, too many words and an address', () => {
    const bad = [[{ ...warning, on: 'page:start' }], [warning, warning], [{ ...warning, do: ' ' }], [{ ...warning, see: 'x'.repeat(WARNING_TEXT_MAX + 1) }], [{ ...warning, see: 'Ask ana@example.org.' }],
      Array.from({ length: WARNINGS_MAX + 1 }, (_, n) => ({ ...warning, on: `issue:LAN-${n}` }))];
    for (const warnings of bad) expect(() => parseStuckLook({ runUrl: RUN, warnings })).toThrow(StuckLookError);
  });
});
