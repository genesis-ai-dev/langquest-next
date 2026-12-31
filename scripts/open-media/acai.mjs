// Export private translation inputs from the reviewed ACAI checkout.
// Only identifiers in the approved English image catalog can contribute.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { safeName } from './client.mjs';
import { directory, encode, read, verify } from './release.mjs';

const revision = 'c50565436b5ee0cae4a2e392ab7990be45a876bc';
const credit = 'Adapted subject labels and descriptions from ACAI Biblical Entity Data · ' +
  '© 2024 BiblioNexus · © 2025 Mission Mutual · CC BY-SA 4.0 · ' +
  'https://creativecommons.org/licenses/by-sa/4.0/ · ' +
  'https://github.com/BibleAquifer/ACAI/tree/' + revision;

// ACAI gives the two written forms of Chinese separate source identifiers.
const languages = {
  apd: ['apd', 'العربية السودانية'],
  arb: ['arb', 'العربية'],
  bis: ['bi', 'Bislama'],
  fas: ['fa', 'فارسی'],
  fra: ['fr', 'Français'],
  guj: ['gu', 'ગુજરાતી'],
  hau: ['ha', 'Hausa'],
  hin: ['hi', 'हिन्दी'],
  ibo: ['ig', 'Igbo'],
  ind: ['id', 'Bahasa Indonesia'],
  nep: ['ne', 'नेपाली'],
  por: ['pt', 'Português'],
  rus: ['ru', 'Русский'],
  spa: ['es', 'Español'],
  swh: ['sw', 'Kiswahili'],
  tpi: ['tpi', 'Tok Pisin'],
  vie: ['vi', 'Tiếng Việt'],
  zhs: ['zh-Hans', '中文（简体）'],
  zht: ['zh-Hant', '中文（繁體）']
};

function plain(text) {
  return typeof text === 'string' && !/[<>\p{Cc}]/u.test(text)
    ? text.trim() : '';
}

export function localizedSubjects(subjectIds, entries) {
  const labelsByLanguage = new Map();
  const seen = new Set();
  for (const { id, localizations } of entries) {
    if (!subjectIds.has(id)) continue;
    if (seen.has(id)) throw Error('Duplicate ACAI subject ' + id);
    seen.add(id);
    for (const [code, value] of Object.entries(localizations ?? {})) {
      if (!Object.hasOwn(languages, code)) continue;
      const title = plain(value?.preferred_label);
      if (!title) continue;
      const source = value.descriptions?.find(d =>
        d.source === 'acai' && plain(d.description));
      const labels = labelsByLanguage.get(code) ?? {};
      labels[id] = source ? { title, description: source.description.trim() } : { title };
      labelsByLanguage.set(code, labels);
    }
  }
  return Object.entries(languages).flatMap(([language, [tag, name]]) => {
    const labels = labelsByLanguage.get(language);
    return labels ? [{ language, tag, name, credit, labels, episodes: [] }] : [];
  });
}

function approvedSubjects() {
  const pins = read(new URL('./approved.json', import.meta.url));
  const { version, root } = read(join(directory, 'v1/latest.json'));
  if (version !== 1 || root.sha256 !== pins.root) throw Error('Unapproved release');
  const json = ref => JSON.parse(verify(ref,
    readFileSync(join(directory, 'objects', safeName(ref)))));
  const ids = new Set(Object.values(json(root).images)
    .flatMap(ref => json(ref).items.map(item => item.subject)));
  if (ids.size !== pins.subjects) throw Error('Check the approved subjects');
  return ids;
}

function* entriesAt(path) {
  const git = (...args) => execFileSync('git', args, { cwd: path, encoding: 'utf8' });
  if (git('rev-parse', 'HEAD').trim() !== revision ||
      git('status', '--porcelain', '--untracked-files=no')) {
    throw Error('Expected a clean ACAI checkout at ' + revision);
  }
  const files = git('ls-files', '-z', '--', '*/json/*.json').split('\0');
  for (const file of files) if (file) yield read(join(path, file));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , input, output] = process.argv;
  if (!input || !output) throw Error('Specify ACAI and a new private output directory');
  if ((realpathSync(dirname(output)) + sep).startsWith(realpathSync(directory) + sep)) {
    throw Error('Keep translation inputs outside the public directory');
  }
  const profiles = localizedSubjects(approvedSubjects(), entriesAt(input));
  if (!profiles.length) throw Error('No matching translations');
  mkdirSync(output, { mode: 0o700 });
  for (const profile of profiles) {
    writeFileSync(join(output, profile.language + '.json'), encode(profile), { flag: 'wx' });
    console.log(profile.language, Object.keys(profile.labels).length, 'subjects');
  }
}
