import { describe, expect, it } from 'vitest';
import { appWords, catalog, closedWords, screenChecks } from './phone-checks';
import type { Seen } from './phone-eyes';

const seen = (o: Partial<Seen>): Seen => ({ kind: 'button', words: [], drawing: false, on: null, grey: false, value: '', hint: '', typing: false, x: 0, y: 0, w: 100, h: 48, fullW: 100, fullH: 48, inline: false, label: '', id: '', ...o });
const en = { a: { save: 'Save', ask: 'Ask someone to check it', left: 'You have {{count}} passages to record', same: 'LangQuest next to you', peer: 'Peer check' } };
const sw = { a: { save: 'Hifadhi', ask: 'Mwombe mtu aikague', left: 'Una vifungu {{count}} vya kurekodi', same: 'LangQuest next to you', peer: 'Ukaguzi' } };
const words = appWords(en, 'sw', sw);

describe('words left in English', () => {
  it('finds a whole sentence of the app that the language should have', () => {
    expect(words.english('Ask someone to check it')).toBe(true);
    expect(words.english('You have 12 passages to record')).toBe(true);
  });
  it('leaves out what may be right: a translated one, a team\'s own name, a string the catalog keeps, a person\'s words', () => {
    for (const w of ['Mwombe mtu aikague', 'Peer check', 'Save', 'LangQuest next to you', 'Verse 18 is too fast']) expect(words.english(w), w).toBe(false);
    expect(appWords(en, 'en', en).english('Ask someone to check it')).toBe(false);
  });
  it('reads the app\'s real catalogs', () => {
    const real = appWords(catalog('en'), 'sw', catalog('sw'));
    expect(real.english('Something went wrong (code E-7K2Q01). Nothing was lost.')).toBe(true);
    expect(real.english('Inapakia…')).toBe(false);
  });
});

describe('what is wrong on a screen', () => {
  it('finds a button under 48 pt, but no link inside a line of text, no piece of a recording and nothing with a mouse', () => {
    const small = seen({ words: ['Undo'], fullH: 30 });
    expect(screenChecks([small, seen({ words: ['Terms'], kind: 'link', inline: true, fullH: 17 }), seen({ words: ['Fine'], fullH: 47.6 }), seen({ words: ['2'], fullW: 14, fullH: 230 })], [], words)).toMatchObject([{ kind: 'small-target', words: 'Undo' }]);
    expect(screenChecks([small], [], words, false)).toEqual([]);
  });
  it('finds the app\'s own words when they are cut, and not a person\'s in a list', () => {
    expect(screenChecks([], [{ text: 'Mwombe mtu aikague', how: 'ellipsis', by: 0 }, { text: 'Trevor Both, Rita Reviewer', how: 'ellipsis', by: 0 }, { text: 'Luke', how: 'offscreen', by: 9 }], words).map((c) => c.words)).toEqual(['Mwombe mtu aikague', 'Luke']);
  });
});

describe('the settings that are closed to agents', () => {
  it('has their words from the app in every language', () => { expect(closedWords().length).toBeGreaterThan(16); });
});
