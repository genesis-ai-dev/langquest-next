/**
 * The words Claude may read in what a person wrote (docs/production-reads.md, "What people write";
 * docs/decisions/2026-12-31-claude-gets-no-personal-data.md). The database's filter
 * (`masked.words_out`) lets a word through only when it is on this list, so a name, a place or a
 * misspelling is hidden because nobody knows it, not because someone thought of it.
 *
 *   node scripts/known-words.mjs                 how many words each language has
 *   node scripts/known-words.mjs --sql > <file>  a migration that adds the words the texts have now
 *
 * The list comes from no outside data and from no person's text: the words that stand in small letters in the
 * app's own texts (every language file, the tutorials' lines, the docs) and the everyday words in
 * scripts/known-words-lists.mjs. In a script without capitals the app's texts are taken except those that name
 * someone. A name that is also a word is left out (NAMES) or marked, so that it goes with a capital
 * (NAMES_WITH_A_CAPITAL).
 *
 * A word the list lacks is hidden, which is safe, so it is not made again with every change to a text: make a new
 * migration when Claude reads too little.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { COUNTED, DIGIT_WORDS, EVERYDAY, JOINED, NAME_CUES, NAMES, NAMES_WITH_A_CAPITAL, TERMS, TITLES } from './known-words-lists.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The app's languages by their code in the database; those without capitals, and those that write without spaces. */
export const LANGUAGES = ['en', 'fr', 'es', 'pt', 'sw', 'id', 'tl', 'ha', 'ar', 'hi', 'ne', 'bn', 'am', 'my', 'th', 'zh'];
const NO_CAPITALS = ['ar', 'hi', 'ne', 'bn', 'am', 'my', 'th', 'zh'];
const NO_SPACES = ['my', 'th', 'zh'];
const FILE = { zh: 'zh-Hans' };

/** Where the app's texts are: a folder of <language>.json each. */
const TEXTS = ['apps/mobile/src/i18n', 'apps/mobile/src/backup/i18n', 'apps/mobile/src/disguise/i18n', 'apps/mobile/src/nearby/i18n',
  'apps/mobile/src/ownContent/i18n', 'apps/web/worker/i18n', 'apps/invite-email/src/i18n'];
const LINES = 'e2e/tutorials/lines';

/** A word as the list keeps it: the same steps as `masked.plain` in the database. */
export const plain = (w) => w.normalize('NFKC').replace(/[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff]/g, '').replace(/[’‘ʼ`´]/g, '\'').toLowerCase();

const WORD = /[\p{L}\p{M}\u200c\u200d]+(?:['’-][\p{L}\p{M}\u200c\u200d]+)*/gu;
/** A text without what is no word in it: a value's place, a tag, an address, code. */
const bare = (t) => t.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ').replace(/\{\{[^}]*\}\}/g, ' ').replace(/<[^>\n]*>/g, ' ')
  .replace(/\S*(@|:\/\/|www\.)\S*/g, ' ').replace(/\S*[\w-]\.[a-z]{2,}\S*/g, ' ').replace(/\S*[\\/_=]\S*/g, ' ');

const strings = (o, path = '') => (typeof o === 'string' ? [[path, o]] : o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => strings(v, `${path}.${k}`)) : []);
const count = (texts) => {
  const m = new Map();
  for (const t of texts) for (const w of bare(t).match(WORD) ?? []) m.set(w, (m.get(w) ?? 0) + 1);
  return m;
};
const json = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});

function docs(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? docs(join(dir, e.name)) : e.name.endsWith('.md') ? [readFileSync(join(root, dir, e.name), 'utf8')] : []);
}

/** The list: { words: Map(word → languages), labels: Map(word → languages), books: Set, shy: Set }. */
export function knownWords() {
  const never = new Set(NAMES.map(plain));
  const texts = Object.fromEntries(LANGUAGES.map((l) => [l, TEXTS.flatMap((d) => strings(json(join(root, d, `${FILE[l] ?? l}.json`)), d))]));
  const lines = Object.fromEntries(LANGUAGES.map((l) => [l, Object.entries(json(join(root, LINES, `${FILE[l] ?? l}.json`)))]));
  const terms = new Set(TERMS.map(plain));

  // English first: it says which texts name someone, by a word with a capital that English does not know.
  const small = count([...texts.en.map(([, t]) => t), ...LANGUAGES.flatMap((l) => (l === 'es' ? lines[l].map(([k]) => k) : []))]);
  const english = new Set([...EVERYDAY.en, ...[...small.keys()].filter((w) => w === w.toLowerCase())].map(plain));
  const namesSomeone = (t) => (bare(t).match(WORD) ?? []).some((w) => w !== w.toLowerCase() && !terms.has(plain(w)) && (!english.has(plain(w)) || never.has(plain(w))));
  const personal = new Set(texts.en.filter(([p, t]) => /\.books\./.test(p) || namesSomeone(t)).map(([p]) => p));

  const words = new Map();
  const add = (w, l) => {
    const p = plain(w);
    if (!p || [...p].length > 24 || never.has(p) || p.split(/['-]/).some((part) => never.has(part))) return;
    words.set(p, (words.get(p) ?? new Set()).add(l));
  };
  for (const l of LANGUAGES) {
    const free = NO_CAPITALS.includes(l);
    const own = [...texts[l].filter(([p]) => !free || !personal.has(p)).map(([, t]) => t), ...lines[l].filter(([k]) => !free || !namesSomeone(k)).map(([, t]) => t)];
    for (const [w, n] of count(own)) {
      if (free ? !/\p{Script=Latin}/u.test(w) && (!NO_SPACES.includes(l) || (n > 1 && [...w].length <= 12)) : w === w.toLowerCase()) add(w, l);
    }
    for (const w of EVERYDAY[l] ?? []) add(w, l);
  }
  // The docs, in English: a word the docs write more often with a capital in mid-sentence is a name of something.
  const prose = [...docs('docs'), ...readdirSync(root).filter((f) => f.endsWith('.md')).map((f) => readFileSync(join(root, f), 'utf8'))].map(bare);
  const seen = count(prose);
  const capital = new Map();
  for (const t of prose) for (const m of t.matchAll(/(?<=[a-z,] )\p{Lu}[\p{L}'’-]+/gu)) capital.set(plain(m[0]), (capital.get(plain(m[0])) ?? 0) + 1);
  for (const [w, n] of seen) if (n > 2 && /^[a-z]+(?:['’-][a-z]+)*$/.test(w) && w.length > 2 && n > (capital.get(plain(w)) ?? 0)) add(w, 'en');

  // A screen's or a button's name: a short text with a capital, whose words the language knows.
  const labels = new Map();
  const capitalised = new Set(NAMES_WITH_A_CAPITAL.map(plain));
  for (const l of LANGUAGES.filter((x) => !NO_CAPITALS.includes(x))) {
    for (const [p, t] of texts[l]) {
      const its = t.match(WORD) ?? [];
      if (/\.books\./.test(p) || its.length > 3 || /[.{}?!:]/.test(t)) continue;
      for (const w of its) {
        const k = plain(w);
        if (w !== w.toLowerCase() && words.get(k)?.has(l) && !capitalised.has(k) && k.length > 2) labels.set(k, (labels.get(k) ?? new Set()).add(l));
      }
    }
  }
  const books = new Set(LANGUAGES.flatMap((l) => texts[l].filter(([p]) => /\.books\.\w+$/.test(p)).map(([, t]) => plain(t).trim())));
  for (const b of ['psalm', 'song of songs', 'song of solomon', 'psaume', 'salmo', 'zaburi']) books.add(b);
  return { words, labels, books, shy: new Set([...capitalised].filter((w) => words.has(w))) };
}

const quoted = (list) => {
  const out = [];
  let line = '';
  for (const w of list) {
    if (line && line.length + w.length > 160) { out.push(line); line = ''; }
    line += `${line ? ' ' : ''}${w}`;
  }
  return `$w$\n${[...out, line].join('\n')}\n$w$`;
};

/** The migration that fills the database's lists. It only adds and marks: running it again changes nothing. */
export function sql({ words, labels, books, shy }) {
  const by = (map, l) => [...map].filter(([, ls]) => ls.has(l)).map(([w]) => w).sort();
  const list = (kind, items, sep = ' ') => `insert into masked.word_lists (kind, word)\n  select '${kind}', w from regexp_split_to_table(btrim(${sep === ' ' ? quoted(items) : `$w$\n${items.join('\n')}\n$w$`}, E' \\n'), '${sep === ' ' ? '\\s+' : '\\n'}') w on conflict do nothing;`;
  return [
    ...LANGUAGES.map((l) => `insert into masked.known_words as k (word, langs)\n  select distinct w, array['${l}'] from regexp_split_to_table(btrim(${quoted(by(words, l))}, E' \\n'), '\\s+') w\n  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;`),
    ...LANGUAGES.filter((l) => !NO_CAPITALS.includes(l)).map((l) => `update masked.known_words k set labels = k.labels || array['${l}']\n  where not k.labels @> array['${l}'] and k.word in (select regexp_split_to_table(btrim(${quoted(by(labels, l))}, E' \\n'), '\\s+'));`),
    list('name', NAMES.map(plain)), list('capital', [...shy].sort()), list('title', TITLES.map(plain)), list('term', TERMS.map(plain)),
    list('counted', COUNTED.map(plain)), list('digit', DIGIT_WORDS.map(plain)), list('joined', JOINED.map(plain)),
    list('cue', NAME_CUES.map(plain), '\n'), list('book', [...books].sort(), '\n')
  ].join('\n\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const known = knownWords();
  if (process.argv.includes('--sql')) console.log(sql(known));
  else {
    for (const l of LANGUAGES) console.log(`${l}  ${[...known.words].filter(([, ls]) => ls.has(l)).length} words, ${[...known.labels].filter(([, ls]) => ls.has(l)).length} in buttons and screens`);
    console.log(`${known.words.size} words in all, ${known.books.size} names of Bible books, ${known.shy.size} that are also names`);
  }
}
