// What a tutorial video says in a language now, from this checkout's files: the lines its language has
// (lines/<language>.json), and its script as said, hashed (why.ts `scriptOf`). Shared by the filming (nightly.ts) and
// by what takes a fix's test film in (take-test-films.ts), so both mean the same script.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { TUTORIALS } from './all';
import { scriptOf } from './why';

/** What says an English line in a language; English where the language has no words for it yet. */
export function sayIn(language: string): (english: string) => string {
  const file = path.join('e2e', 'tutorials', 'lines', `${language}.json`);
  const lines = language === 'en' || !existsSync(file) ? {} : JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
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
