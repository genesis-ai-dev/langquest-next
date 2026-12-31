import { describe, expect, it } from 'vitest';
import { affected, changedKeys, filmFiles, lines, names, namesOf, walksOf, type Video } from './affected';
import type { Files } from './screens';

const files = (map: Record<string, string>): Files => ({ read: (f) => map[f] ?? null });
const APP = `import * as work from './src/screens/work';
import * as home from './src/screens/home';
const SCREENS = {
  workspace: work.Workspace,
  home: home.Home,
};
`;
const base: Record<string, string> = {
  'apps/mobile/App.tsx': APP,
  'apps/mobile/src/screens/work.tsx': "import { t } from '../i18n';\nexport const Workspace = 1;",
  'apps/mobile/src/screens/home.tsx': "import { t } from '../i18n';\nexport const Home = 1;",
  'apps/mobile/src/i18n/index.ts': 'export const t = 1;',
  'apps/mobile/src/i18n/en.json': JSON.stringify({ passage: { done: 'Done', record: 'Record part {{n}}' }, home: { open: 'Open the organization' } }),
  'apps/mobile/src/i18n/fr.json': JSON.stringify({ passage: { done: 'Terminé', record: 'Enregistrer la partie {{n}}' }, home: { open: "Ouvrir l'organisation" } }),
  'e2e/tutorials/record.ts': "import { button } from './workspace';\nconst steps = [button(page, 'Done'), button(page, `Record part 1`)];",
  'e2e/tutorials/home-tour.ts': "import { uiText } from './ui';\nconst s = uiText('home.open');",
  'e2e/tutorials/workspace.ts': "import { inUi } from './ui';\nexport const button = 1;",
  'e2e/tutorials/ui.ts': 'export const inUi = 1;'
};
const videos: Video[] = [
  { id: 'record', steps: [{ screen: 'workspace' }] },
  { id: 'home-tour', steps: [{ screen: 'home' }], notIn: ['es'] },
  { id: 'staff-only', steps: [{ screen: 'home' }], staff: true }
];
const LANGUAGES = ['en', 'fr', 'es'];
const run = (changes: Record<string, string>) => {
  const after = { ...base, ...changes };
  const found = affected(videos, Object.keys(changes), files(base), files(after), LANGUAGES);
  return Object.fromEntries([...found].map(([id, w]) => [id, [...w.languages].sort().join(',')]));
};

describe('affected: which videos a change may break', () => {
  it('reads a catalog by dotted keys and finds what changed', () => {
    const before = lines(base['apps/mobile/src/i18n/en.json']!);
    expect(before.get('passage.done')).toBe('Done');
    const after = new Map(before).set('passage.done', 'Keep');
    after.delete('home.open');
    expect(changedKeys(before, after)).toEqual(['home.open', 'passage.done']);
    expect(lines('not json').size).toBe(0);
  });

  it('names a line by its key, the longest piece of its English words, or a short line quoted whole', () => {
    expect(namesOf('passage.record', ['Record part {{n}}'])).toEqual({ pieces: ['Record part'], quoted: ['passage.record'] });
    const ok = namesOf('ok', ['OK']);
    expect(names("button(page, 'OK')", ok)).toBe(true);
    expect(names('LOOK AT THIS', ok)).toBe(false);
  });

  it('follows a script into the film files it imports', () => {
    expect([...filmFiles(files(base), 'record')].sort()).toEqual(['e2e/tutorials/record.ts', 'e2e/tutorials/ui.ts', 'e2e/tutorials/workspace.ts']);
  });

  it('walks a video in every language when its script or a film file it imports changed', () => {
    expect(run({ 'e2e/tutorials/record.ts': base['e2e/tutorials/record.ts'] + '\n// more' })).toEqual({ record: 'en,es,fr' });
    // A video not filmed in a language is not walked in it.
    expect(run({ 'e2e/tutorials/ui.ts': 'export const inUi = 2;' })).toEqual({ record: 'en,es,fr', 'home-tour': 'en,fr' });
  });

  it("walks a video when a screen it shows changed its own code, and never a staff video", () => {
    expect(run({ 'apps/mobile/src/screens/home.tsx': "import { t } from '../i18n';\nexport const Home = 2;" })).toEqual({ 'home-tour': 'en,fr' });
  });

  it('walks a video whose script names a changed line: in every language for English, in its own language for another', () => {
    const en = JSON.parse(base['apps/mobile/src/i18n/en.json']!);
    expect(run({ 'apps/mobile/src/i18n/en.json': JSON.stringify({ ...en, passage: { ...en.passage, done: 'Keep' } }) })).toEqual({ record: 'en,es,fr' });
    const fr = JSON.parse(base['apps/mobile/src/i18n/fr.json']!);
    expect(run({ 'apps/mobile/src/i18n/fr.json': JSON.stringify({ ...fr, home: { open: "ouvrir l'organisation" } }) })).toEqual({ 'home-tour': 'fr' });
    // A line no script names walks nothing.
    expect(run({ 'apps/mobile/src/i18n/fr.json': JSON.stringify({ ...fr, other: 'Autre' }) })).toEqual({});
  });

  it("walks every video in every language when the code that writes the app's words changed (as pull requests 1079 and 1082 did)", () => {
    expect(run({ 'apps/mobile/src/i18n/index.ts': 'export const t = 2;' })).toEqual({ record: 'en,es,fr', 'home-tour': 'en,fr' });
  });

  it('walks every video when the code that plays them and moves the light changed', () => {
    expect(run({ 'e2e/tutorials/film.ts': 'export {};' })).toEqual({ record: 'en,es,fr', 'home-tour': 'en,fr' });
  });

  it('gives one walk for each language with videos', () => {
    const found = affected(videos, ['e2e/tutorials/ui.ts'], files(base), files({ ...base, 'e2e/tutorials/ui.ts': 'x' }), LANGUAGES);
    expect(walksOf(found, LANGUAGES)).toEqual([
      { language: 'en', videos: 'home-tour record' }, { language: 'fr', videos: 'home-tour record' }, { language: 'es', videos: 'record' }
    ]);
    expect(walksOf(new Map(), LANGUAGES)).toEqual([]);
  });
});
