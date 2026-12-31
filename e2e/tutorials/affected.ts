// Which tutorial videos a pull request may break, and in which languages
// (docs/tutorial-videos.md "Before a change merges",
// docs/decisions/2026-12-14-film-agents-fix-films-alone.md). The check
// film-steps.yml walks those videos without voice or film (make-videos.ts
// --dry) on the pull request's code, so a change that moves a button, renames
// it or writes its words another way shows as a red check before it merges,
// not as a failed film the night after.
//
// A video may break when, since the pull request's base:
// - its script, or a film file it imports (e2e/tutorials/<name>.ts), changed:
//   in every language filmed;
// - the own code of a screen it shows changed (screens.ts): in every language;
// - an app catalog changed a line that the video's script or its film files
//   name, by its key or by its English words: in that language, or in every
//   language when the English line changed (the films find a line in another
//   language through its English one, ui.ts).
// - the code that writes the app's words (apps/mobile/src/i18n/*.ts, how a
//   name is cut, joined or written with a capital): every video, in every
//   language. Pull requests 1079 and 1082 changed this code and broke two
//   French and two Spanish films (2026-12-11).
// - the code that plays every script and moves the light (film.ts,
//   light-times.ts): every video, in every language.
// Other code that many screens share slots no video, as at night
// (screens.ts): about half the merges change some of it, and walking every
// video in three languages for each would hold the runners for hours. The
// night's films still try every video.
//
//   npx tsx e2e/tutorials/affected.ts --base <commit> --languages en,fr,es
//
// Prints `walks=<JSON>` for $GITHUB_OUTPUT: one { language, videos } for each
// language with a video to walk, and a table of why to stderr (the summary).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { importsOf, screenCode, stepScreens, type Files } from './screens';

/** What a check needs of a video. */
export interface Video { id: string; steps: { screen: string }[]; notIn?: string[]; staff?: true }

/** A video to walk, in these languages, and why. */
export interface Walk { languages: Set<string>; why: string[] }

const CATALOG = /^apps\/mobile\/src\/(?:(?:backup|nearby)\/)?i18n\/([a-z]{2,3}(?:-[A-Z][a-z]{3})?)\.json$/;
const FILM = /^\.\/([\w-]+)$/;
/** The code that writes the app's words: shared by every screen, and what the films in other languages depend on most. */
const WORDS_CODE = /^apps\/mobile\/src\/i18n\/[^/]+\.ts$/;
/** The code that plays every script and moves the light: no script imports it. */
const PLAYS = /^e2e\/tutorials\/(film|light-times)\.ts$/;

type Catalog = { [key: string]: string | Catalog };
/** A catalog's lines by their dotted key. */
export function lines(json: string | null): Map<string, string> {
  const out = new Map<string, string>();
  if (!json) return out;
  let catalog: Catalog;
  try {
    catalog = JSON.parse(json) as Catalog;
  } catch {
    return out;
  }
  const walk = (c: Catalog, at: string) => {
    for (const [k, v] of Object.entries(c)) {
      const key = at ? `${at}.${k}` : k;
      if (typeof v === 'string') out.set(key, v);
      else if (v && typeof v === 'object') walk(v, key);
    }
  };
  walk(catalog, '');
  return out;
}

/** The keys whose line is new, gone or different. */
export function changedKeys(before: Map<string, string>, after: Map<string, string>): string[] {
  return [...new Set([...before.keys(), ...after.keys()])].filter((k) => before.get(k) !== after.get(k)).sort();
}

/**
 * What a script names a line by: its key, and its English words without the `{{name}}` holes (the longest piece
 * of 4 letters or more; a shorter line only as a whole string, quoted).
 */
export function namesOf(key: string, english: readonly (string | undefined)[]): { pieces: string[]; quoted: string[] } {
  const pieces: string[] = [];
  const quoted = [key];
  for (const e of english) {
    if (!e) continue;
    const longest = e.split(/\{\{[^}]*\}\}|\$t\([^)]*\)|<[^>]*>/).map((p) => p.trim()).sort((a, b) => b.length - a.length)[0] ?? '';
    if (longest.length >= 4) pieces.push(longest);
    else if (e.trim()) quoted.push(e.trim());
  }
  return { pieces, quoted };
}

/** Whether a script's text names any of these. */
export function names(text: string, n: { pieces: string[]; quoted: string[] }): boolean {
  return n.pieces.some((p) => text.includes(p)) || n.quoted.some((q) => [`'${q}'`, `"${q}"`, `\`${q}\``].some((s) => text.includes(s)));
}

/** A video's script and every film file it imports, on and on (e2e/tutorials/<name>.ts). */
export function filmFiles(files: Files, id: string): Set<string> {
  const seen = new Set<string>();
  for (const queue = [`e2e/tutorials/${id}.ts`]; queue.length;) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    const text = files.read(file);
    if (text === null) continue;
    seen.add(file);
    for (const i of importsOf(text)) {
      const m = FILM.exec(i);
      if (m) queue.push(`e2e/tutorials/${m[1]}.ts`);
    }
  }
  return seen;
}

/** The videos a change may break, by id, each with the languages to walk and why. */
export function affected(videos: readonly Video[], changed: readonly string[], before: Files, after: Files, languages: readonly string[]): Map<string, Walk> {
  const out = new Map<string, Walk>();
  const add = (v: Video, langs: readonly string[], why: string) => {
    const these = langs.filter((l) => languages.includes(l) && !v.notIn?.includes(l));
    if (!these.length) return;
    const w = out.get(v.id) ?? { languages: new Set<string>(), why: [] };
    these.forEach((l) => w.languages.add(l));
    if (!w.why.includes(why)) w.why.push(why);
    out.set(v.id, w);
  };
  const changes = new Set(changed);
  const words = changed.find((f) => WORDS_CODE.test(f));
  const plays = changed.find((f) => PLAYS.test(f));
  const code = changed.some((f) => f.startsWith('apps/mobile/')) ? screenCode(after) : null;
  // The catalogs' changed lines, with what names them in a script: the app's own, and backups' and Share nearby's (words.ts).
  const catalogs = changed.flatMap((f) => {
    const m = CATALOG.exec(f);
    if (!m) return [];
    const language = m[1]!;
    const englishFile = path.posix.join(path.posix.dirname(f), 'en.json');
    const english = { before: lines(before.read(englishFile)), after: lines(after.read(englishFile)) };
    const keys = changedKeys(lines(before.read(f)), lines(after.read(f)));
    return keys.length ? [{ file: f, language, keys: keys.map((k) => ({ key: k, names: namesOf(k, [english.before.get(k), english.after.get(k)]) })) }] : [];
  });
  for (const v of videos) {
    if (v.staff) continue;
    const film = filmFiles(after, v.id);
    if (words) add(v, languages, `the code that writes the app's words changed (${words})`);
    if (plays) add(v, languages, `the code that plays every video changed (${plays})`);
    for (const f of film) if (changes.has(f)) add(v, languages, `${f} changed`);
    if (code) {
      for (const screen of new Set(stepScreens(v))) {
        const own = code.own.get(screen);
        const hit = own && changed.find((f) => own.has(f));
        if (hit) add(v, languages, `the ${screen} screen's code changed (${hit})`);
      }
    }
    if (catalogs.length) {
      const text = [...film].map((f) => after.read(f) ?? '').join('\n');
      for (const c of catalogs) {
        const hit = c.keys.find((k) => names(text, k.names));
        if (hit) add(v, c.language === 'en' ? languages : [c.language], `${c.file} changed ${hit.key}, which the video names`);
      }
    }
  }
  return out;
}

/** One walk for each language, with its videos, for a job matrix. */
export function walksOf(found: Map<string, Walk>, languages: readonly string[]): { language: string; videos: string }[] {
  return languages.map((language) => ({ language, videos: [...found].filter(([, w]) => w.languages.has(language)).map(([id]) => id).sort().join(' ') }))
    .filter((w) => w.videos);
}

if (process.argv[1]?.endsWith('affected.ts')) {
  const args = process.argv.slice(2);
  const flag = (name: string) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
  const base = flag('--base');
  const languages = (flag('--languages') ?? 'en').split(',').map((l) => l.trim()).filter(Boolean);
  if (!base || !/^[0-9a-f]{7,40}$/.test(base)) {
    console.error('usage: npx tsx e2e/tutorials/affected.ts --base <commit> --languages en,fr,es');
    process.exit(2);
  }
  const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const at = (ref: string): Files => ({
    read: (file) => {
      try {
        return ref === 'HEAD' ? readFileSync(file, 'utf8') : git('show', `${ref}:${file}`);
      } catch {
        return null;
      }
    }
  });
  const changed = git('diff', '--name-only', base, 'HEAD').split('\n').filter(Boolean);
  // A script that waits for its feature (released.ts) is walked too, so it still works on the day people get it.
  const { SCRIPTS } = await import('./all');
  const found = affected(Object.values(SCRIPTS), changed, at(base), at('HEAD'), languages);
  console.error(found.size ? `| Video | Languages | Why |\n| --- | --- | --- |\n${[...found].map(([id, w]) => `| ${id} | ${[...w.languages].join(', ')} | ${w.why.slice(0, 3).join('; ')} |`).join('\n')}`
    : `No video names what this change changed (${changed.length} files).`);
  console.log(`walks=${JSON.stringify(walksOf(found, languages))}`);
}
