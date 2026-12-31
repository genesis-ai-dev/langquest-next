// Fills in e2e/tutorials/lines/<language>.json: each video's title and lines
// in every app language, for film.ts to say when TUTORIAL_LANGUAGE is set.
// Only lines a language lacks are translated, by Gemini in one batch job
// (a request per video and language), with the app's own words for what the
// lines name ("Tap Save Profile.") from its catalogs, so a video says what
// its screens show. The app's catalogs are machine translations approved as
// they are (decisions.md 81); these lines are made the same way.
//
//   npx tsx e2e/tutorials/translate-lines.ts [language ...] [--kept <dir>]
//   TUTORIAL_TRANSLATE_SHOW=1 npx tsx e2e/tutorials/translate-lines.ts es   (what Gemini is asked)
//
// `--kept`: a folder with lines-<language>.json (said.ts `linesName`), the lines earlier runs translated. They go into
// lines/<language>.json first, so that a line is translated one time.
// GEMINI_API_KEY is sent when it is set; what Gemini counted is kept, and a refusal only a person can fix is said on the ops dashboard, as in gemini-voice.mjs.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { UI_LANGUAGES } from '@langquest-next/core';
import { TUTORIALS } from './all';
import { geminiNeedsYou, needsYou } from './needs-you.mjs';
import { RUTHS_WORDS } from './readings';
import { linesName, readLines, withKept, type Lines } from './said';
import { videosNamed } from './tutorial';
import { appWords, type Catalog } from './words';

const MODEL = process.env['TUTORIAL_TRANSLATE_MODEL'] ?? 'gemini-pro-latest';
const API = 'https://generativelanguage.googleapis.com/v1beta';
const headers: Record<string, string> = { 'content-type': 'application/json' };
if (process.env['GEMINI_API_KEY']) headers['x-goog-api-key'] = process.env['GEMINI_API_KEY'];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function flat(c: Catalog, prefix = '', into = new Map<string, string>()): Map<string, string> {
  for (const [k, v] of Object.entries(c)) typeof v === 'string' ? into.set(prefix + k, v) : flat(v, `${prefix}${k}.`, into);
  return into;
}
const linesFile = (code: string) => path.join('e2e', 'tutorials', 'lines', `${code}.json`);
const english = flat(appWords('en'));

/** The "…" that ends a button which asks before it acts, and words that say the app is busy. */
const ELLIPSIS = /\s*(…|\.\.\.)$/;

/** The app's words that a video's lines name, with what the app says for each in this language. */
function glossary(lines: string[], target: Map<string, string>): string[] {
  const said = new Map<string, Set<string>>();
  for (const [key, en] of english) {
    // A button that asks before it acts ends with "…" on the screen ("Move past this checkpoint…"), and a line names
    // it without ("Tap Move past this checkpoint."). Words that say the app is busy end the same way ("Creating…")
    // and are no name, so such words count only where a line says to tap them.
    const asks = ELLIPSIS.test(en.trim());
    const words = en.trim().replace(ELLIPSIS, '');
    // A name on the screen: capitalised, more than a little word, not a sentence.
    if (!/^[A-Z0-9]/.test(words) || words.length < 4 || words.length > 40 || words.includes('{{') || words.split(' ').length > 5) continue;
    const pattern = new RegExp(`${asks ? '(^|[^\\w])[Tt]ap ' : '(^|[^\\w])'}${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w])`);
    const theirs = target.get(key)?.trim().replace(ELLIPSIS, '');
    if (!theirs || !lines.some((l) => pattern.test(l))) continue;
    said.set(words, (said.get(words) ?? new Set()).add(theirs));
  }
  return [...said].sort((a, b) => b[0].length - a[0].length).slice(0, 120).map(([en, t]) => `"${en}" → ${[...t].map((x) => `"${x}"`).join(' or ')}`);
}

function prompt(language: string, title: string, lines: string[], missing: string[], example: Record<string, string>, words: string[], named: string[]): string {
  return [
    `Translate the narration of a short how-to video about the LangQuest app into ${language}. LangQuest is a phone app that teams use to record Bible translations in their own languages. The narration is spoken by a computer voice over a screen recording of the app in ${language}, to people new to phones, so it must be short, plain, natural spoken ${language}.`,
    '',
    'Rules:',
    `- When a line names something on the screen (a button, a tab, a title), use exactly the app's own ${language} words for it, from the list below.`,
    '- Keep people\'s names (Grace, Daniel, Peter...), the made-up language names (Lumari, Kitara...) and organization names as they are.',
    `- Write book names of the Bible in ${language}; write numbers as they are said aloud in ${language} where the English spells them out.`,
    '- Address the viewer the way the examples do. Say "tap" the way the examples do.',
    '- Translate the meaning, not word for word. Do not add or drop information.',
    ...(named.length ? [`- When a line names another video by its title, in quotation marks, use exactly that video's ${language} title, from the list below, in the quotation marks that ${language} uses. "The description below" is the text under the video on YouTube.`] : []),
    '',
    `The video: "${title}". All its lines, in order:`,
    ...lines.map((l, i) => `${i + 1}. ${l}`),
    '',
    `The app's own ${language} words for what the lines name:`,
    ...(words.length ? words : ['(none)']),
    '',
    ...(named.length ? [`The ${language} titles of the other videos that the lines name:`, ...named, ''] : []),
    `Examples of lines already translated into ${language} for another video:`,
    ...Object.entries(example).slice(0, 8).map(([en, t]) => `"${en}" → "${t}"`),
    '',
    'Translate these, and return a JSON array of {"en": <the English exactly as given>, "text": <the translation>}:',
    ...missing.map((l) => JSON.stringify(l))
  ].join('\n');
}

async function call(url: string, init?: RequestInit): Promise<any> {
  let lastError = '';
  for (let attempt = 1; attempt <= 6; attempt++) {
    const res = await fetch(url, { headers, ...init });
    if (res.ok) return res.json();
    const body = await res.text();
    lastError = `${res.status} ${body.slice(0, 300)}`;
    // Google has said "credits are depleted" with 429 as well as 402: no try again gets past it.
    const problem = geminiNeedsYou(res.status, body);
    if (problem) needsYou(problem);
    if (problem || (res.status !== 429 && res.status < 500)) break;
    await sleep(2000 * 2 ** attempt);
  }
  throw new Error(lastError);
}

const wanted = process.argv.slice(2);
const keptAt = wanted.indexOf('--kept');
const keptDir = keptAt < 0 ? undefined : wanted.splice(keptAt, 2)[1];
const languages = UI_LANGUAGES.filter((l) => l.code !== 'en' && (!wanted.length || wanted.includes(l.code)));
const jobs: { code: string; missing: string[]; text: string }[] = [];
const files = new Map<string, Lines>();
for (const language of languages) {
  const committed = readLines(linesFile(language.code));
  const have = keptDir ? withKept(committed, readLines(path.join(keptDir, linesName(language.code)))) : committed;
  if (Object.keys(have).length > Object.keys(committed).length) writeFileSync(linesFile(language.code), JSON.stringify(have, null, 1) + '\n');
  files.set(language.code, have);
  const target = flat(appWords(language.code));
  // Each video's lines, and what Ruth says into the microphone in them.
  const videos = [
    ...Object.values(TUTORIALS).map((t) => ({ title: t.title, lines: [...new Set(t.steps.flatMap((s) => [s.chapter, s.say].filter((l) => l !== undefined)))], titled: true, names: videosNamed(t).map((id) => TUTORIALS[id]!.title) })),
    { title: 'What a reviewer says into the microphone: her feedback, and passages said again in her own language', lines: RUTHS_WORDS, titled: false, names: [] }
  ];
  for (const tutorial of videos) {
    const lines = tutorial.lines;
    const missing = [...(tutorial.titled ? [tutorial.title] : []), ...lines].filter((l) => !have[l]);
    if (!missing.length) continue;
    jobs.push({ code: language.code, missing, text: prompt(`${language.english} (${language.name})`, tutorial.title, lines, missing, have, glossary([tutorial.title, ...lines], target), tutorial.names.filter((n) => have[n]).map((n) => `"${n}" → "${have[n]}"`)) });
  }
}
if (!jobs.length) { console.log('Every line is translated.'); process.exit(0); }
// TUTORIAL_TRANSLATE_SHOW=1: print what Gemini would be asked for the first video, and stop.
if (process.env['TUTORIAL_TRANSLATE_SHOW'] === '1') { console.log(jobs[0]!.text); process.exit(0); }
console.log(`${jobs.length} videos to translate, ${jobs.reduce((n, j) => n + j.missing.length, 0)} lines, with ${MODEL}`);

const schema = { type: 'ARRAY', items: { type: 'OBJECT', properties: { en: { type: 'STRING' }, text: { type: 'STRING' } }, required: ['en', 'text'] } };
let job = await call(`${API}/models/${MODEL}:batchGenerateContent`, {
  method: 'POST',
  body: JSON.stringify({ batch: { display_name: `tutorial lines translated (${jobs.length})`, input_config: { requests: { requests: jobs.map((j, i) => ({
    request: { contents: [{ parts: [{ text: j.text }] }], generationConfig: { responseMimeType: 'application/json', responseSchema: schema } },
    metadata: { key: String(i) }
  })) } } } })
});
const name = job.name as string;
console.log(`Gemini's batch ${name}`);
for (;;) {
  const state = (job.metadata ?? job).state as string;
  if (state === 'BATCH_STATE_SUCCEEDED') break;
  if (state !== 'BATCH_STATE_PENDING' && state !== 'BATCH_STATE_RUNNING') throw new Error(`Gemini's batch ${name} ended ${state}`);
  await sleep(20_000);
  job = await call(`${API}/${name}`);
}

const replies = (job.response ?? job.metadata?.output)?.inlinedResponses?.inlinedResponses ?? [];
const used = { model: MODEL, requests: replies.length, in: 0, out: 0, thinking: 0 };
for (const reply of replies) {
  const u = reply.response?.usageMetadata;
  used.in += u?.promptTokenCount ?? 0;
  used.out += u?.candidatesTokenCount ?? 0;
  used.thinking += u?.thoughtsTokenCount ?? 0;
}
const usage = process.env['TUTORIAL_GEMINI_USAGE'] ?? path.join('e2e', 'results', 'tutorials', 'gemini-usage.jsonl');
mkdirSync(path.dirname(usage), { recursive: true });
appendFileSync(usage, `${JSON.stringify(used)}\n`);

const problems: string[] = [];
for (const reply of replies) {
  const j = jobs[Number(reply.metadata?.key)];
  if (!j) continue;
  const text = reply.response?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? '';
  let pairs: { en: string; text: string }[] = [];
  try { pairs = JSON.parse(text); } catch { problems.push(`${j.code}: not JSON (${JSON.stringify(reply.error ?? text.slice(0, 120))})`); continue; }
  const file = files.get(j.code)!;
  for (const en of j.missing) {
    const t = pairs.find((p) => p.en.trim() === en.trim())?.text.trim();
    if (t) file[en] = t; else problems.push(`${j.code}: no translation of "${en}"`);
  }
}
for (const [code, file] of files) writeFileSync(linesFile(code), JSON.stringify(file, null, 1) + '\n');
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('Done.');
