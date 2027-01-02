import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A back translation in progress, through the two hooks its screen uses
 * (recording/useBackTranslationDraft.ts, useBackTranslationDone.ts). Until Done,
 * only this phone lists the recorded parts, so a list that could not be read is
 * never written over, and a Done that failed leaves the parts, their Undo and the
 * notes where they were. The storage is faked and fails on demand; the drafts, the
 * commands and the passage are the app's own. A part whose save failed, on the
 * screen and after a restart, is REV-076 (e2e/ui/07-reviewing.spec.ts).
 */
const disk = vi.hoisted(() => ({
  kept: new Map<string, string>(),
  /** Every key written or removed, in order. */
  changed: [] as string[],
  unreadable: false,
  /** How many of the next writes find the phone full. */
  fullFor: 0
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => {
      if (disk.unreadable) throw new Error('no storage');
      return disk.kept.get(key) ?? null;
    },
    setItem: async (key: string, value: string) => {
      if (disk.fullFor > 0) { disk.fullFor--; throw new Error('database or disk is full'); }
      disk.changed.push(key);
      disk.kept.set(key, value);
    },
    removeItem: async (key: string) => { disk.changed.push(key); disk.kept.delete(key); }
  }
}));
vi.mock('react', async () => (await import('./fakeReact')).fakeReact);
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID }));
vi.mock('../src/diagnostics/report', () => ({ reportError: () => 'E-0', noteExpected: () => undefined, failureMessage: () => 'E-0' }));
vi.mock('../src/recording/recordingJournal', () => ({ forgetNotesOf: async () => undefined }));

import type { Card, EventSpec } from '@langquest-next/core';
import { derivePassage } from '@langquest-next/core';
import { draftKey, serializeDraft } from '../src/drafts/draftModel';
import { forgetUndoHistory } from '../src/drafts/undoHistory';
import type { PassageView } from '../src/passage/passageView';
import { useBackTranslationDone } from '../src/recording/useBackTranslationDone';
import { useBackTranslationDraft } from '../src/recording/useBackTranslationDraft';
import type { BackTranslating } from '../src/recording/useBackTranslation';
import { backParts, EMPTY_BACK_NOTES, sourceParts } from '../src/recording/backTranslationParts';
import { backTranslationDraftKey, cardDurations, parseBackTranslationDraft, piecesHistoryKey } from '../src/recording/workspaceModel';
import type { Ctx } from '../src/shell/ctx';
import { drawn } from './fakeReact';
import { ID, passageWorld, unitOf } from './passageWorld';

const card = (hash: string): Card => ({ hash, durationMs: 1000, format: 'wav' });
const settle = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };

/** What `run` left rejected with nobody listening: vitest fails a file for any, so a test that expects one names it. */
async function unheardIn(run: () => Promise<void>): Promise<unknown[]> {
  const unheard: unknown[] = [];
  const hear = (reason: unknown) => { unheard.push(reason); };
  const before = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', hear);
  try {
    await run();
    await new Promise((resolve) => { setImmediate(resolve); }); // Node says so once the microtasks are done
  } finally {
    process.removeListener('unhandledRejection', hear);
    for (const listener of before) process.on('unhandledRejection', listener);
  }
  return unheard;
}

const place = { languageId: passageWorld().languageId, actorId: ID.REV, unitId: unitOf('P-BT'), kindId: 'bt' };
const LIST = backTranslationDraftKey(place);
const kept = () => parseBackTranslationDraft(disk.kept.get(LIST) ?? null)?.cards.map((c) => c.hash) ?? [];

beforeEach(() => { disk.kept.clear(); disk.changed.length = 0; disk.unreadable = false; disk.fullFor = 0; });

describe('the list of parts said so far', () => {
  const open = () => drawn(() => useBackTranslationDraft(LIST, 'v1'), null);

  it('is not written over when it could not be read', async () => {
    const before = JSON.stringify({ fromTakeId: 'v1', cards: [card('a')] });
    disk.kept.set(LIST, before);
    disk.unreadable = true;
    const page = open();
    await settle();
    expect(page.result().problem).not.toBe('');
    // The storage answers again: what this screen never read is still not its to change.
    disk.unreadable = false;
    const unheard = await unheardIn(async () => {
      const refused = { name: 'DraftUnreadable' };
      await expect(page.result().add(card('b'))).rejects.toMatchObject(refused);
      await expect(page.result().remove('a')).rejects.toMatchObject(refused);
      await expect(page.result().replace([card('b')])).rejects.toMatchObject(refused);
      await expect(page.result().clear()).rejects.toMatchObject(refused);
    });
    // The chain keeps the last refusal for a next write, and nothing else went wrong.
    expect(unheard.filter((e) => (e as Error).name !== 'DraftUnreadable')).toEqual([]);
    expect(disk.changed).toEqual([]);
    expect(disk.kept.get(LIST)).toBe(before);
    // Opened again, the part is there.
    const again = open();
    await settle();
    expect(again.result().draft?.cards.map((c) => c.hash)).toEqual(['a']);
  });

  it('keeps parts that land together, in order, also before the list is read', async () => {
    disk.kept.set(LIST, JSON.stringify({ fromTakeId: 'v1', cards: [card('a')] }));
    const page = open();
    await Promise.all([page.result().add(card('b')), page.result().add(card('c'))]);
    expect(kept()).toEqual(['a', 'b', 'c']);
    expect(page.result().draft?.cards.map((c) => c.hash)).toEqual(['a', 'b', 'c']);
  });

  it('says that a part was not kept, and keeps the next one', async () => {
    const page = open();
    await page.result().add(card('a'));
    disk.fullFor = 1;
    await expect(page.result().add(card('b'))).rejects.toThrow('full');
    expect(page.result().draft?.cards.map((c) => c.hash)).toEqual(['a']);
    await page.result().add(card('c'));
    expect(kept()).toEqual(['a', 'c']);
  });
});

describe('Done', () => {
  it('that failed keeps the parts, their Undo and the notes; the next Done sends them and lets them go', async () => {
    const world = passageWorld();
    const p = derivePassage(world.state, place.unitId);
    const of = p.latest!;
    const UNDO = piecesHistoryKey(place);
    const NOTES = draftKey('bt', place.actorId, place.languageId, place.unitId, place.kindId);
    disk.kept.set(LIST, JSON.stringify({ fromTakeId: of.takeId, cards: [card('said-1'), card('said-2')] }));
    disk.kept.set(UNDO, 'the steps to undo');
    disk.kept.set(NOTES, serializeDraft({ ...EMPTY_BACK_NOTES, notes: [{ part: 0, atMs: 0, text: 'No word for disciple' }] }, 1));
    const before = new Map(disk.kept);

    const sent: EventSpec[][] = [];
    const went: string[] = [];
    let fails = true;
    const ctx = {
      session: world.session('REV'), org: { state: world.org }, language: { online: true, lines: undefined }, params: {}, name: world.nameFor('REV'),
      toast: () => undefined, go: (screen: string) => { went.push(screen); },
      act: async (specs: EventSpec[]) => { if (fails) throw new Error('not saved'); sent.push(specs); }
    } as unknown as Ctx;
    const v = { state: world.state, unitId: place.unitId, languageId: place.languageId, p } as unknown as PassageView;
    const kind = world.state.reviewKinds['bt']!.value;
    const durations = cardDurations(world.state, place.unitId);
    const page = drawn(() => {
      const drafts = useBackTranslationDraft(LIST, of.takeId);
      const parts = backParts(sourceParts(of.cardHashes, (h) => durations.get(h)), drafts.draft?.cards ?? []);
      const b = { drafts, parts, forgetHistory: () => forgetUndoHistory(UNDO) } as unknown as BackTranslating;
      return useBackTranslationDone(ctx, v, kind, of, undefined, b);
    }, null);
    await settle();
    expect(page.result().pieces.map((c) => c.hash)).toEqual(['said-1', 'said-2']);

    await page.result().publish('', null);
    await settle();
    expect(disk.changed).toEqual([]);
    expect(disk.kept).toEqual(before);
    expect(went).toEqual([]);
    expect(page.result().saving).toBe(false);

    fails = false;
    await page.result().publish('', null);
    await settle();
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent[0])).toContain('No word for disciple');
    for (const hash of ['said-1', 'said-2']) expect(JSON.stringify(sent[0])).toContain(hash);
    // Each goes once.
    expect([...disk.changed].sort()).toEqual([LIST, NOTES, UNDO].sort());
    expect(disk.kept.size).toBe(0);
    expect(went).toEqual(['passage_record']);
  });
});
