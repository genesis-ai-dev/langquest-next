import { describe, expect, it } from 'vitest';
import { MORE_LOGIC } from '../src/pageMore';
import { page } from '../src/page';
import { ROADMAP_LOGIC, ROADMAP_SCRIPT } from '../src/pageRoadmap';
import { roadmapAlerts, type Roadmap } from '../src/sources/roadmap';

/** The Roadmap page (docs/roadmap.md): the items with how important people said they are, and the suggestions to answer. */
type Row = Record<string, unknown>;
const logic = new Function(`${ROADMAP_LOGIC}; return { rmOrder, rmBarParts, rmItemAction, rmTotal, rmWrote, rmFileItems, rmFileSummary, rmOpensSaved, rmSuggestionSaid, rmRefused };`)() as {
  rmOpensSaved: (action: Row) => boolean;
  rmSuggestionSaid: (decision: string) => string;
  rmRefused: (message: string) => string;
  rmOrder: (items: Row[]) => Row[];
  rmBarParts: (counts: number[]) => { k: number; x: number; w: number }[];
  rmItemAction: (id: string, state: string, title: string, body: string, issue: string, picture?: string | null) => Row;
  rmTotal: (i: Row) => number;
  rmWrote: (i: Row) => number;
  rmFileItems: (text: string, existing: Row[]) => { add: Row[]; skipped: string[]; errors: string[] };
  rmFileSummary: (added: number, skipped: string[], errors: string[]) => string;
};

/** The drawing code with the page's helpers as plain stand-ins. */
const draw = new Function(`
  ${MORE_LOGIC}
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const when = (iso) => iso ? 'then' : 'never', num = String, day = () => 'Nov 20', stat = (v, l) => '<b>' + v + ' ' + l + '</b>', NOW = '', LAST_DAY = '';
  const RENDER = {}, results = {}, document = { addEventListener() {} };
  ${ROADMAP_LOGIC}
  ${ROADMAP_SCRIPT}
  return { html: roadmapHtml, open: (id) => { rmOpen = id; } };
`)() as { html: (d: Roadmap) => string; open: (id: string | null) => void };

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const item = (id: string, over: Partial<Roadmap['items'][number]> = {}): Roadmap['items'][number] => ({
  id, state: 'planned', title: 'Item ' + id.slice(0, 1), body: '', issue: null, picture: null, doneAt: null, at: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
  counts: [0, 0, 0, 0], notes: [], ...over
});
const data = (over: Partial<Roadmap> = {}): Roadmap => ({ items: [], suggestions: [], day: 0, dayMax: 1000, ...over });

// LAN-419: the page's saves change the public roadmap, so what a save answers and what a refused one says are tested.
describe('a save on the Roadmap page', () => {
  it('opens the item saved, and the new item a suggestion made, but not an item a suggestion was added to', () => {
    expect(logic.rmOpensSaved({ kind: 'roadmap-item', id: 'new' })).toBe(true);
    expect(logic.rmOpensSaved({ kind: 'roadmap-suggestion', decision: 'new' })).toBe(true);
    expect(logic.rmOpensSaved({ kind: 'roadmap-suggestion', decision: 'add' })).toBe(false);
    expect(logic.rmOpensSaved({ kind: 'roadmap-suggestion', decision: 'hide' })).toBe(false);
  });

  it('says what a suggestion\'s answer did', () => {
    expect(logic.rmSuggestionSaid('new')).toBe('It is a new item under consideration. Change its words, then save.');
    expect(logic.rmSuggestionSaid('add')).toBe('Added to the item.');
    expect(logic.rmSuggestionSaid('hide')).toBe('Hidden.');
  });

  it('asks a signed-out admin to sign in and save again, and else says the server\'s reason', () => {
    expect(logic.rmRefused('Signed out')).toBe('You are signed out. Sign in, then save again.');
    expect(logic.rmRefused('Not an admin')).toBe('Not an admin');
  });
});

describe('the Roadmap page', () => {
  it('puts the most critical item first, then the most answered, then the newest', () => {
    const order = logic.rmOrder([
      item(A, { counts: [5, 5, 5, 0] }),
      item(B, { counts: [0, 0, 0, 1] }),
      item('33333333-3333-4333-8333-333333333333', { counts: [5, 5, 5, 0], at: '2026-11-20T00:00:00Z' })
    ] as unknown as Row[]);
    expect(order.map((i) => String(i.id).slice(0, 1))).toEqual(['2', '3', '1']);
  });

  it('draws the bar critical first, out of 100, and nothing for an item nobody answered', () => {
    expect(logic.rmBarParts([1, 0, 1, 2])).toEqual([{ k: 3, x: 0, w: 50 }, { k: 2, x: 50, w: 25 }, { k: 0, x: 75, w: 25 }]);
    expect(logic.rmBarParts([0, 0, 0, 0])).toEqual([]);
    expect(logic.rmTotal({ counts: [1, 2, 3, 4] })).toBe(10);
    expect(logic.rmWrote({ notes: [{ words: 'x' }, { words: null }] })).toBe(1);
  });

  it('sends a new item with no id, an issue in capitals, and the picture only when it changed', () => {
    expect(logic.rmItemAction('new', 'considering', ' Map ', ' ', ' lan-12 ')).toEqual({ kind: 'roadmap-item', id: null, state: 'considering', title: 'Map', body: '', issue: 'LAN-12' });
    expect(logic.rmItemAction(A, 'done', 'Map', 'Text', '', null)).toEqual({ kind: 'roadmap-item', id: A, state: 'done', title: 'Map', body: 'Text', issue: null, picture: null });
  });

  it('shows suggestions with their email for the team, escaped, and the board by part', () => {
    const d = data({
      items: [item(A, { title: 'Clean <noise>', counts: [0, 1, 0, 2] }), item(B, { state: 'hidden', title: 'Old' })],
      suggestions: [{ id: B, importance: 3, words: 'Dark <pages>', email: 'a@b.org', language: 'fr', at: '2026-11-27T00:00:00Z' }],
      day: 3
    });
    draw.open(null);
    const html = draw.html(d);
    expect(html).toContain('Clean &#60;noise&#62;');
    expect(html).not.toContain('<noise>');
    expect(html).toContain('Dark &#60;pages&#62;');
    expect(html).toContain('href="mailto:a@b.org"');
    expect(html).toContain(`data-rm-sug="${B}" data-rm-do="new"`);
    expect(html).toContain('Hidden (1)');
    expect(html).toContain('<b>1 suggestions wait</b>');
    expect(html).not.toContain('rmedit');
  });

  it('opens an item in the editor with its counts and notes, and a new one empty', () => {
    const d = data({ items: [item(A, { counts: [1, 2, 3, 4], notes: [{ importance: 3, words: 'We need it', email: null, language: 'en', at: '2026-11-27T00:00:00Z', suggestion: false }] })] });
    draw.open(A);
    const html = draw.html(d);
    expect(html).toContain(`id="rm-title-${A}"`);
    expect(html).toContain('What people wrote (1)');
    expect(html).toContain('We need it');
    draw.open('new');
    const fresh = draw.html(d);
    expect(fresh).toContain('id="rm-title-new"');
    expect(fresh).not.toContain('What people wrote');
    draw.open(null);
  });

  it('warns about suggestions that wait and a day at the cap', () => {
    expect(roadmapAlerts(data())).toEqual([]);
    const one = roadmapAlerts(data({ suggestions: [{ id: A, importance: 1, words: 'x', email: null, language: 'en', at: '' }] }));
    expect(one.map((a) => [a.level, a.key])).toEqual([['watch', 'roadmap-suggestions']]);
    expect(one[0]!.text).toContain('1 roadmap suggestion waits');
    expect(roadmapAlerts(data({ day: 1000 })).map((a) => a.key)).toEqual(['roadmap-full']);
  });

  it('is on the dashboard page', async () => {
    const html = await page({ supabaseUrl: 'https://x.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain('RENDER.roadmap');
    expect(html).toContain('.rmboard');
  });

  it('reads a dropped file of items as new items, with the parts named either way', () => {
    const file = JSON.stringify([
      { kind: 'roadmap-item', id: null, state: 'progress', issue: 'lan-239', title: ' Map folders ', body: 'Add folders.' },
      { state: 'Under consideration', title: 'USB backup', text: 'Copy to a drive.' },
      { state: 'done', title: 'Clearer recordings' }
    ]);
    const { add, skipped, errors } = logic.rmFileItems(file, []);
    expect(errors).toEqual([]);
    expect(skipped).toEqual([]);
    expect(add).toEqual([
      { kind: 'roadmap-item', id: null, state: 'progress', title: 'Map folders', body: 'Add folders.', issue: 'LAN-239' },
      { kind: 'roadmap-item', id: null, state: 'considering', title: 'USB backup', body: 'Copy to a drive.', issue: null },
      { kind: 'roadmap-item', id: null, state: 'done', title: 'Clearer recordings', body: '', issue: null }
    ]);
  });

  it('skips a title the board has already, and the same title twice in one file', () => {
    const file = JSON.stringify({ items: [{ state: 'planned', title: 'Written translation' }, { state: 'planned', title: 'Lock the app' }, { state: 'done', title: 'lock the app' }] });
    const { add, skipped } = logic.rmFileItems(file, [{ title: 'Written Translation' }]);
    expect(add.map((a) => a.title)).toEqual(['Lock the app']);
    expect(skipped).toEqual(['Written translation', 'lock the app']);
  });

  it('says which items it cannot add, and adds the rest', () => {
    const file = JSON.stringify([{ state: 'planned' }, { state: 'soon', title: 'A' }, { state: 'planned', title: 'B', issue: 'nope' }, { state: 'planned', title: 'x'.repeat(121) }, { state: 'planned', title: 'C', body: 'y'.repeat(2001) }, 7, { state: 'planned', title: 'Good' }]);
    const { add, errors } = logic.rmFileItems(file, []);
    expect(add.map((a) => a.title)).toEqual(['Good']);
    expect(errors).toHaveLength(6);
    expect(errors[0]).toBe('Item 1 has no title.');
    expect(errors[1]).toContain('no part we know');
  });

  it('refuses a file that is not JSON or holds no list', () => {
    expect(logic.rmFileItems('{nope', []).errors).toEqual(['The file is not JSON.']);
    expect(logic.rmFileItems('{"a":1}', []).errors).toEqual(['The file has no list of items.']);
  });

  it('sums up what a file did', () => {
    expect(logic.rmFileSummary(1, [], [])).toBe('Added 1 item.');
    expect(logic.rmFileSummary(3, ['A'], ['Item 2 has no title.'])).toBe('Added 3 items. Skipped 1 the board has already: A. Not added: Item 2 has no title.');
  });

  it('draws the drop box for a file of items', () => {
    const html = draw.html(data());
    expect(html).toContain('id="rm-drop"');
    expect(html).toContain('accept=".json,application/json"');
  });
});
