// Splits the web app's main file in two (lastingModules.cjs says why): the
// modules that seldom change, and the rest. In a Metro bundle each module is
// a `__d(function, number, [numbers it uses]);` and only the `__r(number)`
// at the end runs any, so the modules may come from two files, as long as the
// page loads both before that end: index.html names the lasting file first.
//
// Where each module starts comes from the bundle's source map, which has one
// section a module, so nothing here reads JavaScript. A module stays in the
// main file unless everything it names is lasting too, so that the lasting
// file works with any main file, and unless an `import()` in it fetches a
// file, whose name changes.
import { createHash } from 'node:crypto';
import { Script } from 'node:vm';
import lastingModules from './lastingModules.cjs';

const { isLastingId } = lastingModules;
/** The end of a module's text: its number and the numbers it uses. Anything else there (an `import()`'s files) does not match. */
const MODULE_END = /,(\d+),\[([\d,]*)\]\);\s*$/;

/** The module's number, when it and every module it uses are lasting ones; null when it must stay. */
function lastingId(text) {
  const end = MODULE_END.exec(text);
  if (!end) return null;
  const numbers = [end[1], ...end[2].split(',').filter(Boolean)].map(Number);
  return numbers.every(isLastingId) ? numbers[0] : null;
}

/** Modules, each with its part of the source map, as one file and its map. */
function joined(modules, tail = '') {
  let line = 0;
  const sections = [];
  let code = '';
  for (const m of modules) {
    sections.push({ offset: { line, column: 0 }, map: m.map });
    code += m.text;
    line += m.text.split('\n').length - 1;
  }
  return { code: code + tail, map: { version: 3, sections } };
}

/**
 * `code` and its source map as two files: `lasting` (its modules in the order
 * of their numbers, so an app that uses them in another order gives the same
 * file) and `main`, which must load after it.
 */
export function splitEntry(code, map) {
  const lines = code.split('\n');
  const starts = (map.sections ?? []).map((s) => s.offset.line);
  if (!starts.length || map.sections.some((s) => s.offset.column !== 0)) throw new Error('splitEntry: the source map does not have a section for each module');
  let end = lines.length;
  while (end > 0 && !/^__r\(\d+\);$/.test(lines[end - 1] ?? '')) end -= 1;
  while (end > 0 && /^__r\(\d+\);$/.test(lines[end - 1] ?? '')) end -= 1;
  if (end <= starts.at(-1)) throw new Error('splitEntry: the bundle does not end by running its first modules');
  const modules = map.sections.map((s, i) => {
    const text = lines.slice(starts[i], starts[i + 1] ?? end).join('\n') + '\n';
    if (!text.startsWith('__d(')) throw new Error(`splitEntry: line ${starts[i] + 1} of the bundle does not start a module`);
    return { text, map: s.map, id: lastingId(text) };
  });
  if (starts[0] !== 0) throw new Error('splitEntry: the bundle starts with something that is not a module');
  const lasting = joined(modules.filter((m) => m.id !== null).sort((a, b) => a.id - b.id));
  const main = joined(modules.filter((m) => m.id === null), lines.slice(end).join('\n'));
  // Cut in the wrong place, one of the two would not read as JavaScript.
  for (const file of [lasting, main]) new Script(file.code);
  return { lasting, main };
}

/** A file's name from its own text, as Expo names its files. */
export const named = (kind, code) => `${kind}-${createHash('md5').update(code).digest('hex')}.js`;
