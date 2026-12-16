import { describe, expect, it } from 'vitest';
import type { AnyEvent, EventPayloads, EventType, LanguageState } from '@langquest-next/core';
import { commands, HlcClock, kindOf } from '@langquest-next/core';
import { foldLanguage } from '@langquest-next/core';
import { emptyLanguageState } from '@langquest-next/core';
import { foldOrg } from '@langquest-next/core';
import { voiceNoteOf } from '@langquest-next/core';
import { planOrgExport, safeName } from '../src/orgExport';
import { fixture, NAMES, NOW } from './orgExportFixture';

/**
 * The export's promise (decisions.md 206): the manifest says what the log
 * says. A fixture organization with one language is exported and every row,
 * every audio file and every count is checked against its events.
 */

function plan() {
  const f = fixture();
  const org = foldOrg(f.events.filter((e) => e.streamId === '_org'));
  const p = planOrgExport({ orgId: 'o', org, languages: [{ languageId: 'din', state: f.state }], nameOf: (id) => NAMES[id] ?? id, now: NOW });
  return { ...f, p };
}

describe('organization export', () => {
  it('lists one manifest row for each recorded part of each version, in order', () => {
    const { p } = plan();
    const recs = p.manifest.filter((r) => r.kind === 'recording');
    expect(recs.map((r) => [r.version, r.part, r.hash[0]])).toEqual([[1, 1, 'a'], [1, 2, 'b'], [2, 1, 'a'], [2, 2, 'c']]);
    expect(recs.every((r) => r.language === 'Dinka' && r.passage === 'John 3:1-21' && r.by === 'Akol Deng')).toBe(true);
    expect(recs[1]!.durationMs).toBe(2500);
  });

  it('marks the current version and puts every file in language, book, chapter, passage folders', () => {
    const { p } = plan();
    const recs = p.manifest.filter((r) => r.kind === 'recording');
    expect(recs.filter((r) => r.current).map((r) => r.version)).toEqual([2, 2]);
    expect(recs.filter((r) => r.approved)).toEqual([]);
    for (const r of recs) expect(r.file.startsWith('Dinka (din)/43 John/Chapter 03/John 3 1-21/')).toBe(true);
  });

  it('writes a part shared by two versions once, and both rows point at it', () => {
    const { p, hashes } = plan();
    const shared = p.manifest.filter((r) => r.hash === hashes.a);
    expect(shared).toHaveLength(2);
    expect(new Set(shared.map((r) => r.file)).size).toBe(1);
    expect(p.audio.filter((x) => x.hash === hashes.a)).toHaveLength(1);
  });

  it('puts a review comment recorded as audio beside the version it is about', () => {
    const { p, hashes, take } = plan();
    const row = p.manifest.find((r) => r.kind === 'review_comment')!;
    expect(row).toMatchObject({ hash: hashes.note, version: 2, takeId: take, outcome: 'needs_changes', by: 'Ayen Mabior', text: 'Verse 3 is unclear.' });
    expect(row.file.startsWith('Dinka (din)/43 John/Chapter 03/John 3 1-21/')).toBe(true);
  });

  it('matches the event log: every audio hash the log names is in the manifest, and nothing else is', () => {
    const { p, events } = plan();
    const fromLog = new Set<string>();
    for (const e of events) {
      const pl = e.payload as Record<string, unknown>;
      if (e.type === 'v1.TakeComposed') for (const h of pl['cardHashes'] as string[]) fromLog.add(h);
      const note = voiceNoteOf(e);
      if (note) fromLog.add(note);
    }
    expect(new Set(p.manifest.map((r) => r.hash))).toEqual(fromLog);
    expect(new Set(p.audio.map((x) => x.hash))).toEqual(fromLog);
    expect(p.manifest.every((r) => r.file === '' || p.audio.some((x) => x.path === r.file))).toBe(true);
  });

  it('is the same every time, whatever order the streams arrive in', () => {
    const f = fixture();
    const org = foldOrg(f.events.filter((e) => e.streamId === '_org'));
    const make = (events: AnyEvent[]) => planOrgExport({
      orgId: 'o', org, languages: [{ languageId: 'din', state: foldLanguage(events.filter((e) => e.streamId === 'din'), emptyLanguageState()) }],
      nameOf: (id) => id, now: NOW
    });
    expect(make([...f.events].reverse())).toEqual(make(f.events));
  });

  it('writes spreadsheets that open in Excel: a byte-order mark, CRLF rows, and no formula from a typed name', () => {
    const { p } = plan();
    const sheets = p.texts.filter((t) => t.path.endsWith('.csv'));
    expect(sheets.map((t) => t.path)).toContain('spreadsheets/people.csv');
    for (const s of sheets) { expect(s.content.startsWith('﻿')).toBe(true); expect(s.content.endsWith('\r\n')).toBe(true); }
    const people = p.texts.find((t) => t.path === 'spreadsheets/people.csv')!.content;
    expect(people).toContain('Akol Deng');
    expect(people).toMatch(/Ayen Mabior,ayen,.*,1,/);
    // Three parts recorded, 9.5 s: version 2 reuses the first, which counts once.
    expect(people).toMatch(/\r\nAkol Deng,akol,,,2,3,9500,0,/);
  });

  it('counts per language, the way the dashboard does', () => {
    const { p } = plan();
    const sheet = p.texts.find((t) => t.path === 'spreadsheets/languages.csv')!.content.split('\r\n');
    expect(sheet[1]).toMatch(/^Dinka,din,,2,1,0,1,0,/);
  });

  it('cleans names for any zip tool', () => {
    expect(safeName('John 3:1-21')).toBe('John 3 1-21');
    expect(safeName('../../etc/passwd')).toBe('etc passwd');
    expect(safeName('   ')).toBe('unnamed');
    expect(safeName('a'.repeat(200))).toHaveLength(60);
    expect(safeName('a \t\n  b')).toBe('a b');
    expect(safeName('. .hidden v1.2. .')).toBe('hidden v1.2');
    expect(safeName('a'.repeat(59) + ' b')).toBe('a'.repeat(59));
    expect(safeName('', 'Other')).toBe('Other');
  });
});

/** The fixture with more events after it, each at the wall time it names. */
function plus(add: (emit: <T extends EventType>(actorId: string, type: T, payload: EventPayloads[T], wall: number) => void, now: () => LanguageState) => void) {
  const f = fixture();
  const events = [...f.events];
  const clocks = new Map<string, HlcClock>();
  let wall = 0;
  const now = () => foldLanguage(events.filter((e) => e.streamId === 'din'), emptyLanguageState());
  add((actorId, type, payload, at) => {
    wall = at;
    const clock = clocks.get(actorId) ?? new HlcClock(actorId, () => wall);
    clocks.set(actorId, clock);
    events.push({ id: `z${events.length}`, type, orgId: 'o', streamId: 'din', actorId, deviceId: actorId, hlc: clock.next(), payload } as AnyEvent);
  }, now);
  const state = now();
  const names: Record<string, string> = { ...NAMES, ayen2: 'AYEN MABIOR' };
  const org = foldOrg(events.filter((e) => e.streamId === '_org'));
  expect(f.take).toBe('take:v2');
  return { state, p: planOrgExport({ orgId: 'o', org, languages: [{ languageId: 'din', state }], nameOf: (id) => names[id] ?? id, now: NOW }) };
}

const oct = (day: number) => Date.UTC(2026, 9, day);

describe('organization export, read closely', () => {
  it('passes a kind of review only when its latest check of that version looks good', () => {
    const { p, state } = plus((emit) => {
      emit('ayen', 'v1.ReviewRecorded', { reviewId: 'ra', takeId: 'take:v1', kindId: 'peer', outcome: 'looks_good', via: 'app' }, oct(2));
      emit('ayen', 'v1.ReviewRecorded', { reviewId: 'rb', takeId: 'take:v2', kindId: 'peer', outcome: 'looks_good', via: 'app' }, oct(3));
      emit('ayen', 'v1.ReviewRecorded', { reviewId: 'rc', takeId: 'take:v2', kindId: 'peer', outcome: 'needs_changes', via: 'app' }, oct(4));
      emit('ayen', 'v1.ReviewRecorded', { reviewId: 'rd', takeId: 'take:v2', kindId: 'consultant', outcome: 'looks_good', via: 'app' }, oct(5));
    });
    const passed = (v: number) => [...new Set(p.manifest.filter((r) => r.kind === 'recording' && r.version === v).map((r) => r.reviewsPassed))];
    expect(passed(1)).toEqual([kindOf(state, 'peer').name]);
    expect(passed(2)).toEqual([kindOf(state, 'consultant').name]);
  });

  it('gives two files that would share a name, even by case alone, names of their own', () => {
    const tail = (c: string) => 'deadbeef' + c.repeat(56);
    const { p } = plus((emit) => {
      // The same day, one after another.
      for (const [id, by, c, ms] of [['ra', 'ayen', 'a', 0], ['rb', 'ayen', 'b', 1000], ['rc', 'ayen2', 'c', 2000]] as const) {
        emit(by, 'v1.ReviewRecorded', { reviewId: id, takeId: 'take:v2', kindId: 'peer', outcome: 'needs_changes', via: 'app', commentBlobHash: tail(c) }, oct(9) + ms);
      }
    });
    const files = ['a', 'b', 'c'].map((c) => p.manifest.find((r) => r.hash === tail(c))!.file);
    expect(files[1]).toBe(files[0]!.replace(/\.m4a$/, ' (2).m4a'));
    expect(files[2]!.toLowerCase()).toBe(files[0]!.toLowerCase().replace(/\.m4a$/, ' (3).m4a'));
    expect(files[2]).toContain('AYEN MABIOR');
    expect(new Set(p.audio.map((x) => x.path.toLowerCase())).size).toBe(p.audio.length);
  });

  it('says a part was recorded by the first recording of the passage that holds it, and only a target one', () => {
    const e = 'e'.repeat(64);
    const { p } = plus((emit, now) => {
      emit('ayen', 'v1.RecordingAdded', { recordingId: 'r3', unitId: 'john3', kind: 'target', cards: [{ hash: 'a'.repeat(64), durationMs: 4000, format: 'm4a' }] }, oct(5));
      emit('lead', 'v1.RecordingAdded', { recordingId: 'rs', unitId: 'john3', kind: 'source', cards: [{ hash: e, durationMs: 900, format: 'm4a' }] }, oct(6));
      for (const spec of commands(now()).publishVersion({ commandId: 'v3', unitId: 'john3', cardHashes: ['a'.repeat(64), e], note: 'Added a line.' })) {
        emit('akol', spec.type, spec.payload as never, oct(7));
      }
    });
    const rows = p.manifest.filter((r) => r.kind === 'recording' && r.version === 3);
    expect(rows.map((r) => [r.byId, r.at.slice(0, 10)])).toEqual([['akol', '2026-09-11'], ['akol', '2026-10-07']]);
  });

  it('puts a passage outside the Bible in a folder that sorts after the books', () => {
    const { p } = plus((emit, now) => {
      emit('lead', 'v1.UnitAdded', { unitId: 'intro', parentUnitId: null, kind: 'passage', label: 'Welcome', order: 'z' }, oct(1));
      emit('akol', 'v1.RecordingAdded', { recordingId: 'ri', unitId: 'intro', kind: 'target', cards: [{ hash: 'f'.repeat(64), durationMs: 900, format: 'wav' }] }, oct(2));
      for (const spec of commands(now()).publishVersion({ commandId: 'vi', unitId: 'intro', cardHashes: ['f'.repeat(64)] })) emit('akol', spec.type, spec.payload as never, oct(3));
    });
    expect(p.manifest.find((r) => r.unitId === 'intro')!.file).toBe('Dinka (din)/99 Other/Other/Welcome/Welcome - v1 part 01 - Akol Deng - 2026-10-02 - ffffffff.wav');
  });
});
