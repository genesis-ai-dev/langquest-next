// A translator's recordings from weeks with no signal, for the upload tests (docs/testing.md,
// "Thousands of waiting recordings"): the events the app writes for each part, and a real audio file
// for each, of the size a part has in the field.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AnyEvent, LanguageState } from '@langquest-next/core';
import { stateAs } from '../ui/05-passage-helpers';
import { localServer, type UiWorld } from '../ui/fixture';

/** Parts to a passage: one for each verse, and some recorded again. */
export const PARTS = 30;
/** 168 KB for a part, the mean of a team's recordings (diag.records, 2026-12). */
const SECONDS = 14;
const BIT_RATE = 96_000;
/** A long day of work, one part a minute. */
export const PARTS_A_DAY = 500;
const [MINUTE, DAY] = [60_000, 86_400_000];

export interface Part { hash: string; bytes: Buffer }

/** Real m4a files, each with sound that plays and a hash of its own: a free box at its end holds its number. */
export function partMaker(): (i: number) => Part {
  const dir = mkdtempSync(join(tmpdir(), 'pile-'));
  const file = join(dir, 'part.m4a');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `anoisesrc=color=pink:sample_rate=44100:duration=${SECONDS}`, '-ac', '1', '-c:a', 'aac', '-b:a', String(BIT_RATE), file]);
  const sound = readFileSync(file);
  rmSync(dir, { recursive: true });
  const run = createHash('sha256').update(String(Math.random())).digest();
  return (i) => {
    const box = Buffer.alloc(48);
    box.writeUInt32BE(box.length, 0);
    box.write('free', 4, 'ascii');
    box.writeUInt32BE(i, 8);
    run.copy(box, 12);
    const bytes = Buffer.concat([sound, box]);
    return { hash: createHash('sha256').update(bytes).digest('hex'), bytes };
  };
}

export interface Pile { events: AnyEvent[]; hashes: string[]; passages: number; days: number }

/** The account as old as its work: the server counts what an account writes by the day, never before the day it was made (decision 169). */
function madeBefore(profileId: string, day: Date): void {
  localServer(); // Refuses a server that is not on this machine.
  execFileSync('docker', ['exec', '-i', 'supabase_db_langquest-next', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-v', `id=${profileId}`, '-v', `day=${day.toISOString()}`],
    { input: "update auth.users set created_at = :'day'::timestamptz where id = :'id'::uuid;\n", stdio: ['pipe', 'ignore', 'inherit'] });
}

/**
 * TRANS's events for `count` parts, over the language's passages that nobody has started, and one
 * draft for each passage, made day after day until yesterday. `put` keeps each file.
 */
export async function makePile(world: UiWorld, count: number, deviceId: string, put: (part: Part) => void | Promise<void>): Promise<Pile> {
  const state: LanguageState = await stateAs(world, 'TRANS');
  const used = new Set(Object.values(world.passages).map((p) => p.unitId));
  const units = Object.entries(state.units).filter(([id, u]) => u.kind === 'passage' && !used.has(id)).map(([id]) => id).sort();
  const passages = Math.min(units.length, Math.ceil(count / PARTS));
  const each = Math.ceil(count / passages);
  const make = partMaker();
  const days = Math.ceil(count / PARTS_A_DAY);
  const first = (Math.floor(Date.now() / DAY) - days) * DAY + 6 * 60 * MINUTE;
  madeBefore(world.accounts.TRANS.id, new Date(first - DAY));
  /** When part `i` was recorded. */
  const recorded = (i: number) => first + Math.floor(i / PARTS_A_DAY) * DAY + (i % PARTS_A_DAY) * MINUTE;
  const events: AnyEvent[] = [];
  const hashes: string[] = [];
  const run = world.run;
  const add = (at: number, type: AnyEvent['type'], payload: unknown) => {
    const n = events.length;
    events.push({
      id: `pile:${run}:${n}`, type, payload, orgId: world.orgId, streamId: world.languages.A.languageId,
      actorId: world.accounts.TRANS.id, deviceId, hlc: `${String(at).padStart(15, '0')}:000000:${deviceId}`
    } as AnyEvent);
  };
  for (let p = 0; p < passages; p += 1) {
    const unitId = units[p]!;
    const cards: string[] = [];
    for (let i = p * each; i < Math.min(count, (p + 1) * each); i += 1) {
      const part = make(i);
      await put(part);
      cards.push(part.hash);
      add(recorded(i), 'v1.RecordingAdded', { recordingId: `pile:${run}:r${i}`, unitId, kind: 'target', cards: [{ hash: part.hash, durationMs: SECONDS * 1000, format: 'm4a' }] });
    }
    if (cards.length) add(recorded(p * each + cards.length - 1) + MINUTE / 2, 'v1.TakeComposed', { takeId: `take:pile:${run}:${p}`, unitId, cardHashes: cards, parentTakeId: null });
    hashes.push(...cards);
  }
  return { events, hashes, passages: Math.ceil(count / each), days };
}
