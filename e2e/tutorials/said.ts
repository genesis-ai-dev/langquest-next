// What a tutorial video says in a language now, from this checkout's files: the lines its language has
// (lines/<language>.json), and its script as said, hashed (why.ts `scriptOf`). Shared by the filming (nightly.ts) and
// by what takes a fix's test film in (take-test-films.ts), so both mean the same script.
//
// A line no one translated yet is translated on the runner (translate-lines.ts), and Gemini words it another way each
// time. So the language's release keeps those lines (`linesName`), and the next filming says them as they are: else
// every video with such a line reads as changed, and is filmed again each night.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { TUTORIALS } from './all';
import { scriptOf } from './why';

/** English lines, each with what a language says for it. */
export type Lines = Record<string, string>;
/** The lines translated on a runner and not in this repository, as a language's release and a test film's run keep them. */
export const linesName = (language: string) => `lines-${language}.json`;
const repoFile = (language: string) => `e2e/tutorials/lines/${language}.json`;
/** Lines from a file; none when it is not there. */
export const readLines = (file: string): Lines => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as Lines : {});
/** The lines of `have`, then those of `kept` that it lacks: a line someone put in the repository wins. */
export const withKept = (have: Lines, kept: Lines): Lines => ({ ...have, ...Object.fromEntries(Object.entries(kept).filter(([en]) => !have[en])) });
/** The lines of `now` that `committed` lacks. */
export const linesAdded = (now: Lines, committed: Lines): Lines => Object.fromEntries(Object.entries(now).filter(([en]) => !committed[en]));

/** The lines this checkout got since its commit: what the release kept, and what was translated here. */
export function linesMadeHere(language: string): Lines {
  let committed: Lines = {};
  try {
    committed = JSON.parse(execFileSync('git', ['show', `HEAD:${repoFile(language)}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })) as Lines;
  } catch { /* a language with no lines in the repository yet */ }
  return linesAdded(readLines(repoFile(language)), committed);
}

/** What says an English line in a language; English where the language has no words for it yet. `kept`: more lines, for those the repository lacks. */
export function sayIn(language: string, kept: Lines = {}): (english: string) => string {
  const lines = language === 'en' ? {} : withKept(readLines(repoFile(language)), kept);
  return (english) => (language === 'en' ? english : lines[english] ?? english);
}

/** A video's own file, or '' when there is none. */
export function scriptSource(id: string): string {
  const file = path.join('e2e', 'tutorials', `${id}.ts`);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

/** A video's script now, as `say` says it. */
export const scriptNow = (id: string, say: (english: string) => string) =>
  scriptOf(scriptSource(id), TUTORIALS[id]!.steps.map((s) => (s.say ? say(s.say) : undefined)), TUTORIALS[id]!.speech ?? []);
