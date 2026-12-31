import { describe, expect, it } from 'vitest';
import { EXAMPLES } from '../../../scripts/card-picture-examples.mjs';
import type { CardPicture } from '../../../scripts/card-picture.mjs';
import { CARD_PICTURES_RULE, CARDS_A_RUN, handleCardPictures, parseDrawn, type CardPicturesDeps, type Drawn } from '../worker/cardPictures';

/** The door of the job that draws the pictures of the issue cards (docs/card-words.md "The picture on a card"). */

const PICTURE = EXAMPLES[0]!.picture as CardPicture;
const HASH = 'a'.repeat(64);
const CARD = { issue: 'LAN-1', kind: 'issue' as const, hash: HASH, words: { title: 'Notes get lost' } };

function deps() {
  const kept: Drawn[] = [], limits: number[] = [];
  const d: CardPicturesDeps = {
    verify: async (token, rule) => (token === 'good' && rule === CARD_PICTURES_RULE ? { runId: '1', workflowRef: rule.workflowRef } as never : null),
    todo: async (limit) => { limits.push(limit); return { waiting: 3, cards: [CARD] }; },
    keep: async (drawn) => { if (drawn.issue === 'LAN-404') return false; kept.push(drawn); return true; }
  };
  return { d, kept, limits };
}
const ask = (d: CardPicturesDeps, method: string, body?: unknown, auth = 'good') => handleCardPictures(new Request('https://next.langquest.org/api/card-pictures',
  { method, headers: { authorization: `Bearer ${auth}` }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) }), d);

describe('the door of the pictures', () => {
  it('lets in the workflow on main, and nobody else', async () => {
    const { d, kept, limits } = deps();
    expect(CARD_PICTURES_RULE.workflowRef).toMatch(/\/\.github\/workflows\/card-pictures\.yml@refs\/heads\/main$/);
    expect((await ask(d, 'GET', undefined, 'bad')).status).toBe(401);
    expect((await ask(d, 'POST', { issue: 'LAN-1', hash: HASH, picture: PICTURE }, 'bad')).status).toBe(401);
    expect((await ask(d, 'DELETE')).status).toBe(405);
    expect([kept, limits]).toEqual([[], []]);
  });

  it('hands out the cards that wait, and keeps a picture, or that there is no good one', async () => {
    const { d, kept, limits } = deps();
    const got = await ask(d, 'GET');
    expect([got.status, await got.json()]).toEqual([200, { waiting: 3, cards: [CARD] }]);
    expect(limits).toEqual([CARDS_A_RUN]);
    for (const picture of [PICTURE, null]) expect((await ask(d, 'POST', { issue: 'LAN-1', hash: HASH, picture })).status).toBe(200);
    expect(kept).toEqual([{ issue: 'LAN-1', hash: HASH, picture: PICTURE }, { issue: 'LAN-1', hash: HASH, picture: null }]);
    expect((await ask(d, 'POST', { issue: 'LAN-404', hash: HASH, picture: PICTURE })).status).toBe(404);
  });

  it('refuses what is not a picture of an issue, and what is too long', async () => {
    const { d, kept } = deps();
    const bad = [{}, null, { issue: 'x', hash: HASH, picture: PICTURE }, { issue: 'LAN-1', hash: 'short', picture: PICTURE }, { issue: 'LAN-1', hash: HASH }, { issue: 'LAN-1', hash: HASH, picture: '<b>' },
      { issue: 'LAN-1', hash: HASH, picture: { ...PICTURE, say: 'Write to ana@example.org.' } }];
    for (const body of bad) expect((await ask(d, 'POST', body)).status, JSON.stringify(body)?.slice(0, 60)).toBe(400);
    expect((await ask(d, 'POST', 'no JSON')).status).toBe(400);
    expect((await ask(d, 'POST', 'x'.repeat(17 * 1024))).status).toBe(413);
    expect(kept).toEqual([]);
    expect(parseDrawn({ issue: 'LAN-1', hash: HASH, picture: PICTURE, more: 1 })).toEqual({ issue: 'LAN-1', hash: HASH, picture: PICTURE });
  });
});
