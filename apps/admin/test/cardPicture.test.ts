import { describe, expect, it } from 'vitest';
import { EXAMPLES } from '../../../scripts/card-picture-examples.mjs';
import { PARTS, PIECES, type CardPicture } from '../../../scripts/card-picture.mjs';
import { PICTURE_CSS, PICTURE_LOGIC } from '../src/pageCardPicture';
import { ISSUE_LOGIC, ISSUE_SCRIPT } from '../src/pageIssues';
import { page } from '../src/page';
import { picturesOf } from '../src/sources/ops';

// The picture on an issue's card (docs/card-words.md "The picture on a card"): data from Claude, drawn by the page.

type Row = Record<string, unknown>;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const { pictureHtml } = new Function('esc', `${PICTURE_LOGIC}; return { pictureHtml };`)(esc) as { pictureHtml: (p: unknown, labels: string[]) => string };
/** The issue cards' code, over what the page holds of the user issues. */
const cards = (data: Row | null) => new Function('esc', 'userIssuesData', `const document = { addEventListener() {}, getElementById() { return null; } };
  ${ISSUE_LOGIC}
  ${ISSUE_SCRIPT}
  return { issuePicture, faceCard };`)(esc, () => data) as {
  issuePicture: (issue: string | null, o: { fixed?: boolean; over?: boolean }) => string; faceCard: (c: Row) => string;
};
const PICTURE = EXAMPLES[0]!.picture as CardPicture;
const LABELS = ['Today', 'With the fix'];
/** A picture with only this piece at the left, and the HTML of its first scene. */
const sceneOf = (piece: unknown) => /<div class="dw-scene" aria-hidden="true">(.*?)<\/div><figcaption>/.exec(pictureHtml({ say: 's', now: { scene: [piece], caption: 'c' }, fix: { scene: [], caption: 'd' } }, LABELS))![1]!;

describe('drawing a picture', () => {
  it('draws every piece, part, look and mark of the list, each in its own way', () => {
    const seen = new Set<string>();
    for (const [kind, rule] of Object.entries(PIECES)) for (const more of [{}, ...rule.looks.map((look) => ({ look })), ...(rule.mark ? [{ mark: 'ok' }, { mark: 'no' }] : [])]) seen.add(sceneOf({ kind, text: 'A', ...more }));
    for (const [kind, rule] of Object.entries(PARTS)) for (const more of [{}, ...rule.looks.map((look) => ({ look })), ...(rule.mark ? [{ mark: 'ok' }, { mark: 'no' }] : [])]) seen.add(sceneOf({ kind: 'box', text: 'A', parts: [{ kind, text: 'A', full: 40, ...more }] }));
    const ways = [...Object.values(PIECES), ...Object.values(PARTS)].reduce((n, r) => n + 1 + r.looks.length + (r.mark ? 2 : 0), 0);
    // A plain box stands for the list of parts too, so nothing is drawn twice.
    expect(seen.size).toBe(ways);
    expect([...seen].every((html) => html.startsWith('<div class="dw-in'))).toBe(true);
  });

  it('has a rule in its style for every class that it draws', () => {
    const drawn = new Set(EXAMPLES.flatMap((e) => [...pictureHtml(e.picture, LABELS).matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1]!.split(' '))));
    expect([...drawn].filter((c) => !PICTURE_CSS.includes('.' + c)).filter((c) => !['dw-now', 'ok'].includes(c))).toEqual([]);
  });

  it('escapes every text, and puts no word of the picture in a class', () => {
    const bad = '<img src=x onerror="a()">';
    const html = pictureHtml({ say: bad, now: { caption: bad, scene: Object.keys(PIECES).map((kind) => ({ kind, text: bad, look: bad, mark: bad, parts: Object.keys(PARTS).map((k) => ({ kind: k, text: bad, small: bad, look: bad, mark: bad, full: bad })) })) }, fix: { caption: bad, scene: [] } }, LABELS);
    expect(html).not.toContain('<img');
    expect(html).not.toMatch(/(?:class|width|viewBox)="[^"]*(?:img|#60)/);
    expect(html.split('&#60;img').length - 1).toBeGreaterThan(20);
  });

  it('draws nothing for a kind it does not know, also one that every object has', () => {
    for (const piece of [{ kind: 'constructor', text: 'A' }, { kind: 'video' }, null, 'x']) expect(sceneOf(piece)).toBe('');
    expect(sceneOf({ kind: 'box', text: 'A', parts: [{ kind: 'toString' }, null] })).toBe(sceneOf({ kind: 'box', text: 'A' }));
    for (const none of [null, undefined, {}]) expect(pictureHtml(none, LABELS)).toBe('');
  });

  it('has no style attribute, which the page’s security rule would block', async () => {
    for (const e of EXAMPLES) expect(pictureHtml(e.picture, LABELS)).not.toMatch(/\sstyle=|\son\w+=/);
    expect(await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text()).toContain(PICTURE_CSS);
  });

  it('says the sentence and the two captions as text, and hides the drawing from a screen reader', () => {
    const html = pictureHtml(PICTURE, LABELS);
    const read = html.replace(/<div class="dw-scene" aria-hidden="true">.*?(?=<figcaption>)/g, '').replace(/<[^>]+>/g, '|').split('|').filter(Boolean);
    expect(read).toEqual([PICTURE.say, 'Today', PICTURE.now.caption, 'With the fix', PICTURE.fix.caption].map(esc));
  });
});

describe('the picture on a card', () => {
  const held = (open = true) => ({ pictures: { 'LAN-1': { picture: PICTURE, open } } });
  const names = (html: string) => [...html.matchAll(/<b>([^<]+)<\/b><div class="dw-scene/g)].map((m) => m[1]);

  it('names its two sides after what is true now', () => {
    const { issuePicture } = cards(held());
    expect(names(issuePicture('LAN-1', { fixed: true }))).toEqual(['Today', 'With the fix']);
    expect(names(issuePicture('LAN-1', {}))).toEqual(['Today', 'What should happen']);
    expect(names(issuePicture('LAN-1', { fixed: true, over: true }))).toEqual(['Before', 'With the fix']);
    expect(names(cards(held(false)).issuePicture('LAN-1', { fixed: true }))).toEqual(['Before', 'With the fix']);
  });

  it('shows none for a card that has none for its present words, and before the page read the issues', () => {
    expect(cards(held()).issuePicture('LAN-2', {})).toBe('');
    expect(cards(held()).issuePicture('constructor', {})).toBe('');
    expect(cards(held()).issuePicture(null, {})).toBe('');
    expect(cards({}).issuePicture('LAN-1', {})).toBe('');
    expect(cards(null).issuePicture('LAN-1', {})).toBe('');
  });

  it('stands above the lines and the screenshots of the card, and changes nothing else on it', () => {
    const { faceCard, issuePicture } = cards(held());
    const face = { see: 'A note is lost.', todo: 'Nothing.', track: '<i>dots</i>' };
    const card = (more: Row) => faceCard({ title: 'T', card: 'LAN-1', pics: '<i>shots</i>', face: { ...face, ...more } });
    const picture = issuePicture('LAN-1', { fixed: true }), html = card({ picture });
    expect(html.indexOf('<i>dots</i>')).toBeLessThan(html.indexOf(picture));
    expect(html.indexOf(picture)).toBeLessThan(html.indexOf('<i>shots</i>'));
    expect(html.indexOf(picture)).toBeLessThan(html.indexOf('A note is lost.'));
    expect(html.replace(picture, '')).toBe(card({}));
  });

  it('reads only the pictures that keep the rules', () => {
    const broken = { ...PICTURE, now: { ...PICTURE.now, scene: [{ kind: 'image', text: 'A' }] } };
    expect(picturesOf({ 'LAN-1': { picture: PICTURE, open: true }, 'LAN-2': { picture: broken, open: true }, 'LAN-3': null, 'LAN-4': { open: true }, 'LAN-5': { picture: PICTURE } }))
      .toEqual({ 'LAN-1': { picture: PICTURE, open: true }, 'LAN-5': { picture: PICTURE, open: false } });
    for (const none of [null, undefined, 'x']) expect(picturesOf(none)).toEqual({});
  });
});
