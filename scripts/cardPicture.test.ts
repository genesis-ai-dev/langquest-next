import { describe, expect, it } from 'vitest';
import { EXAMPLES } from './card-picture-examples.mjs';
import { pictureProblems, wordProblems } from './card-picture-words.mjs';
import { PARTS, PICTURE_BYTES, PIECES, shapeProblems, type CardPicture } from './card-picture.mjs';
import { CARDS_A_RUN, DRAW_SYSTEM, drawCard, drawPrompt, each, jsonOf, LIMITS, LOOK_SYSTEM, picturePage, sessionArgs, wordsOf, wrongOf } from './card-pictures.mjs';
import { CARDS_A_RUN as DOOR_CARDS } from '../apps/web/worker/cardPictures';

/** The picture on an issue's card (docs/card-words.md "The picture on a card"): what it may hold, and how the job draws it. */

const CARD = { issue: 'LAN-1', kind: 'issue', hash: 'a'.repeat(64), words: { title: 'Notes get lost', problem: 'A translator writes a note offline, and the app closes. The note is gone.', solution: 'The phone keeps the note.' } };
const good = (): CardPicture => ({
  say: 'Let’s say a translator writes a note offline, and the app closes.',
  now: { scene: [{ kind: 'phone', text: 'Note', parts: [{ kind: 'row', text: 'My note' }] }, { kind: 'arrow', text: 'app closes' }, { kind: 'phone', text: 'Note', parts: [{ kind: 'row', text: 'empty', look: 'gone' }], mark: 'no' }], caption: 'The note is gone. The translator must write the note again.' },
  fix: { scene: [{ kind: 'phone', text: 'Note', parts: [{ kind: 'row', text: 'My note' }] }, { kind: 'arrow', text: 'app closes' }, { kind: 'phone', text: 'Note', parts: [{ kind: 'row', text: 'My note' }], mark: 'ok' }], caption: 'The phone keeps the translator’s note.' }
});
const change = (f: (p: CardPicture) => void) => { const p = good(); f(p); return p; };
/** A picture with the piece at the left of its first scene. */
const withPiece = (piece: unknown) => change((p) => { p.now.scene[0] = piece as never; });

describe('the shape of a picture', () => {
  it('takes a good one, and every example that Claude gets', () => {
    expect(pictureProblems(good(), wordsOf(CARD))).toEqual([]);
    for (const e of EXAMPLES) expect(pictureProblems(e.picture, e.card), e.card).toEqual([]);
  });

  it('shows every piece and every part in the examples', () => {
    const pieces = EXAMPLES.flatMap((e) => [e.picture.now, e.picture.fix]).flatMap((s) => s.scene) as CardPicture['now']['scene'];
    expect([...new Set(pieces.map((p) => p.kind))].sort()).toEqual(Object.keys(PIECES).sort());
    expect([...new Set(pieces.flatMap((p) => p.parts ?? []).map((p) => p.kind))].sort()).toEqual(Object.keys(PARTS).sort());
  });

  it('refuses what is not a picture', () => {
    for (const bad of [null, 'x', [], {}, { ...good(), extra: 1 }, change((p) => { delete (p as Partial<CardPicture>).fix; }), change((p) => { p.now.scene = []; }), change((p) => { p.now.scene = Array.from({ length: 4 }, () => ({ kind: 'box', text: 'A' })); }),
      change((p) => { (p.now as unknown as Record<string, unknown>).html = '<b>'; }), change((p) => { p.say = 7 as never; }), change((p) => { p.now.caption = ' '; }), change((p) => { p.fix.caption = 'x '.repeat(200); })]) expect(shapeProblems(bad), JSON.stringify(bad)?.slice(0, 60)).not.toEqual([]);
  });

  it('refuses a piece, a part, a field, a look or a mark that is not in the list, also one that every object has', () => {
    for (const bad of [{ kind: 'image', text: 'A' }, { kind: 'constructor', text: 'A' }, { kind: '__proto__' }, null, { kind: 'box' }, { kind: 'box', text: 'A', onclick: 'x' }, { kind: 'box', text: 'A', look: 'cut' }, { kind: 'box', text: 'A', mark: 'maybe' }, { kind: 'speech', text: 'A', mark: 'ok' },
      { kind: 'box', text: 'A', parts: [{ kind: 'toString' }] }, { kind: 'box', text: 'A', parts: [{ kind: 'row', text: 'A', look: 'on' }] }, { kind: 'box', text: 'A', parts: [{ kind: 'bar', full: 101 }] }, { kind: 'box', text: 'A', parts: [{ kind: 'bar', full: '10' }] },
      { kind: 'box', text: 'A', parts: Array.from({ length: 5 }, () => ({ kind: 'sound' })) }, { kind: 'person', text: 'A', parts: [{ kind: 'sound' }, { kind: 'sound' }] }, { kind: 'arrow', text: 'starts a scene' }]) expect(shapeProblems(withPiece(bad)), JSON.stringify(bad)).not.toEqual([]);
  });

  it('refuses text that does not fit: too long, a long word, a line end or a hidden letter', () => {
    for (const text of ['A title that is much too long', 'Internationalization', 'two\nlines', 'a\u202eb', '']) expect(shapeProblems(withPiece({ kind: 'box', text })), text).not.toEqual([]);
    expect(new TextEncoder().encode(JSON.stringify(good())).length).toBeLessThan(PICTURE_BYTES);
  });

  it('never shows an address, a link, a phone number, an issue, a pull request or how the app hides', () => {
    for (const said of ['ana@example.org gets it.', 'Open https://x.example now.', 'Go to langquest.org now.', 'Call +1 555 010 2222 now.', 'LAN-12 is open.', 'Read PR 1634 first.', 'The calculator opens.']) expect(shapeProblems(change((p) => { p.now.caption = said; })), said).not.toEqual([]);
  });
});

describe('the words of a picture', () => {
  const problems = (f: (p: CardPicture) => void, words = wordsOf(CARD)) => wordProblems(change(f), words);
  it('starts from a person, in the words of the card standard', () => {
    expect(problems((p) => { p.say = 'A translator writes a note.'; })).not.toEqual([]);
    expect(problems((p) => { p.say = 'Let’s say a job fails on the server.'; })).not.toEqual([]);
    expect(problems((p) => { p.now.caption = 'The payload is null for the translator.'; })).not.toEqual([]);
    expect(problems((p) => { p.now.caption = 'It is gone.'; })).not.toEqual([]);
    expect(problems((p) => { p.fix.caption = 'The fix keeps the note.'; })).not.toEqual([]);
    expect(problems((p) => { p.fix = structuredClone(p.now); })).not.toEqual([]);
  });
  it('says no number that the card does not say, but may name a part 3', () => {
    const row = (text: string) => (p: CardPicture) => { p.now.scene[0]!.parts = [{ kind: 'row', text }]; };
    expect(problems((p) => { p.now.caption = 'The translator loses 30 notes.'; })).toEqual([expect.stringContaining('Says 30')]);
    expect(problems((p) => { p.now.caption = 'The translator loses 30 notes.'; }, 'All 30 notes are lost.')).toEqual([]);
    expect(problems(row('waits 2 minutes'))).toEqual([expect.stringContaining('Says 2')]);
    expect(problems(row('waits 2 minutes'), 'The phone waits up to two minutes.')).toEqual([]);
    expect(problems(row('Lost 3 parts'))).toEqual([expect.stringContaining('Says 3')]);
    for (const label of ['Part 3 lost', 'Part 3', '3', '1. Record']) expect(problems(row(label)), label).toEqual([]);
  });
});

describe('the job that draws', () => {
  /** Sessions that give these answers in turn, and a camera that finds these problems. */
  function studio(answers: (string | null)[], cannot: string[][] = []) {
    const asked: { system: string; content: string | { type: string; text?: string }[] }[] = [];
    return { asked, ask: async (how: never) => { asked.push(how); return answers.shift() ?? null; }, shot: async () => ({ image: Buffer.from('png'), problems: cannot.shift() ?? [] }) };
  }
  const yes = '{"seen":"A note is lost.","good":true,"wrong":[]}', no = '{"seen":"?","good":false,"wrong":["The arrow points the wrong way."]}', drawn = JSON.stringify(good());

  it('keeps a picture that a second session finds true and clear', async () => {
    const s = studio([drawn, yes]);
    expect(await drawCard(CARD, s)).toMatchObject({ picture: good() });
    expect(s.asked.map((a) => a.system)).toEqual([DRAW_SYSTEM, LOOK_SYSTEM]);
    // The one that looks gets the image and the card's words, and not the data of the picture.
    expect(JSON.stringify(s.asked[1]!.content)).not.toContain('scene');
    expect(s.asked[1]!.content).toEqual([expect.objectContaining({ type: 'image' }), { type: 'text', text: expect.stringContaining('The note is gone.') }]);
  });

  it('draws one more time with what was wrong, and then leaves the card without a picture', async () => {
    const s = studio([drawn, no, drawn, yes]);
    expect((await drawCard(CARD, s)).picture).toEqual(good());
    expect(s.asked[2]!.content).toContain('The arrow points the wrong way.');
    const twice = studio([drawn, no, drawn, no, drawn, yes]);
    expect((await drawCard(CARD, twice)).picture).toBe(null);
    expect(twice.asked).toHaveLength(2 * LIMITS.draws);
    const bad = studio(['no JSON', drawn], [['"Note" does not fit']]);
    expect((await drawCard(CARD, bad)).picture).toBe(null);
    expect(bad.asked).toHaveLength(2);
  });

  it('says none when no true picture is possible, and waits for the next run when a session gave no answer', async () => {
    expect(await drawCard(CARD, studio(['{"none":"The card does not say what people see."}']))).toMatchObject({ picture: null });
    expect(await drawCard(CARD, studio([null]))).toMatchObject({ stopped: true });
    expect(await drawCard(CARD, studio([drawn, null]))).toMatchObject({ stopped: true });
  });

  it('reads an answer with words around the JSON, and never takes an answer it cannot read for a yes', () => {
    expect(jsonOf('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(jsonOf('none')).toBe(null);
    expect(wrongOf(yes)).toEqual([]);
    expect(wrongOf(no)).toEqual(['The arrow points the wrong way.']);
    expect(wrongOf('{"good":false}')).toHaveLength(1);
    expect(wrongOf('{"good":"yes"}')).toBe(null);
    expect(wrongOf('looks good')).toBe(null);
  });

  it('gives a session no tool, no file and no settings, and the card’s words only on standard input', () => {
    const args = sessionArgs({ model: 'opus', effort: 'low', system: DRAW_SYSTEM });
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('');
    expect(args).toEqual(expect.arrayContaining(['--strict-mcp-config', '--no-session-persistence', 'dontAsk']));
    expect(args.join(' ')).not.toContain('Notes get lost');
    expect(drawPrompt(CARD)).toContain('What people see: A translator writes a note offline');
    expect(drawPrompt({ ...CARD, words: { title: 'A' } })).toContain('no solution yet');
  });

  it('teaches every piece and part, and draws the page with no address outside it', () => {
    for (const kind of [...Object.keys(PIECES), ...Object.keys(PARTS)]) expect(DRAW_SYSTEM).toMatch(new RegExp(`^- ${kind}: .*It shows [a-z"]`, 'm'));
    expect(DRAW_SYSTEM).not.toContain('undefined');
    expect(picturePage(good())).not.toMatch(/https?:|<script|<link|url\(/);
  });

  it('works on some cards side by side and on each one once, as many as the Worker hands out', async () => {
    let now = 0, most = 0;
    const done: number[] = [];
    await each([1, 2, 3, 4, 5, 6, 7], 3, async (n: number) => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 2)); now--; done.push(n); });
    expect([most, done.sort()]).toEqual([3, [1, 2, 3, 4, 5, 6, 7]]);
    expect(CARDS_A_RUN).toBe(DOOR_CARDS);
  });
});
