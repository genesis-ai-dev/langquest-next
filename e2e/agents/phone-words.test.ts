import { describe, expect, it } from 'vitest';
import type { Seen } from './phone-eyes';
import { filesFor } from './phone-files';
import { canRead, errorsShown, lineFor, listOf, notWritten, parseCommand, partsRead, screenName, type Line } from './phone-words';

const SCREEN = { width: 400, height: 800 };
const seen = (o: Partial<Seen>): Seen => ({ kind: 'button', words: [], drawing: false, on: null, grey: false, value: '', hint: '', typing: false, x: 0, y: 0, w: 100, h: 48, fullW: 100, fullH: 48, inline: false, label: '', id: '', ...o });
const WORK: Seen[] = [
  seen({ kind: 'title', words: ['My Work'], y: 10 }),
  seen({ drawing: true, x: 340, y: 10, w: 40, label: 'Help: explain this screen', id: 'header-help' }),
  seen({ words: ['Luke 13:1–9', 'Record · asked by Cora'], drawing: true, y: 300 }),
  seen({ words: ['Record'], drawing: true, y: 700 }),
  seen({ kind: 'field', hint: 'Search', y: 200 }),
  seen({ kind: 'text', words: ['0:12'], y: 500 })
];
const texts = (lines: readonly Line[]) => lines.map((l) => l.text);

describe('what a phone does not write', () => {
  it('is an address, a number or a page that could be a real person\'s', () => {
    for (const no of ['esther@gmail.com', 'Write to esther@church.or.ke, please.', '+254 712 345 678', 'call 0712-345-678', 'see www.bible.com/x', 'https://evil.example.io/a', 'a'.repeat(1001)]) expect(notWritten(no), no).toBeTruthy();
  });
  it('is no word, passage, date, code or invented address', () => {
    for (const yes of ['', 'Verse 18 is too fast', 'Luke 13:1-9, 14:15-24', '2026-12-31', 'quiet-river-4f2a', '483920', 'yusuf-ab12@example.test', 'Ask nora@example.com.', 'http://localhost:8787/invite#org=o', 'https://app.langquest.org/join']) expect(notWritten(yes), yes).toBeNull();
  });
});

describe('what an agent may ask of its phone', () => {
  it('reads each command', () => {
    expect(parseCommand(['look'])).toEqual({ do: 'look' });
    expect(parseCommand(['tap', '12'])).toEqual({ do: 'tap', at: 12 });
    expect(parseCommand(['tap', 'Create', 'Account'])).toEqual({ do: 'tap', at: 'Create Account' });
    expect(parseCommand(['tap', '"Create Account"'])).toEqual({ do: 'tap', at: 'Create Account' });
    expect(parseCommand(['type', '5', 'Hill', 'Team'])).toEqual({ do: 'type', at: 5, text: 'Hill Team' });
    // One number alone is what to write, a code for example.
    expect(parseCommand(['type', '4711'])).toEqual({ do: 'type', at: null, text: '4711' });
    expect(parseCommand(['type', '5', ''])).toEqual({ do: 'type', at: 5, text: '' });
    expect(parseCommand(['scroll', 'down'])).toEqual({ do: 'scroll', way: 'down', at: null });
    expect(parseCommand(['wait', '90'])).toEqual({ do: 'wait', seconds: 30 });
    expect(parseCommand(['hold', '3', '2.5s'])).toEqual({ do: 'hold', at: 3, seconds: 2.5 });
    expect(parseCommand(['drag', '3', 'to', '5'])).toEqual({ do: 'drag', at: 3, to: 5 });
    expect(parseCommand(['drag', '3', '40%'])).toEqual({ do: 'drag', at: 3, to: { along: 40 } });
    expect(parseCommand(['end', 'stuck', 'I', 'see', 'no', 'button.'])).toEqual({ do: 'end', how: 'stuck', why: 'I see no button.' });
  });

  it('says what is wrong with the rest, and does nothing a person cannot do', () => {
    for (const args of [[], ['goto', 'http://localhost:8787/me'], ['eval', '1'], ['tap'], ['type'], ['scroll', 'home'], ['wait', 'long'], ['hold', 'Record'], ['drag', '3'], ['end', 'done'], ['end', 'because']]) {
      expect(parseCommand(args), args.join(' ')).toHaveProperty('wrong');
    }
  });
});

describe('what a person gets to read', () => {
  it('gives the words on the screen, and never the hidden name of a drawing', () => {
    const list = texts(listOf(WORK, 'all', SCREEN));
    expect(list).toEqual([
      'title "My Work"', 'button (a drawing, no words) (90% across, 4% down)', 'button "Luke 13:1–9 · Record · asked by Cora"', 'button "Record"',
      'field with nothing in it (in grey: "Search") (13% across, 28% down)', 'words "0:12"'
    ]);
    expect(list.join()).not.toMatch(/Help|header-help/);
  });

  it('gives a person who reads no words drawings, places and numbers', () => {
    const list = texts(listOf(WORK, 'none', SCREEN));
    expect(list).toEqual([
      'button with a drawing (90% across, 4% down)', 'button "… 13:1–9"', 'button with a drawing (13% across, 91% down)',
      'field with nothing in it (13% across, 28% down)', 'words "0:12"'
    ]);
  });

  it('gives a person who reads a little the short words', () => {
    expect(texts(listOf(WORK, 'little', SCREEN))).toEqual(expect.arrayContaining(['title "My Work"', 'button "Luke 13:1–9"', 'button "Record"']));
    expect(canRead('Ask the Peer check team', 'little')).toBe(false);
    expect(canRead('这是一个没有空格的很长的句子，不是两个词，这个人读不了它', 'little')).toBe(false);
    expect(canRead('0:12 / 3', 'none')).toBe(true);
  });

  it('keeps passages and numbers inside a line that is too long to read', () => {
    const line = 'Maoni kuhusu Luke 14:15–24 · Tobali: sehemu 2 ni haraka (code E-7K2Q01)';
    expect(partsRead(line, 'little')).toEqual(['Luke 14:15–24', '2']);
    expect(partsRead(line, 'none')).toEqual(['14:15–24', '2']);
    expect(partsRead(line, 'all')).toEqual([line]);
    expect(partsRead('Asked for: 1 Wakorintho 13:4 today', 'little')).toEqual(['1 Wakorintho 13:4']);
    expect(partsRead('Ask the Peer check team', 'little')).toEqual([]);
    const lines = listOf([seen({ words: [line], drawing: true })], 'little', SCREEN);
    expect(texts(lines)).toEqual(['button "… Luke 14:15–24 … 2 …"']);
    expect(lineFor(lines, 'Luke 14:15–24', 'little')).toMatchObject({ n: 1 });
  });

  it('says what is on, off, grey and written, as it is drawn', () => {
    expect(texts(listOf([
      seen({ kind: 'switch', words: ['Notifications'], on: false }), seen({ words: ['Done'], grey: true }), seen({ kind: 'tab', words: ['Work'], on: true }),
      seen({ kind: 'field', value: '•••', typing: true }), seen({ w: 400, h: 800 })
    ], 'all', SCREEN))).toEqual(['switch "Notifications" (off)', 'button "Done" (grey)', 'tab "Work" (chosen)', 'field that holds "•••" (the cursor is here) (13% across, 3% down)', 'the dark part around this sheet']);
  });
});

describe('which thing a person means', () => {
  const lines = listOf(WORK, 'all', SCREEN);
  it('finds it by its number or its words, the button that says only that first', () => {
    expect(lineFor(lines, 3, 'all')).toMatchObject({ n: 3 });
    expect(lineFor(lines, 'record', 'all')).toMatchObject({ n: 4 });
    expect(lineFor(lines, 'luke 13', 'all')).toMatchObject({ n: 3 });
    expect(lineFor(lines, 99, 'all')).toHaveProperty('wrong');
  });
  it('asks when two things say it, and finds no hidden name', () => {
    const two = listOf([seen({ words: ['Remove'] }), seen({ words: ['Remove'], y: 60 })], 'all', SCREEN);
    expect(lineFor(two, 'Remove', 'all')).toMatchObject({ wrong: expect.stringContaining('1. button "Remove"; 2. button "Remove"') as string });
    expect(lineFor(lines, 'Help', 'all')).toHaveProperty('wrong');
    expect(lineFor(listOf(WORK, 'none', SCREEN), 'Record', 'none')).toHaveProperty('wrong');
  });
});

describe('what the record says of a screen', () => {
  it('names it by its topmost title', () => {
    expect(screenName([seen({ kind: 'title', words: ['Then'], y: 300 }), ...WORK])).toBe('My Work');
    expect(screenName([])).toBe('(no words)');
  });
  it('keeps the app\'s own error codes', () => {
    expect(errorsShown([seen({ kind: 'text', words: ['Something went wrong (code E-7K2Q01). Nothing was lost.'] }), seen({ words: ['E-mail'] })])).toEqual(['The screen says: Something went wrong (code E-7K2Q01). Nothing was lost.']);
  });
});

describe('the files on the phone', () => {
  it('gives the kind the app asks for, or none', () => {
    expect(filesFor('image/jpeg,image/png', false)?.map((f) => f.mimeType)).toEqual(['image/png']);
    expect(filesFor('', true)?.length).toBeGreaterThan(1);
    expect(filesFor('', false)).toHaveLength(1);
    expect(filesFor('video/mp4,video/webm', false)).toBeNull();
  });
});
