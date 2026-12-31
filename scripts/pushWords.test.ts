import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UI_LANGUAGES } from '@langquest-next/core';
import { PUSH_WORDS, pushWords } from '../server/pushWords';

/** What an alert says on the lock screen, in the app's language on that phone (server/pushWords.ts). */
const inbox = (code: string) => (JSON.parse(readFileSync(join(__dirname, `../apps/mobile/src/i18n/${code}.json`), 'utf8')) as { screens: { inbox_home: string } }).screens.inbox_home;

describe('the words of an alert', () => {
  it('are in every language of the app, each its own', () => {
    expect(Object.keys(PUSH_WORDS).sort()).toEqual(UI_LANGUAGES.map((l) => l.code).sort());
    expect(new Set(Object.values(PUSH_WORDS)).size).toBe(UI_LANGUAGES.length);
  });

  // Someone who reads "in your inbox" looks for the tab by that name.
  it.each(UI_LANGUAGES.map((l) => l.code))('call the Inbox what the app does (%s)', (code) => {
    expect(PUSH_WORDS[code].toLowerCase()).toContain(inbox(code).toLowerCase());
  });

  it('are English for a phone that said no language, or one the server has no words for', () => {
    for (const language of [null, undefined, '', 'xx', 'zh-Hant', 'toString', '__proto__']) expect(pushWords(language), String(language)).toBe(PUSH_WORDS.en);
    expect(pushWords('ar')).toBe(PUSH_WORDS.ar);
  });
});
