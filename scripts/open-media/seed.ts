// Convert the reviewed public tree into ordinary LangQuest documents. A
// phone never reads a live catalog, nor does a team acquire someone else's work.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  canonicalJson, helpPlace, kindOfDoc, orgVerses, parseRef, validateDoc, withDeps,
  type DictionaryEntry, type DictionaryWord, type DiscussionAudio, type HelpRow,
  type KeyWordDoc, type LanguoidRef, type LibraryDoc, type VersificationDoc
} from '@langquest-next/core';
import { libraryFilesOf } from '../../packages/core/src/libraryInUse';
import { ubsTerms, UBS_LEXICONS } from '../../server/aquiferUbs';
import { buildLibrary } from '../library-seed';
import { directory, encode, read, sha, verify } from './release.mjs';
import { origin, safeName } from './client.mjs';

interface Ref { sha256: string; path: string; bytes: number }
interface View { number: number; caption: string; preview: Ref }
interface Subject { id: string; subject: string; title: string; examples: string[]; direct: string[]; cover: number; views: View[] }
interface Episode {
  id: string; book?: string; ref?: string; subject?: string;
  seconds?: number; title: string; transcript?: Ref;
  variants?: { role: string; type: string; url: string }[];
}
interface Label { title: string; description?: string; captions?: Record<string, string> }
const imageCredit = 'Frontier R&D · CC0 · AI-assisted illustration';
const credits = 'Open Bible Media Library · Frontier R&D · AI-assisted draft · bibletranslation.org/en/sources/';
const entityCredit = 'Adapted ACAI links © 2024 BiblioNexus · CC BY-SA 4.0 · github.com/BibleAquifer/ACAI';
const json = (ref: Ref) => JSON.parse(verify(ref, readFileSync(join(directory, 'objects', safeName(ref)))));
const approved = JSON.parse(readFileSync(new URL('./approved.json', import.meta.url), 'utf8'));

function linksFor(cache: string, eng: VersificationDoc) {
  const links = new Map<string, { id: string; refs: string[] }>();
  for (const kind of ['flora', 'fauna', 'realia'] as const) {
    const dir = join(cache, 'aquifer_articles', UBS_LEXICONS[kind].repo);
    const words = readdirSync(dir).filter(n => n.endsWith('.content.json')).sort().flatMap(n =>
      ubsTerms(kind, read(join(dir, n)).filter((a: { language: string }) => a.language === 'eng')));
    const byId = new Map(words.map(w => [w.id, w]));
    const entities = join(cache, 'acai', kind, 'json');
    for (const name of readdirSync(entities).filter(n => n.endsWith('.json')).sort()) {
      const entry = read(join(entities, name));
      for (const alt of entry.alternate_sources?.['ubs' + kind] ?? []) {
        const word = byId.get(alt.toUpperCase());
        if (!word) continue;
        if (links.has(entry.id)) throw Error('Ambiguous word identity ' + entry.id);
        const refs = new Set<string>();
        for (const link of word.links ?? []) {
          const span = 'ref' in link && parseRef(link.ref);
          if (span) for (const verse of orgVerses(eng, span)) refs.add(verse);
        }
        links.set(entry.id, { id: word.id, refs: [...refs] });
      }
    }
  }
  return links;
}

export function mediaCatalog(cache: string) {
  const pointer = read(join(directory, 'v1/latest.json'));
  if (pointer.version !== 1 || pointer.root.sha256 !== approved.root) throw Error('Unapproved media release');
  const root = json(pointer.root);
  if (root.version !== 1) throw Error('Unknown release version');
  const subjects: Subject[] = Object.values<Ref>(root.images).flatMap(ref => json(ref).items);
  if (subjects.length !== approved.subjects) throw Error('Incomplete release');
  const current = read(join(directory, 'v1/languages.json'));
  if (current.version !== 1 || current.root.sha256 !== approved.languages) throw Error('Unapproved language index');
  const index = json(current.root);
  if (index.version !== 1 || index.languages.eng.manifest.sha256 !== approved.root) throw Error('Wrong base edition');
  const available = buildLibrary({ examples: false });
  const english = available.items.find(i => i.itemId === 'langquest.versification.eng')!;
  const links = linksFor(cache, available.documents.find(d => d.hash === english.docHash)!.body as VersificationDoc);
  // ISO zxx means no linguistic content. Its picture cards show a verse
  // reference, never a caption in a language the team did not choose.
  return { available, links, subjects, root, languages: {
    ...index.languages, zxx: { name: 'No captions', labels: 0, recordings: 0 }
  } };
}

export function mediaBuild(cache: string, speech: string | null, languoid: LanguoidRef | null) {
  return buildEdition(mediaCatalog(cache), 'eng', speech, languoid);
}

export function buildEdition(catalog: ReturnType<typeof mediaCatalog>, language: string,
  speech: string | null, languoid: LanguoidRef | null) {
  const { available, links, subjects, root, languages } = catalog;
  const original = language === 'eng';
  if (!Object.hasOwn(languages, language)) throw Error('Unknown edition ' + language);
  const meta = languages[language];
  const neutral = language === 'zxx';
  const edition = neutral ? { version: 1, language, groups: {} } : json(meta.manifest);
  if (edition.version !== 1 || (!original && language !== edition.language)) throw Error('Wrong edition');
  const episodes: Episode[] = Object.values<Ref>(edition.groups).flatMap(ref => {
    const group = json(ref);
    if (group.language !== language) throw Error('Wrong episode language');
    return group.items.filter((e: { kind: string }) => ['passages', 'overviews', 'topics'].includes(e.kind));
  });
  const labels = new Map<string, Label>();
  for (const ref of Object.values<Ref>(edition.labels ?? {})) {
    const group = json(ref);
    if (group.language !== language) throw Error('Wrong label language');
    for (const [k, v] of Object.entries<Label>(group.labels)) labels.set(k, v);
  }
  if ((original && episodes.length !== approved.episodes) || (!original && labels.size !== meta.labels)) throw Error('Incomplete edition');
  // Separate patterns keep earlier clients from collapsing independent
  // resource choices into a single-language study guide.
  const titleOf = (name: string) => original ? name : name + ' (' + meta.name + ')';
  const patternOf = (name: string) => original ? name : name + ' [' + language + ']';
  const attribution = original || neutral ? '' : ' · ' + edition.credit;
  const build: typeof available = { items: [], documents: [] };
  const docs = new Set<string>();
  function put(doc: LibraryDoc) {
    const body = withDeps(doc);
    const invalid = validateDoc(body);
    if (invalid) throw Error(body.format + ': ' + invalid);
    for (const d of 'deps' in body ? body.deps : []) if (!docs.has(d)) throw Error('Missing dependency ' + d);
    const data = Buffer.from(canonicalJson(body));
    if (data.length > 4194304) throw Error('Oversized ' + body.format);
    const hash = sha(data);
    if (!docs.has(hash)) build.documents.push({ body, hash });
    docs.add(hash);
    return hash;
  }
  function numbering(code: string) {
    const item = available.items.find(i => i.itemId === 'langquest.versification.' + code)!;
    const doc = available.documents.find(d => d.hash === item.docHash)!;
    build.documents.push(doc);
    docs.add(doc.hash);
    return { hash: doc.hash, body: doc.body as VersificationDoc };
  }
  const eng = numbering('eng'), org = numbering('org');
  const common = { language, ...(languoid ? { languoid } : {}), deps: [] };
  function publish(id: string, name: string, description: string, doc: LibraryDoc) {
    build.items.push({ itemId: 'open-media.' + id + '.' + language, name: titleOf(name), description, kind: kindOfDoc(doc), docHash: put(doc) });
  }
  // Keep book reads bounded. A span crossing a part boundary is listed
  // once, and its document names every chapter the span touches.
  function helps(id: string, title: string, description: string, rows: Map<string, HelpRow[]>, pictures?: number) {
    if (!rows.size) return;
    const books = [];
    for (const { code: book } of root.books) {
      const all = rows.get(book) ?? [];
      const start = (r: HelpRow) => {
        const p = helpPlace(r.ref)!;
        return p.chapter === 'front' ? 0 : p.chapter * 1000 + (p.kind === 'verses' ? p.verse : 0);
      };
      all.sort((a, b) => start(a) - start(b));
      const parts = new Map<number, HelpRow[]>();
      for (const r of all) {
        const part = Math.floor(Math.max(0, Math.floor(start(r) / 1000) - 1) / 4);
        const here = parts.get(part) ?? [];
        here.push(r);
        parts.set(part, here);
      }
      for (const [part, entries] of parts) {
        const end = Math.max(...entries.map(r => {
          const p = helpPlace(r.ref)!;
          return p.kind === 'verses' ? p.endChapter : p.chapter === 'front' ? 1 : p.chapter;
        }));
        const chapters: [number, number] = [part * 4 + 1, end];
        const doc = put({ format: 'helpBook@1', book, rows: entries, deps: [] });
        books.push({ book, doc, rows: entries.length, chapters });
      }
    }
    const source = pictures ? credits + ' · CC0 pictures · ' + entityCredit : credits + ' · CC0 audio';
    publish(id, title, description, {
      ...common, format: 'helps@1', kind: pictures ? 'pictures' : 'notes', title: titleOf(title), description,
      pattern: patternOf(title), source: source + attribution, versification: pictures ? org.hash : eng.hash, books, ...(pictures ? { pictures } : {})
    });
  }
  const pictures = new Map<string, HelpRow[]>();
  const refs = new Map<string, string[]>();
  const terms: KeyWordDoc[] = [];
  let matched = 0;
  for (const s of subjects) {
    const exact = links.get(s.subject);
    if (exact) matched++;
    const places = [...new Set([...s.examples, ...(exact?.refs ?? [])])].filter(v => {
      const r = parseRef(v);
      return !!r && r.start.verse > 0 && orgVerses(org.body, r).size > 0;
    }).sort();
    refs.set(s.subject, places);
    const label = labels.get(s.subject);
    if (!original && !neutral && !label) continue;
    const title = label?.title ?? s.title;
    const media = [...s.views].sort((a, b) => Number(b.number === s.cover) - Number(a.number === s.cover))
      .map(v => ({
        kind: 'picture' as const, title: label ? label.captions?.[v.number] ?? title : v.caption || title, url: origin + v.preview.path,
        format: 'webp', hash: v.preview.sha256, bytes: v.preview.bytes, credit: imageCredit
      }));
    const cover = media[0]!;
    if (!neutral) terms.push({ id: exact?.id ?? s.subject, term: title, gloss: label?.description ?? cover.title, links: places.map(ref => ({ ref })), media });
    for (const place of places) {
      const book = place.slice(0, 3), ref = place.slice(4);
      const rows = pictures.get(book) ?? [];
      rows.push({ id: s.id + '@' + ref, ref, text: neutral ? place : title, picture: cover.url, pictureCredit: imageCredit,
        pictureFile: { hash: cover.hash, format: cover.format, bytes: cover.bytes } });
      pictures.set(book, rows);
    }
  }
  if (matched !== 302 || terms.length !== meta.labels || new Set(terms.map(t => t.id)).size !== terms.length) throw Error('Check the word mapping');
  const wordTitle = 'Open Bible Media illustrated words';
  if (terms.length) publish('words', wordTitle, 'Pictures of Bible subjects with ' + meta.name + ' captions. AI-assisted drafts.', {
    ...common, format: 'material@1', kind: 'key_terms', title: titleOf(wordTitle), pattern: patternOf(wordTitle),
    versification: org.hash, source: credits + ' · CC0 pictures · ' + entityCredit + attribution, terms
  });
  helps('pictures', 'Open Bible Media pictures', 'Small illustrations for passages. AI-assisted drafts.', pictures, neutral ? subjects.length : terms.length);

  const recordings: { id: string }[] = [];
  function recording(e: Episode): DiscussionAudio {
    if (!speech || !e.seconds || !/^[a-zA-Z0-9_-]+$/.test(e.id)) throw Error('Missing speech input');
    const x = read(join(speech, e.id + '.json'));
    if (x.duration !== e.seconds || x.id !== e.id || !/^[0-9a-f]{64}$/.test(x.hash)) throw Error('Check recording ' + e.id);
    recordings.push(x);
    return { hash: x.hash, bytes: x.bytes, format: 'm4a', seconds: e.seconds };
  }
  const reading = new Map<string, HelpRow[]>(), listening = new Map<string, HelpRow[]>();
  const topics: DictionaryEntry[] = [];
  for (const e of episodes) {
    const text = e.transcript ? json(e.transcript).lines.map(([who, line]: string[]) => '**' + who + '**  ' + line).join('\n\n') : '';
    const audio = speech && e.variants?.some(v => v.role === 'original' && v.type === 'audio/mp4') ? recording(e) : null;
    if (!text && !audio) continue;
    if (e.subject) {
      if (!original || speech) topics.push({ id: e.id, headword: e.title, body: text || e.title, refs: refs.get(e.subject) ?? [], ...(audio ? { audio } : {}) });
      continue;
    }
    if (!e.book || !e.ref || !helpPlace(e.ref)) throw Error('Unplaced discussion ' + e.id);
    const title = e.ref === 'front:intro' ? e.title : e.ref + ' · ' + e.title;
    const row = { id: e.id, ref: e.ref, title, text };
    if (text) {
      const book = reading.get(e.book) ?? [];
      book.push(row);
      reading.set(e.book, book);
    }
    if (audio) {
      const spoke = listening.get(e.book) ?? [];
      spoke.push({ ...row, text: meta.name + ' discussion · AI-assisted draft', audio });
      listening.set(e.book, spoke);
    }
  }
  helps('read', 'Open Bible Media transcripts', 'Read book overviews and passage discussions in ' + meta.name + '. AI-assisted drafts.', reading);
  if (recordings.length) {
    const digest = sha(encode(recordings.sort((a, b) => a.id < b.id ? -1 : 1)));
    if (digest !== (original ? approved.speech : approved.audio?.[language])) throw Error('Unapproved recording index ' + digest);
    helps('speech', 'Open Bible Media recordings', 'Listen to ' + meta.name + ' book overviews and passage discussions. Optional audio downloads.', listening);
  }
  if (topics.length) {
    const words: DictionaryWord[] = [];
    const byBook = new Map<string, Map<string, string[]>>();
    const parts = topics.sort((a, b) => a.headword.localeCompare(b.headword, 'en')).map((entry, p) => {
      words.push({ id: entry.id, w: entry.headword, p });
      for (const place of entry.refs ?? []) {
        const book = place.slice(0, 3), ref = place.slice(4);
        const index = byBook.get(book) ?? new Map<string, string[]>();
        index.set(ref, [...(index.get(ref) ?? []), entry.id]);
        byBook.set(book, index);
      }
      return { doc: put({ format: 'dictionaryPart@1', entries: [entry], deps: [] }), entries: 1 };
    });
    const books = [...byBook].map(([book, index]) => {
      const rows = [...index].map(([ref, ids]) => ({ ref, ids }));
      return { book, entries: new Set(rows.flatMap(r => r.ids)).size, doc: put({ format: 'dictionaryBook@1', book, rows, deps: [] }) };
    });
    const title = 'Open Bible Media topics';
    publish('topics', title, 'Search ' + meta.name + ' discussions with their transcripts and audio. AI-assisted drafts.', {
      ...common, format: 'dictionary@1', kind: 'articles', pattern: patternOf(title), title: titleOf(title), source: credits + ' · CC0 audio · ' + entityCredit + attribution,
      versification: org.hash, words, parts, books
    });
  }
  const files = new Map<string, { sha256: string; bytes: number; format: string }>();
  for (const { body } of build.documents) for (const f of libraryFilesOf(body)) {
    if (files.has(f.hash)) continue;
    const dir = f.format === 'webp' ? join(directory, 'objects') : speech!;
    const path = join(dir, f.hash + '.' + f.format);
    if (sha(readFileSync(path)) !== f.hash) throw Error('File verification failed ' + f.hash);
    files.set(f.hash, { sha256: f.hash, bytes: statSync(path).size, format: f.format });
  }
  return { build, files: [...files.values()] };
}
