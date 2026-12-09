/**
 * The files the library's study guides and key-word lists name, asked of where they live
 * (`npm run library:seed -- --check-files`, library/README.md).
 *
 * A guide names its step audio, pictures and maps by web address on its publisher's store, and a
 * phone downloads them from there (study/studyFiles.ts). FIA deletes a step's recording when it
 * publishes a newer version of it, so an address that loaded when the guides were fetched can answer
 * 403 by the time they are published: in December 2026 a third of the English step audio Bible
 * Aquifer named did. Asking for every address before publishing finds those first.
 */
import type { LibraryDoc } from '@langquest-next/core';

/** The formats whose documents name files a phone downloads: guides, and key-word lists. */
const NAMING = new Set(['study@1', 'study@2', 'material@1']);

/**
 * Every web address the documents name, with where each is named: `eng GEN 2:4-25 steps.hear.audio`.
 * A path goes by each element's `id` or `ref` where it has one, so it reads as the guide does.
 */
export function namedFiles(documents: readonly { body: LibraryDoc }[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { body } of documents) {
    if (!NAMING.has(body.format)) continue;
    const doc = body as { language?: string; ref?: string; title?: string; name?: string };
    const where = [doc.language, doc.ref ?? doc.title ?? doc.name].filter(Boolean).join(' ');
    const walk = (value: unknown, path: string[]) => {
      if (Array.isArray(value)) {
        value.forEach((v, i) => {
          const key = v && typeof v === 'object' ? (v as { id?: unknown; ref?: unknown }).id ?? (v as { ref?: unknown }).ref : undefined;
          walk(v, [...path, typeof key === 'string' ? key : String(i)]);
        });
      } else if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) {
          if ((k === 'url' || k === 'audioUrl') && typeof v === 'string' && /^https?:\/\//.test(v)) {
            const place = `${where} ${[...path, ...(k === 'audioUrl' ? ['audio'] : [])].join('.')}`;
            out.set(v, [...(out.get(v) ?? []), place]);
          } else if (k !== 'deps') {
            walk(v, [...path, k]);
          }
        }
      }
    };
    walk(body, []);
  }
  return out;
}

/** What an address answered: an HTTP status, or why it could not be asked. */
export type FileAnswer = number | string;

/**
 * Ask one address whether it is there, without downloading it: HEAD, or the first byte where a
 * server refuses HEAD. Tries three times when the request itself fails.
 */
export async function askStore(url: string, get: typeof fetch = fetch): Promise<FileAnswer> {
  let last = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const head = await get(url, { method: 'HEAD' });
      if (head.status !== 405 && head.status !== 501) return head.status;
      const first = await get(url, { headers: { Range: 'bytes=0-0' } });
      await first.body?.cancel();
      return first.status;
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
  }
  return last || 'no answer';
}

/** Ask every address, `concurrency` at a time. */
export async function checkFiles(urls: readonly string[], ask: (url: string) => Promise<FileAnswer> = askStore, concurrency = 16): Promise<Map<string, FileAnswer>> {
  const answers = new Map<string, FileAnswer>();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, async () => {
    while (next < urls.length) {
      const url = urls[next++]!;
      answers.set(url, await ask(url));
    }
  }));
  return answers;
}

const loaded = (a: FileAnswer | undefined) => typeof a === 'number' && a >= 200 && a < 300;

/** What a file is, by the first step of its path: what a person reading the report calls it. */
function kindOf(place: string): string {
  const path = place.slice(place.lastIndexOf(' ') + 1);
  const first = path.split('.')[0];
  if (first === 'steps') return 'step audio';
  if (first === 'resources') return 'pictures and maps';
  if (first === 'terms' || first === 'words') return 'key-word audio';
  return first ?? path;
}

export interface FilesReport {
  /** Addresses asked. */
  total: number;
  /** Those that did not load, each with its answer and every place that names it. */
  failed: { url: string; answer: FileAnswer; places: string[] }[];
  /** For the console: the counts, by answer, by kind and by language, and the first few that failed. */
  text: string;
  /** One line per address that did not load: its answer, the address, where it is named. */
  tsv: string;
}

export function filesReport(named: ReadonlyMap<string, readonly string[]>, answers: ReadonlyMap<string, FileAnswer>): FilesReport {
  const failed = [...named].filter(([url]) => !loaded(answers.get(url))).map(([url, places]) => ({ url, answer: answers.get(url) ?? 'not asked', places: [...places] }));
  const count = (keys: string[]) => [...keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>())]
    .sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
  const lines = [`files: ${named.size - failed.length} of ${named.size} load`];
  if (failed.length) {
    lines.push(
      `  did not load: ${count(failed.map((f) => String(f.answer)))}`,
      `  by kind: ${count(failed.map((f) => kindOf(f.places[0]!)))}`,
      `  by language: ${count(failed.map((f) => f.places[0]!.split(' ')[0]!))}`,
      ...failed.slice(0, 10).map((f) => `  ${f.answer}  ${f.url}  (${f.places[0]}${f.places.length > 1 ? ` and ${f.places.length - 1} more` : ''})`),
      ...(failed.length > 10 ? [`  and ${failed.length - 10} more`] : [])
    );
  }
  const tsv = failed.map((f) => [f.answer, f.url, f.places.join('; ')].join('\t')).join('\n');
  return { total: named.size, failed, text: lines.join('\n'), tsv: tsv && `${tsv}\n` };
}
