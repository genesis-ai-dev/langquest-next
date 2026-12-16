import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildIndexes, commands, decodeHlc, derivePassage, emptyLanguageState, flowTemplate, foldLanguage, foldOrg, HlcClock, instantiateFlow, languageInfo,
  languageReport, SEED_ROLES, type AnyEvent, type EventPayloads, type EventType
} from '@langquest-next/core';
import { EXPORT_FORMAT_VERSION, planOrgExport, type OrgExportPlan } from '../src/orgExport';

/**
 * A fuller organization for the export (decisions.md 206): every kind of voice
 * note, verse labels, a WAV part, a cleaned part, a key term, roles at two
 * scopes, a passage across two chapters and one outside the Bible. Each lands
 * in the manifest with its file beside the passage it belongs to.
 */

const h = (c: string) => c.repeat(64);
const [a, b, wav, cleaned, note, reason, ask, , change, art, term, cmt] = ['a', 'b', 'c', 'd', 'e', 'f', '1', '2', '3', '4', '5', '6'].map(h) as [string, string, string, string, string, string, string, string, string, string, string, string];

/** The fuller organization; `more` adds events after it, as `emit` and `run` would. */
function build(more: (emit: <T extends EventType>(actorId: string, type: T, payload: EventPayloads[T], stream?: string) => void) => void = () => {}) {
  const events: AnyEvent[] = [];
  let wall = Date.UTC(2026, 8, 1);
  let seq = 0;
  const clocks = new Map<string, HlcClock>();
  const emit = <T extends EventType>(actorId: string, type: T, payload: EventPayloads[T], stream = 'din') => {
    const clock = clocks.get(actorId) ?? new HlcClock(actorId, () => wall);
    clocks.set(actorId, clock);
    wall += 86_400_000;
    seq += 1;
    events.push({ id: `y${seq}`, type, orgId: 'o', streamId: stream, actorId, deviceId: actorId, hlc: clock.next(), payload } as AnyEvent);
  };
  const state = () => foldLanguage(events.filter((e) => e.streamId === 'din'), emptyLanguageState());
  const run = (actorId: string, build: (c: ReturnType<typeof commands>) => { type: EventType; payload: unknown }[]) => {
    for (const spec of build(commands(state()))) emit(actorId, spec.type, spec.payload as never);
  };
  emit('lead', 'v1.OrgCreated', { name: 'Dinka Team' }, '_org');
  for (const r of SEED_ROLES) emit('lead', 'v1.RoleDefined', { roleId: r.roleId, name: r.name, privileges: r.privileges }, '_org');
  emit('lead', 'v1.MemberAdded', { profileId: 'lead', roleId: 'org_admin', scope: { level: 'org' } }, '_org');
  emit('lead', 'v1.MemberAdded', { profileId: 'akol', roleId: 'translator', scope: { level: 'language', languageId: 'din' } }, '_org');
  emit('lead', 'v1.LanguageAdded', { languageId: 'din', name: 'Dinka', code: 'din', sourceCode: 'eng' }, '_org');
  emit('lead', 'v1.UnitAdded', { unitId: 'john', parentUnitId: null, kind: 'book', label: 'John', order: 'b' });
  emit('lead', 'v1.UnitAdded', { unitId: 'span', parentUnitId: 'john', kind: 'passage', label: 'John 3:1-4:5', order: 'b1' });
  emit('lead', 'v1.UnitAdded', { unitId: 'intro', parentUnitId: null, kind: 'passage', label: 'Welcome', order: 'c' });
  for (const step of instantiateFlow('standard_bible')) emit('lead', 'v1.FlowStepSet', step);
  emit('lead', 'v1.FlowSelected', { flowId: 'standard_bible', name: flowTemplate('standard_bible')!.name });

  emit('akol', 'v1.RecordingAdded', { recordingId: 'r1', unitId: 'span', kind: 'target', cards: [{ hash: a, durationMs: 1000, format: 'm4a' }, { hash: b, durationMs: 2000, format: 'm4a' }, { hash: wav, durationMs: 500, format: 'wav' }] });
  emit('akol', 'v1.CardVerseSet', { unitId: 'span', hash: a, mark: 'set', from: '3:1', to: '3:5' });
  emit('akol', 'v1.CardVerseSet', { unitId: 'span', hash: b, mark: 'next' });
  emit('akol', 'v1.CardCleanUpSet', { unitId: 'span', hash: wav, use: 'cleaned', cleanedHash: cleaned, cleanedFormat: 'm4a', tool: 'dfn3' });
  run('akol', (c) => c.publishVersion({ commandId: 'p1', unitId: 'span', cardHashes: [a, b, wav] }));
  run('akol', (c) => c.publishVersion({ commandId: 'p2', unitId: 'span', cardHashes: [a, b, cleaned], note: 'Cleaned the last part.', noteBlobHash: change }));
  const take = derivePassage(state(), 'span').latest!.takeId;
  emit('ayen', 'v1.ReviewRecorded', { reviewId: 'rv1', takeId: take, kindId: 'peer', outcome: 'looks_good', via: 'app', commentBlobHash: cmt, artifacts: [{ hash: art, durationMs: 400, atMs: 1200 }] });
  run('lead', (c) => c.depart({ commandId: 'd1', unitId: 'span', type: 'skip', kindId: 'peer', reason: 'No reviewer here.', reasonBlobHash: reason }));
  run('lead', (c) => c.ask({ commandId: 'q1', unitId: 'span', what: 'record', profileId: 'akol', noteBlobHash: ask }));
  run('akol', (c) => c.addNote({ commandId: 'n1', unitId: 'span', anchor: { kind: 'version', takeId: take }, blobHash: note, text: 'Listen here.' }));
  run('akol', (c) => c.addNote({ commandId: 'n2', unitId: 'span', anchor: { kind: 'passage' }, text: 'A plain note.' }));
  run('akol', (c) => c.defineKeyTerm({ commandId: 'k1', termId: 'light', term: 'light', gloss: 'not dark', unitScope: ['span'], rendering: 'nyin', note: 'Heard it said so.', blobHash: term }));
  run('akol', (c) => c.linkKeyTerms({ commandId: 'k2', takeId: take, termIds: ['light'] }));
  more(emit);
  return { events, take, lang: state(), org: foldOrg(events.filter((e) => e.streamId === '_org')) };
}

const input = () => { const f = build(); return { orgId: 'o', org: f.org, languages: [{ languageId: 'din', state: f.lang }], nameOf: (id: string) => id.toUpperCase(), now: Date.UTC(2026, 10, 1) }; };
const plan = () => planOrgExport(input());

describe('organization export, a fuller organization', () => {
  it('lists every kind of voice note beside its passage, with who and what', () => {
    const p = plan();
    const kinds = new Map(p.manifest.map((r) => [r.hash, r]));
    expect(kinds.get(cmt)).toMatchObject({ kind: 'review_comment', outcome: 'looks_good', by: 'AYEN', version: 2 });
    expect(kinds.get(art)).toMatchObject({ kind: 'review_artifact', version: 2 });
    expect(kinds.get(reason)).toMatchObject({ kind: 'departure_reason', text: 'No reviewer here.' });
    expect(kinds.get(ask)).toMatchObject({ kind: 'request_note' });
    expect(kinds.get(note)).toMatchObject({ kind: 'note', version: 2, text: 'Listen here.' });
    expect(kinds.get(change)).toMatchObject({ kind: 'response', version: 2, text: 'Cleaned the last part.' });
    expect(kinds.get(term)).toMatchObject({ kind: 'term_note', passage: 'light', text: 'Heard it said so.' });
    expect(kinds.get(term)!.file).toMatch(/^Dinka \(din\)\/Key terms\//);
    for (const r of p.manifest) expect(r.file).not.toBe('');
  });

  it('keeps verse labels, formats, and the cleaned part with the original recorder', () => {
    const p = plan();
    const rec = (hash: string, v: number) => p.manifest.find((r) => r.kind === 'recording' && r.hash === hash && r.version === v)!;
    expect(rec(a, 1)).toMatchObject({ verseMark: 'set', verseFrom: '3:1', verseTo: '3:5', durationMs: 1000 });
    expect(rec(b, 1)).toMatchObject({ verseMark: 'next', verseFrom: '' });
    expect(rec(wav, 1)).toMatchObject({ format: 'wav', verseMark: 'none' });
    expect(rec(cleaned, 2)).toMatchObject({ format: 'm4a', by: 'AKOL', durationMs: 500 });
    expect(p.audio.find((x) => x.hash === wav)!.ext).toBe('wav');
  });

  it('puts a passage across two chapters, and one outside the Bible, where a person looks for them', () => {
    const p = plan();
    expect(p.manifest.find((r) => r.hash === a)!.file).toMatch(/^Dinka \(din\)\/43 John\/Chapters 03-04\//);
    const sheet = p.texts.find((t) => t.path === 'metadata/passages.csv')!.content;
    expect(sheet).toContain('Welcome');
    expect(sheet).toContain('Other');
  });

  it('says who works where: roles by scope, languages, and what each person did', () => {
    const p = plan();
    const people = p.texts.find((t) => t.path === 'spreadsheets/people.csv')!.content;
    expect(people).toContain('Organization Admin (organization)');
    expect(people).toMatch(/AKOL,akol,Translator \(Dinka\),Dinka,2,/);
    const months = p.texts.find((t) => t.path === 'spreadsheets/activity-by-month.csv')!.content;
    expect(months).toContain('2026-09');
    const terms = p.texts.find((t) => t.path === 'metadata/key-terms.csv')!.content;
    expect(terms).toContain('light,not dark,nyin');
    expect(p.texts.find((t) => t.path === 'metadata/notes.csv')!.content).toContain('A plain note.');
  });

  it('marks the approved version when the review cleared its step, and writes each file once', () => {
    const p = plan();
    expect(new Set(p.audio.map((x) => x.path)).size).toBe(p.audio.length);
    expect(p.manifest.some((r) => r.current)).toBe(true);
  });

  it('exports an organization with no languages as sheets with headers only', () => {
    const f = build();
    const p = planOrgExport({ orgId: 'o', org: f.org, languages: [], nameOf: (id) => id, now: 0 });
    expect(p.manifest).toEqual([]);
    expect(p.texts.find((t) => t.path === 'manifest.csv')!.content).toContain('kind,language');
  });
});

/** A CSV the export wrote, as rows of cells: its byte-order mark gone, quoted cells read back. */
function sheet(p: OrgExportPlan, path: string): string[][] {
  const text = p.texts.find((t) => t.path === path)!.content.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += ch;
  }
  return rows;
}

const at = (hlc: string) => new Date(decodeHlc(hlc).wallMs).toISOString();

/** The manifest's columns as docs/org-export.md lists them, in its order. */
function documentedColumns(): string[] {
  const doc = readFileSync(new URL('../../../docs/org-export.md', import.meta.url), 'utf8');
  const table = doc.slice(doc.indexOf('### manifest.csv'), doc.indexOf('### Spreadsheets'));
  return table.split('\n').filter((l) => l.startsWith('| `')).flatMap((l) => [...l.split('|')[1]!.matchAll(/`([^`]+)`/g)].map((m) => m[1]!));
}

describe('organization export, each sheet row by row', () => {
  // A sheet's columns are the export's format (EXPORT_FORMAT_VERSION): a person's spreadsheet or tool reads
  // them. A column may be added; renaming or removing one is a new format version (decisions.md 206).
  it('names the manifest’s columns as docs/org-export.md does, in its order, with rows or without', () => {
    const f = build();
    const empty = planOrgExport({ orgId: 'o', org: f.org, languages: [], nameOf: (id) => id, now: 0 });
    expect(sheet(empty, 'manifest.csv')).toEqual([documentedColumns()]);
    const p = plan();
    expect(sheet(p, 'manifest.csv')[0]).toEqual(documentedColumns());
    const json = JSON.parse(p.texts.find((t) => t.path === 'manifest.json')!.content) as { rows: object[] };
    for (const r of json.rows) expect(Object.keys(r)).toEqual(documentedColumns());
  });

  it('names every other sheet’s columns as format 1 did', () => {
    const p = plan();
    const heads = Object.fromEntries(p.texts.filter((t) => t.path.endsWith('.csv') && t.path !== 'manifest.csv').map((t) => [t.path, sheet(p, t.path)[0]]));
    expect(EXPORT_FORMAT_VERSION).toBe(1);
    expect(heads).toEqual({
      'spreadsheets/languages.csv': ['language', 'code', 'country', 'passages', 'recorded', 'in_review', 'feedback', 'done', 'recorded_share_pct', 'done_share_pct',
        'bible_verses_recorded_pct', 'bible_verses_done_pct', 'recordings_on_server', 'last_activity', 'review_flow'],
      'spreadsheets/books.csv': ['language', 'book', 'passages', 'recorded', 'done', 'recorded_share_pct', 'done_share_pct'],
      'spreadsheets/people.csv': ['person', 'person_id', 'roles', 'languages', 'versions_published', 'parts_recorded', 'recorded_ms', 'reviews_given', 'first_activity', 'last_activity'],
      'spreadsheets/activity-by-month.csv': ['month', 'language', 'person', 'person_id', 'versions_published', 'parts_recorded', 'recorded_ms', 'reviews_given'],
      'spreadsheets/ledger-by-passage.csv': ['language', 'book', 'chapter', 'passage', 'state', 'versions', 'parts_in_current', 'duration_ms_current', 'reviews',
        'first_published', 'last_published', 'approved_version'],
      'metadata/passages.csv': ['language', 'book', 'chapter', 'passage', 'unit_id', 'state', 'current_version', 'approved_version', 'current_take', 'current_parts_in_order'],
      'metadata/reviews.csv': ['language', 'passage', 'version', 'kind', 'outcome', 'via', 'by', 'at', 'comment', 'comment_audio'],
      'metadata/notes.csv': ['language', 'passage', 'anchor', 'version', 'text', 'by', 'at', 'audio'],
      'metadata/key-terms.csv': ['language', 'term', 'gloss', 'renderings', 'passages', 'linked_versions', 'adjustments']
    });
  });

  it('writes every file the zip promises, and a README that says what each is and how many', () => {
    const p = plan();
    expect(p.texts.map((t) => t.path)).toEqual([
      'README.txt', 'manifest.csv', 'manifest.json', 'spreadsheets/languages.csv', 'spreadsheets/books.csv', 'spreadsheets/people.csv',
      'spreadsheets/activity-by-month.csv', 'spreadsheets/ledger-by-passage.csv', 'metadata/passages.csv', 'metadata/reviews.csv', 'metadata/notes.csv', 'metadata/key-terms.csv'
    ]);
    const readme = p.texts[0]!.content.split('\n');
    expect(readme.slice(0, 3)).toEqual(['LangQuest export of Dinka Team', 'Made 2026-11-01T00:00:00.000Z. Format version 1. 1 language(s), 13 manifest rows, 11 audio files.', '']);
    for (const part of ['audio folders: ', 'manifest.csv, manifest.json: ', 'spreadsheets/: ', 'metadata/: ', 'events/: ']) expect(readme.filter((l) => l.startsWith(part)), part).toHaveLength(1);
    expect(readme.slice(-3)).toEqual(['', 'The format is documented in docs/org-export.md of the LangQuest repository.', '']);
    expect(p.counts).toEqual({ languages: 1, passages: 2, rows: 13, files: 11 });
    const json = JSON.parse(p.texts[2]!.content) as Record<string, unknown>;
    expect(json).toEqual({ format: 1, orgId: 'o', exportedAt: '2026-11-01T00:00:00.000Z', rows: p.manifest });
  });

  it('orders the manifest by language, passage, version, part, kind and hash, and writes yes and no', () => {
    const p = plan();
    expect(p.manifest.map((r) => `${r.unitId}/${r.version}/${r.part ?? '-'}/${r.kind}/${r.hash[0]}`)).toEqual([
      '/0/-/term_note/5',
      'span/0/-/departure_reason/f', 'span/0/-/request_note/1',
      'span/1/1/recording/a', 'span/1/2/recording/b', 'span/1/3/recording/c',
      'span/2/-/note/e', 'span/2/-/response/3', 'span/2/-/review_artifact/4', 'span/2/-/review_comment/6',
      'span/2/1/recording/a', 'span/2/2/recording/b', 'span/2/3/recording/d'
    ]);
    const csv = sheet(p, 'manifest.csv');
    const col = (name: string) => csv.slice(1).map((r) => r[csv[0]!.indexOf(name)]);
    expect(col('current')).toEqual(['no', 'no', 'no', 'no', 'no', 'no', 'no', 'no', 'no', 'no', 'yes', 'yes', 'yes']);
    expect(col('stored')).toEqual(Array(13).fill('no'));
    expect(col('reviewsPassed')).toEqual([...Array(10).fill(''), 'Peer Review', 'Peer Review', 'Peer Review']);
    expect(col('hash')).toEqual(p.manifest.map((r) => r.hash));
  });

  it('gives each voice note’s row its version, its take where it has one, its text and its outcome', () => {
    const p = plan();
    const by = (kind: string) => p.manifest.find((r) => r.kind === kind)!;
    expect(by('review_comment')).toMatchObject({ takeId: 'take:p2', version: 2, outcome: 'looks_good', text: '', byId: 'ayen', at: '2026-09-28T00:00:00.000Z', format: 'm4a' });
    expect(by('review_artifact')).toMatchObject({ takeId: 'take:p2', version: 2, outcome: 'looks_good', byId: 'ayen' });
    expect(by('response')).toMatchObject({ takeId: 'take:p2', version: 2, byId: 'akol', at: '2026-09-26T00:00:00.000Z' });
    expect(by('departure_reason')).toMatchObject({ version: 0, part: null, takeId: '', byId: 'lead', book: 'John', chapter: 'Chapters 03-04', unitId: 'span' });
    expect(by('request_note')).toMatchObject({ version: 0, text: '', byId: 'lead' });
    expect(by('term_note')).toMatchObject({ language: 'Dinka', languageCode: 'din', languageId: 'din', book: '', chapter: '', unitId: '', version: 0, byId: 'akol', size: null, stored: false });
    expect(by('note')).toMatchObject({ takeId: 'take:p2', version: 2, text: 'Listen here.' });
    for (const r of p.manifest) expect(r.file, r.kind).toBe(p.audio.find((x) => x.hash === r.hash)!.path);
  });

  it('names each file with its date and the first 8 of its hash, whole however long the rest is', () => {
    const p = plan();
    for (const r of p.manifest) expect(r.file.split('/').pop(), r.kind).toMatch(new RegExp(` - ${r.at.slice(0, 10)} - ${r.hash.slice(0, 8)}\\.(m4a|wav)$`));
    expect(p.manifest.find((r) => r.kind === 'review_artifact')!.file.split('/').pop()).toBe('John 3 1-4 5 - v2 review Peer Review note - AYEN - 2026-09-28 - 44444444.m4a');
    const long = planOrgExport({ ...input(), nameOf: (id) => `${id} with a very long name that goes on for a good many more characters` });
    for (const r of long.manifest) expect(r.file.split('/').pop()).toMatch(new RegExp(` - ${r.hash.slice(0, 8)}\\.(m4a|wav)$`));
  });

  it('says what the log says of each language, as the dashboard does', () => {
    const f = build();
    const p = plan();
    const report = languageReport(f.lang, languageInfo(f.org, 'din')!, Date.UTC(2026, 10, 1), buildIndexes(f.lang));
    expect(sheet(p, 'spreadsheets/languages.csv').slice(1)).toEqual([[
      'Dinka', 'din', '', '2', '1', '1', '0', '0', '50', '0',
      String(report.coverage.recorded.bible), String(report.coverage.done.bible), String(report.uploads.cards), report.lastActivity ?? '', report.flowName
    ]]);
    expect(sheet(p, 'spreadsheets/books.csv').slice(1)).toEqual([['Dinka', 'John', '1', '1', '0', '100', '0'], ['Dinka', 'Other', '1', '0', '0', '0', '0']]);
  });

  it('keeps a ledger and a list of passages with their current and first versions', () => {
    const f = build();
    const versions = derivePassage(f.lang, 'span').versions;
    expect(sheet(plan(), 'spreadsheets/ledger-by-passage.csv').slice(1)).toEqual([
      ['Dinka', 'John', 'Chapters 03-04', 'John 3:1-4:5', 'in_review', '2', '3', '3500', '1', at(versions[0]!.hlc), at(versions[1]!.hlc), ''],
      ['Dinka', 'Other', 'Other', 'Welcome', 'not_started', '0', '0', '0', '0', '', '', '']
    ]);
    expect(sheet(plan(), 'metadata/passages.csv').slice(1)).toEqual([
      ['Dinka', 'John', 'Chapters 03-04', 'John 3:1-4:5', 'span', 'in_review', '2', '', 'take:p2', 'aaaaaaaa; bbbbbbbb; dddddddd'],
      ['Dinka', 'Other', 'Other', 'Welcome', 'intro', 'not_started', '', '', '', '']
    ]);
  });

  it('lists reviews, notes and key terms with who wrote them and when', () => {
    const p = plan();
    expect(sheet(p, 'metadata/reviews.csv').slice(1)).toEqual([['Dinka', 'John 3:1-4:5', '2', 'Peer Review', 'looks_good', 'app', 'AYEN', '2026-09-28T00:00:00.000Z', '', cmt]]);
    expect(sheet(p, 'metadata/notes.csv').slice(1)).toEqual([
      ['Dinka', 'John 3:1-4:5', 'version', '2', 'Listen here.', 'AKOL', '2026-10-01T00:00:00.000Z', note],
      ['Dinka', 'John 3:1-4:5', 'passage', '', 'A plain note.', 'AKOL', '2026-10-02T00:00:00.000Z', '']
    ]);
    expect(sheet(p, 'metadata/key-terms.csv').slice(1)).toEqual([['Dinka', 'light', 'not dark', 'nyin', 'John 3:1-4:5', '1', '1']]);
  });

  it('lists everyone with a role or work, by name, with their first and last work', () => {
    // Akol recorded three parts, 3.5 s: version 2 reuses two of them, and its third is the first one's
    // cleaned copy. Each counts once.
    expect(sheet(plan(), 'spreadsheets/people.csv').slice(1)).toEqual([
      ['AKOL', 'akol', 'Translator (Dinka)', 'Dinka', '2', '3', '3500', '0', '2026-09-19T00:00:00.000Z', '2026-09-26T00:00:00.000Z'],
      ['AYEN', 'ayen', '', '', '0', '0', '0', '1', '2026-09-28T00:00:00.000Z', '2026-09-28T00:00:00.000Z'],
      ['LEAD', 'lead', 'Organization Admin (organization)', 'Dinka', '0', '0', '0', '0', '', '']
    ]);
    expect(sheet(plan(), 'spreadsheets/activity-by-month.csv').slice(1)).toEqual([
      ['2026-09', 'Dinka', 'AKOL', 'akol', '2', '3', '3500', '0'], ['2026-09', 'Dinka', 'AYEN', 'ayen', '0', '0', '0', '1']
    ]);
  });

  it('gives a stored file its size, and counts each month apart', () => {
    const f = build((emit) => {
      emit('server', 'v1.BlobStored', { hash: a, size: 12_345 });
      emit('ayen', 'v1.ReviewRecorded', { reviewId: 'rv2', takeId: 'take:p2', kindId: 'peer', outcome: 'looks_good', via: 'app' });
      emit('aaron', 'v1.ReviewRecorded', { reviewId: 'rv3', takeId: 'take:p2', kindId: 'community', outcome: 'looks_good', via: 'app' });
    });
    const p = planOrgExport({ orgId: 'o', org: f.org, languages: [{ languageId: 'din', state: f.lang }], nameOf: (id) => id.toUpperCase(), now: Date.UTC(2026, 10, 1) });
    expect(p.manifest.filter((r) => r.hash === a).map((r) => [r.size, r.stored])).toEqual([[12_345, true], [12_345, true]]);
    expect(p.manifest.filter((r) => r.hash === b).map((r) => [r.size, r.stored])).toEqual([[null, false], [null, false]]);
    const months = sheet(p, 'spreadsheets/activity-by-month.csv').slice(1);
    expect(months.map((r) => [r[0], r[3], r[7]])).toEqual([['2026-09', 'akol', '0'], ['2026-09', 'ayen', '1'], ['2026-10', 'aaron', '1'], ['2026-10', 'ayen', '1']]);
    const ayen = sheet(p, 'spreadsheets/people.csv').find((r) => r[1] === 'ayen')!;
    expect(ayen.slice(-2).map((t) => t.slice(0, 7))).toEqual(['2026-09', '2026-10']);
  });

  it('names a language the organization does not list by its id, sorts languages by id, and gives an empty one no shares', () => {
    const f = build();
    const p = planOrgExport({
      orgId: 'o', org: f.org, nameOf: (id) => id, now: Date.UTC(2026, 10, 1),
      languages: [{ languageId: 'zz-none', state: emptyLanguageState() }, { languageId: 'din', state: f.lang }]
    });
    expect(sheet(p, 'spreadsheets/languages.csv').slice(1).map((r) => r.slice(0, 10))).toEqual([
      ['Dinka', 'din', '', '2', '1', '1', '0', '0', '50', '0'],
      ['zz-none', '', '', '0', '0', '0', '0', '0', '0', '0']
    ]);
    expect(p.counts.languages).toBe(2);
  });
});
