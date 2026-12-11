// Names from the language list for codes the app cannot name
// (src/reference/listNamesModel.ts, Caleb 2026-12-09: "RMY, CAK ... should
// really use the language names").
import { describe, expect, it } from 'vitest';
import { addListNames, forgetAsked, keptListName, listName, listNamesVersion, namesFromRows, subscribeListNames, takeWanted } from '../src/reference/listNamesModel';
import { knownLanguageLabel, languageLabel } from '../src/reference/languages';

describe("the language list's names", () => {
  it("takes a language's name before a dialect's, never a family's", () => {
    // Why: Glottolog files "nep" under a family (Eastern Pahari), and one
    // code can name a language and one of its dialects.
    expect(namesFromRows([
      { unique_identifier: 'RMY', languoid: { name: 'Vlax Romani', level: 'language', active: true } },
      { unique_identifier: 'cak', languoid: [{ name: 'Some dialect', level: 'dialect', active: true }] },
      { unique_identifier: 'cak', languoid: { name: 'Kaqchikel', level: 'language', active: true } },
      { unique_identifier: 'nep', languoid: { name: 'Eastern Pahari', level: 'family', active: true } },
      { unique_identifier: 'old', languoid: { name: 'Gone', level: 'language', active: false } }
    ])).toEqual({ rmy: 'Vlax Romani', cak: 'Kaqchikel' });
  });

  it('notes a code it cannot name once, and names it when the list answers', () => {
    // Why: every list of languages showed bare codes for the ~150 library
    // languages the app has no name for; a screen draws again when names come.
    let drawn = 0;
    const stop = subscribeListNames(() => { drawn++; });
    expect(listName('qqa')).toBeNull();
    expect(listName('qqa')).toBeNull();
    expect(listName('x-rasuwa-tamang')).toBeNull();
    expect(listName('en-US')).toBeNull();
    // A pending language someone asked to add (PR 980) has a LangQuest code
    // ("x-" and its name), and its name comes from the list too.
    expect(takeWanted()).toEqual(['qqa', 'x-rasuwa-tamang']);
    expect(takeWanted()).toEqual([]);
    const v = listNamesVersion();
    addListNames({ qqa: 'Qqa Language' });
    expect(drawn).toBe(1);
    expect(listNamesVersion()).toBe(v + 1);
    addListNames({ qqa: 'Qqa Language' });
    expect(drawn).toBe(1);
    expect(listName('QQA')).toBe('Qqa Language');
    stop();
  });

  it('asks again for codes whose answer did not come (offline)', () => {
    expect(listName('qqb')).toBeNull();
    expect(takeWanted()).toEqual(['qqb']);
    forgetAsked(['qqb']);
    expect(takeWanted()).toEqual(['qqb']);
  });

  it("is what languageLabel says when the app and the platform have no name", () => {
    addListNames({ qqc: 'Qqc Language' });
    expect(languageLabel('qqc')).toBe('Qqc Language');
    // The app's own names still come first.
    addListNames({ eng: 'Not English' });
    expect(languageLabel('eng')).toBe('English');
    expect(languageLabel('qqd')).toBe('QQD');
  });

  it('asks for no name a search only matches on', () => {
    // Why: Bible Brain's list has some 2,000 languages; naming each for search would make every phone read them all.
    takeWanted();
    expect(knownLanguageLabel('qqe')).toBe('QQE');
    expect(keptListName('qqe')).toBeNull();
    expect(takeWanted()).toEqual([]);
    addListNames({ qqe: 'Qqe Language' });
    expect(knownLanguageLabel('qqe')).toBe('Qqe Language');
  });
});
