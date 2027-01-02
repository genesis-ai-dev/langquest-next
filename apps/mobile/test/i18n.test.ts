import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addCatalog, currentLanguage, showLanguage, t } from '../src/i18n';
import { elide } from '../src/i18n/elision';
import { formatClock, formatDay, formatNumber, joinAnd, nameInSentence } from '../src/i18n/format';
import { genitiveNames, joinGenitive } from '../src/i18n/genitive';
import { lowerOwnWords } from '../src/i18n/ownWords';
import { catalogFor, pickLanguage, UI_LANGUAGES } from '../src/i18n/languages';
import { fallbackRule } from '../src/i18n/plurals';
import { appFiles, findModuleScopeT, findUiText, keysNamed } from './uiText';
import { mergeWords } from '../scripts/mergeWords.cjs';

// The app's words (LAN-42, decisions.md 81): none written into the code,
// every key used and defined, and every language holding the same keys as
// English, with the plural forms that language needs. The Android phone's
// disguise keeps its words apart (src/disguise/i18n, decisions.md 171), so
// that an iPhone build carries none of them, and nearby sync keeps its own
// apart (src/nearby/i18n, decision 233), as backups do (src/backup/i18n), so
// that the web need not carry them on every visit; all are held to the same rules.

const ROOT = join(import.meta.dirname, '..');
const DIR = join(ROOT, 'src/i18n');
const DISGUISE_DIR = join(ROOT, 'src/disguise/i18n');
const NEARBY_DIR = join(ROOT, 'src/nearby/i18n');
const BACKUP_DIR = join(ROOT, 'src/backup/i18n');
const OWN_CONTENT_DIR = join(ROOT, 'src/ownContent/i18n');
type Tree = { [k: string]: string | Tree };
const catalog = (code: string, dir = DIR): Tree => JSON.parse(readFileSync(join(dir, `${code}.json`), 'utf8')) as Tree;

function leaves(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    if (typeof v === 'string') out.set(prefix + k, v);
    else for (const [kk, vv] of leaves(v, `${prefix}${k}.`)) out.set(kk, vv);
  }
  return out;
}

const PLURAL = /_(zero|one|two|few|many|other)$/;
/** English keys with plural forms folded: "map.passages_one" and "_other" are "map.passages". */
const basesOf = (keys: Map<string, string>) => new Set([...keys.keys()].map((k) => k.replace(PLURAL, '')));
const pluralsOf = (keys: Map<string, string>) => new Set([...keys.keys()].filter((k) => PLURAL.test(k)).map((k) => k.replace(PLURAL, '')));
const en = leaves(catalog('en'));
const enBases = basesOf(en);
const disguiseEn = leaves(catalog('en', DISGUISE_DIR));
const disguiseBases = basesOf(disguiseEn);
const nearbyEn = leaves(catalog('en', NEARBY_DIR));
const nearbyBases = basesOf(nearbyEn);
const backupEn = leaves(catalog('en', BACKUP_DIR));
const backupBases = basesOf(backupEn);
const ownContentEn = leaves(catalog('en', OWN_CONTENT_DIR));
const ownContentBases = basesOf(ownContentEn);
const placeholders = (s: string) => new Set([...s.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}/g)].map((m) => m[1]!));
const tags = (s: string) => [...s.matchAll(/<\/?(\w+)\s*\/?>/g)].map((m) => m[0]).sort();

// Every test here reads or parses each app file, so they grow with the app: on a shared CI
// runner under coverage they took over the 5 s default.
describe('the app writes no words into its code (LAN-42)', { timeout: 30_000 }, () => {
  const files = appFiles(ROOT);

  it('every word on screen comes from a catalog', () => {
    const found = files.flatMap((path) => findUiText(path, readFileSync(path, 'utf8'), path.slice(ROOT.length + 1)));
    // `npx tsx apps/mobile/test/uiText.ts` lists them. Put each in src/i18n/en.json and use t();
    // a string that is not for people gets an `i18n-ignore` comment saying why.
    expect(found.map((f) => `${f.file}:${f.line} ${f.text}`)).toEqual([]);
  });

  it('draws text through src/ui/text.tsx, so iOS lays it out in the reading direction', () => {
    const direct = files.filter((path) => !path.endsWith('src/ui/text.tsx') && /import\s*\{[^}]*(?<![\w.])Text(?![\w])[^}]*\}\s*from\s*'react-native'/.test(readFileSync(path, 'utf8')));
    expect(direct.map((p) => p.slice(ROOT.length + 1))).toEqual([]);
  });

  it('draws letters in a drawing through src/ui/SvgText.tsx, so the web shows them in the app font', () => {
    const direct = files.filter((path) => !path.endsWith('src/ui/SvgText.tsx') && /import[^;]*\{[^}]*(?<![\w.])Text(?![\w])[^}]*\}\s*from\s*'react-native-svg'/.test(readFileSync(path, 'utf8')));
    expect(direct.map((p) => p.slice(ROOT.length + 1))).toEqual([]);
  });

  it('never calls t() at module scope, before the language is known', () => {
    const found = files.flatMap((path) => findModuleScopeT(path, readFileSync(path, 'utf8'), path.slice(ROOT.length + 1)));
    expect(found.map((f) => `${f.file}:${f.line} ${f.text}`)).toEqual([]);
  });

  it('defines every key the code uses, and uses every key it defines', () => {
    const literals = new Set<string>();
    const prefixes = new Set<string>();
    // The i18n module itself uses keys too (format.ts: time.*, units.*).
    const i18nFiles = readdirSync(DIR).filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts')).map((f) => join(DIR, f));
    for (const path of [...files, ...i18nFiles]) {
      const named = keysNamed(path, readFileSync(path, 'utf8'));
      named.literals.forEach((k) => literals.add(k));
      named.prefixes.forEach((p) => prefixes.add(p));
    }
    // A string literal that is a key is a use (t('a.b'), or a key kept in a table and passed to t later).
    // `native.*` is read by iOS from apps/mobile/locales (checked below), not by the code.
    const unused = [...enBases, ...disguiseBases, ...nearbyBases, ...backupBases, ...ownContentBases].filter((k) => !k.startsWith('native.') && !literals.has(k) && ![...prefixes].some((p) => k.startsWith(p)));
    expect(unused).toEqual([]);
    // Every `t('…')` names a key English has (the typecheck says so too, unless a key is built at run time).
    const tCalls = files.flatMap((path) => [...readFileSync(path, 'utf8').matchAll(/\bt\(\s*'([^'$]+)'/g)].map((m) => m[1]!));
    expect(tCalls.filter((k) => !enBases.has(k) && !disguiseBases.has(k) && !nearbyBases.has(k) && !backupBases.has(k) && !ownContentBases.has(k))).toEqual([]);
    // The disguise's words are used only where an iPhone build never goes (disguiseIphone.test.ts).
    const disguiseUsers = files.filter((path) => [...readFileSync(path, 'utf8').matchAll(/\bt\(\s*'([^'$]+)'/g)].some((m) => disguiseBases.has(m[1]!)));
    expect(disguiseUsers.map((p) => p.slice(ROOT.length + 1)).filter((p) => !p.startsWith('src/disguise/'))).toEqual([]);
  });
});

describe('the catalogs', () => {
  it('has a catalog for each language and a loader for each catalog', () => {
    const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
    expect(files).toEqual(UI_LANGUAGES.map((l) => l.code).sort());
    const loaders = readFileSync(join(DIR, 'catalogs.ts'), 'utf8');
    for (const l of UI_LANGUAGES) if (l.code !== 'en') expect(loaders).toContain(`case '${l.code}': return require('./${l.code}.json');`);
  });

  it("has the disguise's words for each language too, and a loader for each", () => {
    const files = readdirSync(DISGUISE_DIR).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
    expect(files).toEqual(UI_LANGUAGES.map((l) => l.code).sort());
    const loaders = readFileSync(join(ROOT, 'src/disguise/disguiseWords.ts'), 'utf8');
    for (const l of UI_LANGUAGES) if (l.code !== 'en') expect(loaders).toContain(`case '${l.code}': return require('./i18n/${l.code}.json');`);
    // None of them is in the app's own catalogs, which every build carries.
    for (const l of UI_LANGUAGES) expect([...leaves(catalog(l.code)).keys()].filter((k) => disguiseBases.has(k.replace(PLURAL, ''))), l.code).toEqual([]);
  });

  it("has nearby sync's words for each language too, a loader for each, and none in the catalogs every visit carries", () => {
    const files = readdirSync(NEARBY_DIR).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
    expect(files).toEqual(UI_LANGUAGES.map((l) => l.code).sort());
    const loaders = readFileSync(join(ROOT, 'src/nearby/nearbyWords.ts'), 'utf8');
    for (const l of UI_LANGUAGES) if (l.code !== 'en') expect(loaders).toContain(`case '${l.code}': return require('./i18n/${l.code}.json');`);
    for (const l of UI_LANGUAGES) expect([...leaves(catalog(l.code)).keys()].filter((k) => nearbyBases.has(k.replace(PLURAL, ''))), l.code).toEqual([]);
    // A phone loads them with its catalogs; the web, with the nearby screens only.
    expect(readFileSync(join(ROOT, 'src/shell/wiring.ts'), 'utf8')).toContain("import '../nearby/nearbyWordsAtStart';");
    expect(readFileSync(join(ROOT, 'src/nearby/nearbyWordsAtStart.ts'), 'utf8')).toContain("import './nearbyWords';");
    expect(readFileSync(join(ROOT, 'src/nearby/nearbyWordsAtStart.web.ts'), 'utf8')).not.toContain('import');
    expect(readFileSync(join(ROOT, 'src/screens/nearby.tsx'), 'utf8')).toContain("import '../nearby/nearbyWords';");
  });

  it("has backups' words for each language too, a loader for each, and none in the catalogs every visit carries", () => {
    const files = readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
    expect(files).toEqual(UI_LANGUAGES.map((l) => l.code).sort());
    const loaders = readFileSync(join(ROOT, 'src/backup/backupWords.ts'), 'utf8');
    for (const l of UI_LANGUAGES) if (l.code !== 'en') expect(loaders).toContain(`case '${l.code}': return require('./i18n/${l.code}.json');`);
    for (const l of UI_LANGUAGES) expect([...leaves(catalog(l.code)).keys()].filter((k) => backupBases.has(k.replace(PLURAL, ''))), l.code).toEqual([]);
    // A phone loads them with its catalogs; the web, with the fold only.
    expect(readFileSync(join(ROOT, 'App.tsx'), 'utf8')).toContain("import './src/backup/backupWordsAtStart';");
    expect(readFileSync(join(ROOT, 'src/backup/backupWordsAtStart.ts'), 'utf8')).toContain("import './backupWords';");
    expect(readFileSync(join(ROOT, 'src/backup/backupWordsAtStart.web.ts'), 'utf8')).not.toContain('import');
    expect(readFileSync(join(ROOT, 'src/backup/BackupFold.web.tsx'), 'utf8')).toContain("import './backupWords';");
  });

  it("has the words of an organization's own content for each language too, on the web alone, and none in the catalogs every visit carries", () => {
    const files = readdirSync(OWN_CONTENT_DIR).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
    expect(files).toEqual(UI_LANGUAGES.map((l) => l.code).sort());
    for (const l of UI_LANGUAGES) expect([...leaves(catalog(l.code)).keys()].filter((k) => ownContentBases.has(k.replace(PLURAL, ''))), l.code).toEqual([]);
    expect(readFileSync(join(ROOT, 'src/ownContent/OwnContentPage.web.tsx'), 'utf8')).toContain("import './ownContentWords';");
    // A phone has the page that says to use a computer, whose words are in the app's catalogs.
    for (const file of ['OwnContentPage.tsx', 'UseAComputer.tsx']) expect(readFileSync(join(ROOT, 'src/ownContent', file), 'utf8'), file).not.toMatch(/ownContentWords|own-content'/);
  });

  it("gives the web backups' upload and outcome words as the catalog has them, and its fold shows no others", () => {
    const full = catalog('en', BACKUP_DIR).backup as Tree;
    const web = JSON.parse(readFileSync(join(ROOT, 'src/backup/webWords.json'), 'utf8')) as Tree;
    expect(web, 'copy the changed words of i18n/en.json into webWords.json').toEqual({ backup: { outcome: full.outcome, upload: full.upload } });
    for (const file of ['BackupFold.web.tsx', 'backupFiles.web.ts', 'backupFolderPack.ts', 'backupUploadModel.ts', 'uploadBackups.ts', 'useBackupUploads.ts']) {
      const keys = readFileSync(join(ROOT, 'src/backup', file), 'utf8').match(/['`]backup\.[a-zA-Z]+/g) ?? [];
      expect(keys.filter((k) => !/backup\.(outcome|upload)$/.test(k)), file).toEqual([]);
    }
  });

  it("the web's catalog files keep every word when nearby sync's and backups' join them (LAN-365)", () => {
    // Both put words under the same sections ("offline"): a shallow join replaced the catalog's section with nearby sync's.
    for (const l of UI_LANGUAGES) {
      if (l.code === 'en') continue;
      const merged = leaves(mergeWords(mergeWords(mergeWords(catalog(l.code), catalog(l.code, NEARBY_DIR)), catalog(l.code, BACKUP_DIR)), catalog(l.code, OWN_CONTENT_DIR)) as Tree);
      const lost = [DIR, NEARBY_DIR, BACKUP_DIR, OWN_CONTENT_DIR].flatMap((dir) => [...leaves(catalog(l.code, dir)).keys()]).filter((k) => !merged.has(k));
      expect(lost, l.code).toEqual([]);
    }
    for (const file of ['scripts/export-web.mjs', 'metro.config.js']) {
      const source = readFileSync(join(ROOT, file), 'utf8');
      expect(source, file).toContain('mergeWords(words, ');
      expect(source, file).toContain("'src/nearby/i18n', 'src/backup/i18n', 'src/ownContent/i18n'");
      expect(source, file).not.toContain('Object.assign(words');
    }
  });

  it('gives iOS the microphone, camera, Bluetooth and local network questions in each language (scripts/native-locales.mjs)', () => {
    const app = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')).expo as { locales?: Record<string, string>; ios: { infoPlist: Record<string, string> } };
    const english = catalog('en').native as Tree;
    expect(app.ios.infoPlist.NSMicrophoneUsageDescription).toBe(english.microphone);
    expect(app.ios.infoPlist.NSBluetoothAlwaysUsageDescription).toBe(english.bluetooth);
    expect(app.ios.infoPlist.NSLocalNetworkUsageDescription).toBe(english.localNetwork);
    for (const lang of UI_LANGUAGES.filter((l) => l.code !== 'en')) {
      const name = ({ pt: 'pt-BR', tl: 'fil' } as Record<string, string>)[lang.code] ?? lang.code;
      expect(app.locales?.[name], name).toBe(`./locales/${name}.json`);
      const native = catalog(lang.code).native as Tree;
      expect(JSON.parse(readFileSync(join(ROOT, 'locales', `${name}.json`), 'utf8')), name)
        .toEqual({
          ios: {
            NSMicrophoneUsageDescription: native.microphone, NSCameraUsageDescription: native.camera,
            NSBluetoothAlwaysUsageDescription: native.bluetooth, NSLocalNetworkUsageDescription: native.localNetwork
          }
        });
    }
  });

  it("names the review's Feedback card with the word its Inbox filter uses, in every language", () => {
    // French had "Retours" on the card and "Avis" in the Inbox, and the frame check held the film of do-a-check
    // (2026-12-09); Hausa, Hindi, Burmese and Thai had the same. Arabic's card adds the article: التعليقات, تعليقات.
    const word = (s = '') => s.toLowerCase().replace(/^ال/, '').replace(/’/g, "'");
    const apart = UI_LANGUAGES.map(({ code }) => [code, leaves(catalog(code))] as const)
      .filter(([, w]) => word(w.get('review.feedback.title')) !== word(w.get('account.inbox.actions.feedback')))
      .map(([code, w]) => `${code}: ${w.get('review.feedback.title')} / ${w.get('account.inbox.actions.feedback')}`);
    expect(apart).toEqual([]);
  });

  const sources = [
    { where: 'src/i18n', dir: DIR, en, enBases, pluralBases: pluralsOf(en) },
    { where: 'src/disguise/i18n', dir: DISGUISE_DIR, en: disguiseEn, enBases: disguiseBases, pluralBases: pluralsOf(disguiseEn) },
    { where: 'src/nearby/i18n', dir: NEARBY_DIR, en: nearbyEn, enBases: nearbyBases, pluralBases: pluralsOf(nearbyEn) },
    { where: 'src/backup/i18n', dir: BACKUP_DIR, en: backupEn, enBases: backupBases, pluralBases: pluralsOf(backupEn) },
    { where: 'src/ownContent/i18n', dir: OWN_CONTENT_DIR, en: ownContentEn, enBases: ownContentBases, pluralBases: pluralsOf(ownContentEn) }
  ];
  for (const { where, dir, en, enBases, pluralBases } of sources) for (const lang of UI_LANGUAGES.filter((l) => l.code !== 'en')) {
    describe(`${lang.english} (${lang.code}) in ${where}`, () => {
      const tr = leaves(catalog(lang.code, dir));
      const categories = new Intl.PluralRules(lang.locale).resolvedOptions().pluralCategories;

      it('holds every English key, and no others', () => {
        const expected = new Set<string>();
        for (const base of enBases) {
          if (pluralBases.has(base)) for (const c of categories) expected.add(`${base}_${c}`);
          else expected.add(base);
        }
        expect([...expected].filter((k) => !tr.has(k)).slice(0, 50)).toEqual([]);
        expect([...tr.keys()].filter((k) => !expected.has(k)).slice(0, 50)).toEqual([]);
      });

      it('keeps the placeholders and tags English has', () => {
        const wrong: string[] = [];
        for (const [key, text] of tr) {
          const base = key.replace(PLURAL, '');
          // A plural form answers to English's form of the same name ("_one"), else to "_other".
          const form = /_(zero|one|two|few|many|other)$/.exec(key)?.[1];
          const source = pluralBases.has(base) ? (en.get(`${base}_${form}`) ?? en.get(`${base}_other`)) : en.get(key);
          if (source === undefined) continue;
          const want = placeholders(source);
          const have = placeholders(text);
          // Any placeholder English uses in some form of the key may appear ("{{part}}" or "{{parts}}").
          const known = pluralBases.has(base)
            ? new Set([...en].filter(([k]) => k.replace(PLURAL, '') === base).flatMap(([, v]) => [...placeholders(v)]))
            : placeholders(source);
          // A plural form may leave the number out ("one passage" said as a word).
          if (pluralBases.has(base)) want.delete('count');
          if ([...want].some((p) => !have.has(p)) || [...have].some((p) => !known.has(p))) wrong.push(`${key}: ${text}`);
          if (tags(source).join() !== tags(text).join()) wrong.push(`${key} (tags): ${text}`);
          if (!text.trim()) wrong.push(`${key}: empty`);
        }
        expect(wrong.slice(0, 50)).toEqual([]);
      });
    });
  }
});

describe('choosing the language', () => {
  it('maps the phone’s language tags to catalogs', () => {
    expect(catalogFor('pt-BR')).toBe('pt');
    expect(catalogFor('pt-PT')).toBe('pt');
    expect(catalogFor('zh-Hans-CN')).toBe('zh-Hans');
    expect(catalogFor('zh-CN')).toBe('zh-Hans');
    expect(catalogFor('zh-TW')).toBeNull();
    expect(catalogFor('zh-Hant-HK')).toBeNull();
    expect(catalogFor('ar-EG')).toBe('ar');
    expect(catalogFor('in-ID')).toBe('id');
    // Phones call Tagalog Filipino; older Android phones say tl.
    expect(catalogFor('fil-PH')).toBe('tl');
    expect(catalogFor('fil')).toBe('tl');
    expect(catalogFor('tl-PH')).toBe('tl');
    expect(catalogFor('de-DE')).toBeNull();
  });

  it('follows a choice made on the device, else an approved phone language, else English', () => {
    expect(pickLanguage('fr', ['es-MX'])).toBe('fr');
    expect(pickLanguage(null, ['de-DE', 'en-GB'])).toBe('en');
    expect(pickLanguage(null, ['es-MX'])).toBe('es');
    expect(pickLanguage('xx', [])).toBe('en');
    // A draft (not approved) is picked by hand only: a phone in its language stays in English.
    const es = UI_LANGUAGES.find((l) => l.code === 'es')! as { approved: unknown };
    const approved = es.approved;
    es.approved = null;
    try {
      expect(pickLanguage(null, ['es-MX'])).toBe('en');
      expect(pickLanguage('es', ['es-MX'])).toBe('es');
    } finally {
      es.approved = approved;
    }
  });
});

describe('plurals, dates and numbers', () => {
  it('chooses plural forms as Node’s Intl does, for engines without it', () => {
    const samples = [0, 1, 2, 3, 4, 5, 6, 9, 10, 11, 12, 14, 16, 19, 20, 21, 99, 100, 101, 102, 103, 111, 1000, 1001, 1_000_000, 2_000_000, 1_000_001, 0.4, 0.5, 1.5, 1.6, 2.5];
    for (const lang of UI_LANGUAGES) {
      const rule = fallbackRule(lang.locale);
      const intl = new Intl.PluralRules(lang.locale);
      expect(rule.resolvedOptions().pluralCategories.sort(), lang.code).toEqual([...intl.resolvedOptions().pluralCategories].sort());
      for (const n of samples) expect(`${lang.code} ${n} ${rule.select(n)}`).toBe(`${lang.code} ${n} ${intl.select(n)}`);
    }
  });

  it("says one passage of a language's review flow in the singular (LAN-474)", () => {
    // French said "1 passés" for a step one passage had passed, and the frame check held the film of
    // reports-on-the-web (2026-11-16); seven more languages had a plural verb there too.
    const lines = (code: string, count: number) => {
      addCatalog(code, catalog(code));
      showLanguage(code);
      try {
        return [t('reports.flow.cleared', { count }), t('reports.flow.waiting', { count }), t('reports.flow.bar', { count, name: 'X', share: `${count}%` })];
      } finally {
        showLanguage('en');
      }
    };
    expect(lines('fr', 1)).toEqual(['1 passé', '1 en attente', 'X\u00a0: 1% passé']);
    expect(lines('fr', 0)).toEqual(['0 passé', '0 en attente', 'X\u00a0: 0% passé']);
    expect(lines('fr', 2)).toEqual(['2 passés', '2 en attente', 'X\u00a0: 2% passés']);
    expect(lines('es', 1)).toEqual(['1 pasó', '1 espera', 'X: 1% pasó']);
    expect(lines('es', 2)).toEqual(['2 pasaron', '2 esperan', 'X: 2% pasaron']);
    expect(lines('pt', 1)).toEqual(['1 passou', '1 esperando', 'X: 1% passou']);
    for (const code of ['am', 'ha', 'hi', 'ne', 'sw']) expect(lines(code, 1)[0]!.replace('1', '2'), code).not.toBe(lines(code, 2)[0]);
  });

  it('formats in the language showing, and comes back to English', () => {
    expect(currentLanguage()).toBe('en');
    expect(formatNumber(1234)).toBe('1,234');
    expect(formatClock(74_500)).toBe('1:15');
    expect(formatDay(new Date(2026, 9, 1))).toBe('Oct 1');
    addCatalog('fr', catalog('fr'));
    showLanguage('fr');
    try {
      expect(formatNumber(1234)).toBe('1 234');
      expect(formatDay(new Date(2026, 9, 1))).toBe('1 oct.');
    } finally {
      showLanguage('en');
    }
    expect(t('common.done')).toBe('Done');
  });
});

describe('French elision before a name put into a sentence', () => {
  it('makes "le" and "la" before a name that starts with a vowel "l’"', () => {
    expect(elide('Faire la approbation finale', ['approbation finale'])).toBe('Faire l’approbation finale');
    expect(elide('En attente à la étude, qui doit passer d’abord', ['étude'])).toBe('En attente à l’étude, qui doit passer d’abord');
    expect(elide('Comment le dit le anglais', ['anglais'])).toBe('Comment le dit l’anglais');
    expect(elide('La approbation finale', ['approbation finale'])).toBe('L’approbation finale');
    expect(elide('Vérification de la ESV, puis de la ESV', ['ESV'])).toBe('Vérification de l’ESV, puis de l’ESV');
    expect(elide('Faire la approbation, puis la écoute', ['approbation', 'écoute'])).toBe('Faire l’approbation, puis l’écoute');
  });

  it('leaves the rest as the catalog writes it', () => {
    // A consonant, an h (aspirated or not, nobody can tell from the letters), a y, "onze" and "oui".
    expect(elide('Faire la rétrotraduction', ['rétrotraduction'])).toBe('Faire la rétrotraduction');
    expect(elide('Faire la harmonisation', ['harmonisation'])).toBe('Faire la harmonisation');
    expect(elide('Avant le 8 nov.', ['8 nov.'])).toBe('Avant le 8 nov.');
    expect(elide('Avant le onze', ['onze'])).toBe('Avant le onze');
    // Only right before the name: the catalog's own words, and a name elsewhere in the sentence, stay.
    expect(elide('Écouter la version de Anna', ['Anna'])).toBe('Écouter la version de Anna');
    expect(elide('Anna la écoute', ['Anna'])).toBe('Anna la écoute');
    // "le" and "la" after a verb, or the end of another word, are no article.
    expect(elide('Appelez-la Anna', ['Anna'])).toBe('Appelez-la Anna');
    expect(elide('Ruth appela Anna', ['Anna'])).toBe('Ruth appela Anna');
    expect(elide('', ['Anna'])).toBe('');
    expect(elide('Faire la approbation', [])).toBe('Faire la approbation');
  });

  it('is done in French only, on what t() returns', () => {
    addCatalog('fr', catalog('fr'));
    showLanguage('fr');
    try {
      expect(t('passage.page.main.doCheck', { check: 'approbation finale' })).toBe('Faire l’approbation finale');
      expect(t('passage.page.main.doCheck', { check: 'rétrotraduction' })).toBe('Faire la rétrotraduction');
      expect(t('passage.page.heldAt', { check: 'approbation finale' })).toContain('à l’approbation finale,');
    } finally {
      showLanguage('en');
    }
    addCatalog('es', catalog('es'));
    showLanguage('es');
    try {
      // Spanish keeps its article whole ("la aprobación").
      expect(t('passage.page.main.doCheck', { check: 'aprobación final' })).toContain('aprobación final');
      expect(t('passage.page.main.doCheck', { check: 'aprobación final' })).not.toContain('’');
    } finally {
      showLanguage('en');
    }
    expect(t('passage.page.main.doCheck', { check: 'approval' })).toBe('Do the approval');
  });
});

describe('Amharic "የ" before a name that starts with its own (LAN-676)', () => {
  /** What `t` returns with the app in Amharic. */
  const amharic = <T>(read: () => T): T => {
    addCatalog('am', catalog('am'));
    showLanguage('am');
    try { return read(); } finally { showLanguage('en'); }
  };

  it('is written once before a check\'s team, also one a team named', () => {
    amharic(() => {
      expect(t('passage.record.theTeam', { team: t('core.kinds.peer.name') })).toBe('የአቻ ፍተሻ ቡድን');
      expect(t('passage.record.theTeam', { team: 'የሽማግሌዎች ፍተሻ' })).toBe('የሽማግሌዎች ፍተሻ ቡድን');
      expect(t('passage.record.sub.askedYourTeam', { by: 'Ruth', team: t('core.kinds.peer.name') })).toBe('Ruth የእርስዎን የአቻ ፍተሻ ቡድን ጠይቀዋል');
      expect(t('checks.forTeam', { check: t('core.kinds.peer.name') })).toBe('ለአቻ ፍተሻ ቡድን');
      expect(t('checks.helpRemoved', { check: t('core.kinds.final.name') })).toBe('ከመጨረሻ ማጽደቂያ ተወግዷል');
    });
  });

  it('is written once before the books Acts and Revelation, alone, with a chapter and in a list', () => {
    amharic(() => {
      expect(t('breakup.own.loadingText', { book: t('books.act') })).toBe('የሐዋርያት ሥራ ቃላት እየተጫኑ ነው…');
      expect(t('breakup.own.fromSub', { book: t('books.rev') })).toMatch(/^የዮሐንስ ራእይን ምንባቦች /);
      expect(t('keyTerms.search.linkedIn', { count: 3, book: t('books.act') })).toMatch(/^በሐዋርያት ሥራ ውስጥ /);
      expect(t('breakup.own.helpsTitle', { book: t('books.rev') })).toBe('ለዮሐንስ ራእይ መርጃዎች');
      expect(t('notes.onVerses.savedWhole', { passage: `${t('books.act')} 2:1-13` })).toBe('ማስታወሻው በሐዋርያት ሥራ 2:1-13 ላይ ተቀምጧል።');
      expect(t('breakup.count.inBooks', { pieces: '3', books: `${t('books.act')} እና ${t('books.rom')}` })).toMatch(/^3 በሐዋርያት ሥራ እና /);
    });
  });

  it('never doubles in any sentence of the catalog, whichever book or check it is given', () => {
    const sentences = [...leaves(catalog('am'))].filter(([, text]) => /(^|[^\p{L}])[የበለከ]\{\{\w+\}\}/u.test(text));
    expect(sentences.length).toBeGreaterThan(200);
    amharic(() => {
      const names = [t('books.act'), t('books.rev'), t('core.kinds.peer.name'), t('core.kinds.final.name'), t('admin.languageNames.apd')];
      for (const [key, text] of sentences) for (const name of names) {
        const given = Object.fromEntries([...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => [m[1]!, name]));
        expect(t(key as 'common.done', given), key).not.toMatch(/(^|[^\p{L}])[የበለከ]የ(ሐዋርያት|ዮሐንስ|አቻ|መጨረሻ|ሱዳን)/u);
      }
    });
  });

  it('stays twice where it is a letter of the name, and the name alone stays whole', () => {
    amharic(() => {
      expect(t('passage.page.whoseNote', { name: 'የሺ በላይ' })).toBe('የየሺ በላይ ማስታወሻ');
      expect(t('review.screen.feedbackSentTo', { name: 'የማነ' })).toBe('አስተያየቱ ለየማነ ተልኳል');
      expect(t('config.reference.languageTeam', { language: 'የመን ምልክት ቋንቋ' })).toBe('የየመን ምልክት ቋንቋ ቡድን');
      expect(t('passage.record.theTeam', { team: 'Kabwa' })).toBe('የKabwa ቡድን');
      expect(t('checks.theTeam', { check: t('core.kinds.peer.name') })).toBe('የአቻ ፍተሻ ቡድን');
    });
    // The catalog's own "each" ("በየ"), and a word that only ends in a prefix's letter.
    expect(joinGenitive('በየክፍሉ', { name: 'የአቻ ፍተሻ' }, () => [])).toBe('በየክፍሉ');
    expect(joinGenitive('ቀለየአቻ ፍተሻ', { name: 'የአቻ ፍተሻ' }, () => [])).toBe('ቀለየአቻ ፍተሻ');
    expect(genitiveNames({ a: 'የሐዋርያት ሥራ', b: { c: 'ሮሜ', d: 'የለም', e: 'የ{{team}} ቡድን' } })).toEqual(['የሐዋርያት ሥራ']);
  });
});

describe('the app\'s own words in small letters inside a sentence', () => {
  const own = { people: ['Vous', 'Quelqu’un'], languages: ['Anglais', 'Français', 'Swahili', 'Chinois (simplifié)'], beforeLanguage: /(^| )((en|vers|le) |l’)$/i };
  const lower = (text: string, given: Record<string, unknown>) => lowerOwnWords(text, given, own);

  it('writes "Vous" small once the sentence has begun', () => {
    expect(lower('demandé à Vous', { who: 'Vous' })).toBe('demandé à vous');
    expect(lower('En attente de Vous · relecture', { name: 'Vous' })).toBe('En attente de vous · relecture');
    expect(lower('par Quelqu’un', { name: 'Quelqu’un' })).toBe('par quelqu’un');
    // It starts the line, or a part of one.
    expect(lower('Vous · Hier', { name: 'Vous' })).toBe('Vous · Hier');
    expect(lower('Demandé · Vous', { name: 'Vous' })).toBe('Demandé · Vous');
    // The catalog's own word, and a person's name.
    expect(lower('Pour Vous', {})).toBe('Pour Vous');
    expect(lower('demandé à Ruth', { who: 'Ruth' })).toBe('demandé à Ruth');
  });

  it('writes a language the app names small after "en", "vers" and "le"', () => {
    expect(lower('Une personne bilingue l’enregistre en Anglais', { language: 'Anglais' })).toBe('Une personne bilingue l’enregistre en anglais');
    expect(lower('En Anglais', { language: 'Anglais' })).toBe('En anglais');
    expect(lower('Enregistrer la rétrotraduction de Kabwa vers Anglais', { from: 'Kabwa', into: 'Anglais' })).toBe('Enregistrer la rétrotraduction de Kabwa vers anglais');
    expect(lower('Bibles en Chinois (simplifié)', { language: 'Chinois (simplifié)' })).toBe('Bibles en chinois (simplifié)');
    expect(lower('Guides FIA en Anglais, Kabwa et Français', { languages: 'Anglais, Kabwa et Français' })).toBe('Guides FIA en anglais, Kabwa et français');
    expect(lower('Pas de guide en Swahili. Il montre l’Anglais.', { wanted: 'Swahili', shown: 'Anglais' })).toBe('Pas de guide en swahili. Il montre l’anglais.');
  });

  it('writes Spanish "ti" for "Tú" after a preposition', () => {
    const es = { people: ['Tú', 'Alguien'], languages: [], beforeLanguage: /^$/, youAfter: { word: 'Tú', form: 'ti', before: /(^| )(a|por|de) $/i } };
    expect(lowerOwnWords('se pidió a Tú', { who: 'Tú' }, es)).toBe('se pidió a ti');
    expect(lowerOwnWords('Grabado por Tú · Ayer', { who: 'Tú' }, es)).toBe('Grabado por ti · Ayer');
    // Not after one: small, and still "tú".
    expect(lowerOwnWords('según Tú', { name: 'Tú' }, es)).toBe('según tú');
    expect(lowerOwnWords('Tú · Ayer', { name: 'Tú' }, es)).toBe('Tú · Ayer');
    // A person's name, and someone.
    expect(lowerOwnWords('se pidió a Ruth', { who: 'Ruth' }, es)).toBe('se pidió a Ruth');
    expect(lowerOwnWords('se pidió a Alguien', { who: 'Alguien' }, es)).toBe('se pidió a alguien');
  });

  it('joins Portuguese "a" to the article of the app\'s own phrase', () => {
    const pt = { people: [], languages: [], beforeLanguage: /^$/, joined: ['a equipe ', 'a organização'] };
    expect(lowerOwnWords('Pedir a a equipe Peer check de novo', { target: 'a equipe Peer check' }, pt)).toBe('Pedir à equipe Peer check de novo');
    expect(lowerOwnWords('Kabwa adicionado a a organização.', { org: 'a organização' }, pt)).toBe('Kabwa adicionado à organização.');
    // After another word, alone, or after a word that only ends in "a".
    expect(lowerOwnWords('Enviar para a equipe Peer check', { target: 'a equipe Peer check' }, pt)).toBe('Enviar para a equipe Peer check');
    expect(lowerOwnWords('a equipe Peer check', { target: 'a equipe Peer check' }, pt)).toBe('a equipe Peer check');
    // A person's name, and a word a team gave.
    expect(lowerOwnWords('Pedir a Ana', { target: 'Ana' }, pt)).toBe('Pedir a Ana');
    expect(lowerOwnWords('Vincula a a mutu.', { word: 'a mutu' }, pt)).toBe('Vincula a a mutu.');
  });

  it('leaves a name standing alone, and one a team gave', () => {
    expect(lower('Langue : Anglais. La changer', { language: 'Anglais' })).toBe('Langue : Anglais. La changer');
    expect(lower('Mots en Kabwa', { language: 'Kabwa' })).toBe('Mots en Kabwa');
    expect(lower('Mots en LSF', { language: 'LSF' })).toBe('Mots en LSF');
    expect(lower('L’équipe de Swahili l’aura', { language: 'Swahili' })).toBe('L’équipe de Swahili l’aura');
    // A group called Swahili.
    expect(lower('Renommé en Swahili.', { name: 'Swahili' })).toBe('Renommé en Swahili.');
  });

  /** What `t` returns with the app in a language. */
  const inLanguage = <T>(code: 'fr' | 'es' | 'pt' | 'sw', read: () => T): T => {
    addCatalog(code, catalog(code));
    showLanguage(code);
    try { return read(); } finally { showLanguage('en'); }
  };
  const english = () => t('uiLanguage.names.en');
  const lines = () => ({
    records: t('passage.record.sub.recordsItIn', { who: 'Ruth', language: english() }),
    make: t('passage.path.makeIt', { what: 'x', from: 'Kabwa', into: english() }),
    guide: t('study.guide.notInYours', { wanted: t('uiLanguage.names.fr'), shown: english() }),
    played: t('review.parts.playMadeFrom', { language: english() }),
    use: t('reference.setLanguage.use', { language: english() }),
    bibles: t('sources.explore.biblesIn', { language: joinAnd([english(), 'Kabwa', t('uiLanguage.names.fr')]) }),
    team: t('sources.explore.biblesIn', { language: 'Kabwa' }),
    asked: t('passage.path.status.askedWho', { who: t('common.someone') }),
    alone: [t('common.you'), english(), t('uiLanguage.chipLabel', { language: english() })].join(' / ')
  });

  it('is done in French, on what t() returns', () => {
    expect(inLanguage('fr', lines)).toMatchObject({
      records: expect.stringMatching(/^Ruth l’enregistre en anglais —/) as string,
      make: 'Enregistrer x de Kabwa vers l’anglais',
      guide: 'Pas de guide en français pour ce passage. Il montre l’anglais.',
      bibles: 'Bibles en anglais, Kabwa et français', team: 'Bibles en Kabwa', asked: 'demandé à quelqu’un',
      alone: expect.stringMatching(/^Vous \/ Anglais \/ Langue\s: Anglais\. /) as string
    });
    expect(inLanguage('fr', () => t('passage.path.status.askedWho', { who: t('common.you') }))).toBe('demandé à vous');
  });

  it('puts the French article after "vers", before a language the app names', () => {
    const into = (name: () => string) => inLanguage('fr', () => t('passage.path.madeName', { what: 'x', from: 'Kabwa', into: name() }));
    expect(into(english)).toBe('x de Kabwa vers l’anglais');
    expect(into(() => t('uiLanguage.names.fr'))).toBe('x de Kabwa vers le français');
    expect(into(() => t('uiLanguage.names.zhHans'))).toBe('x de Kabwa vers le chinois (simplifié)');
    // The app knows its own names in h: two keep "le", one takes "l’".
    expect(into(() => t('uiLanguage.names.ha'))).toBe('x de Kabwa vers le haoussa');
    expect(into(() => t('uiLanguage.names.hi'))).toBe('x de Kabwa vers le hindi');
    expect(into(() => t('admin.languageNames.heb'))).toBe('x de Kabwa vers l’hébreu');
    // A team's own name, as typed.
    expect(into(() => 'Adele')).toBe('x de Kabwa vers Adele');
    // A check's saved name, read back inside a sentence (format.ts), keeps the article it has.
    expect(inLanguage('fr', () => nameInSentence('Vérifier x de Kabwa vers l’anglais'))).toBe('vérification de x de Kabwa vers l’anglais');
    expect(inLanguage('fr', () => nameInSentence('Vérifier x de Kabwa vers le français'))).toBe('vérification de x de Kabwa vers le français');
  });

  it('is done in Spanish', () => {
    expect(inLanguage('es', lines)).toEqual({
      records: 'Ruth lo graba en inglés: contenido nuevo, no un veredicto', make: 'Grabar x de Kabwa a inglés',
      guide: 'No hay guía en francés para este pasaje. Muestra inglés.', played: 'Reproducir el inglés del que se hizo', use: 'Usar inglés',
      bibles: 'Biblias en inglés, Kabwa y francés', team: 'Biblias en Kabwa', asked: 'se pidió a alguien',
      alone: 'Tú / Inglés / Idioma: Inglés. Cambiarlo'
    });
    // "You" after a preposition, as the app gives it alone or in a sentence.
    expect(inLanguage('es', () => [t('common.you'), t('shell.youInSentence')].map((who) => t('passage.path.status.askedWho', { who })))).toEqual(['se pidió a ti', 'se pidió a ti']);
    expect(inLanguage('es', () => t('passage.record.sub.recordedBy', { who: t('common.you') }))).toBe('Grabado por ti');
    expect(inLanguage('es', () => t('passage.review.askedBy', { name: t('shell.youInSentence') }))).toBe('Pedido por ti');
  });

  it('is done in Portuguese', () => {
    expect(inLanguage('pt', lines)).toEqual({
      records: 'Ruth grava em inglês: conteúdo novo, não uma avaliação', make: 'Gravar x de Kabwa para inglês',
      guide: 'Sem guia em francês para esta passagem. Mostra inglês.', played: 'Tocar o inglês de onde veio', use: 'Usar inglês',
      bibles: 'Bíblias em inglês, Kabwa e francês', team: 'Bíblias em Kabwa', asked: 'pedida a alguém',
      alone: expect.stringMatching(/^Você \/ Inglês \/ Idioma: Inglês\. /) as string
    });
  });

  it('is not done in a language that writes them with a capital', () => {
    expect(t('passage.record.sub.recordsItIn', { who: 'Ruth', language: english() })).toMatch(/^Ruth records it in English/);
    expect(inLanguage('sw', lines).records).toContain('kwa Kiingereza');
  });
});

describe('an Arabic line that starts with a name', () => {
  // Why: a browser runs a line in the direction of its first letter, so "UI Team (الحالية)" ran from the left (LAN-621).
  it("runs from the right under Switch Organization, whatever letters the organization's name has", () => {
    const firstStrong = (line: string) => /[\u200f\p{L}]/u.exec(line)?.[0] ?? '';
    const ar = leaves(catalog('ar'));
    for (const key of ['account.more.switchActive', 'account.more.switchOrStart']) {
      const line = ar.get(key)!.replace('{{org}}', 'Kabwa Team');
      expect(firstStrong(line), key).toMatch(/[\u0590-\u08ff\u200f]/);
    }
  });
});
