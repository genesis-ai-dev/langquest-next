// The room one language's files take on this phone, passage by passage, and removing them by hand
// (docs/decisions/2026-12-31-a-person-removes-offline-content-by-hand.md): Sync and offline's
// "Space used on this device". The open language answers through its session; one that is not open
// is read from the phone alone (`readClosedLanguage`), and nothing of it is synced for asking.
import { eventPassage, filesHereOf, indexesOf, removableOf, type AnyEvent, type EventType, type LanguageState, type Removable } from '@langquest-next/core';
import type { LocalFiles } from './languageSession';
import { LanguageFiles } from './languageFiles';
import { SyncClient, type SyncClientOptions } from './syncClient';
import type { EventStore } from './types';

/** The passages a person chose to keep offline in a language, as a JSON list of ids. */
export const keepKey = (orgId: string, languageId: string) => `keep:${orgId}/${languageId}`;
/** The passages they removed from this phone, as JSON: `[unitId, ids of the requests to them open then][]`. */
const letGoKey = (orgId: string, languageId: string) => `let-go:${orgId}/${languageId}`;

/**
 * Passages the person's own work or a request would keep offline, and that they removed from this phone: they do not
 * download again by themselves until the person keeps them, works on them again, or is asked anew.
 */
export type LetGo = ReadonlyMap<string, readonly string[]>;

export async function readLetGo(store: Pick<EventStore, 'meta'>, orgId: string, languageId: string): Promise<LetGo> {
  return new Map(JSON.parse((await store.meta(letGoKey(orgId, languageId))) || '[]') as [string, string[]][]);
}

/** Work on a passage: recording it, or answering or reviewing a version of it. Asking someone else, or a note, is not. */
const WORK: ReadonlySet<EventType> = new Set<EventType>(['v1.RecordingAdded', 'v1.TakeComposed', 'v1.TakeSubmitted', 'v1.ResponseRecorded', 'v1.ReviewRecorded']);

/** One language's files on this phone. Files are named by their hash. */
export interface SpaceFiles {
  /** Each passage with a file here or kept offline: what it plays, as its download counts it. A file several passages play is in each. */
  byUnit: ReadonlyMap<string, readonly string[]>;
  /** Files here that the language names and no such passage plays. */
  rest: readonly string[];
  /** Passages with a file here that the server has not confirmed: a removal leaves them whole. */
  waiting: ReadonlySet<string>;
}

interface SpaceOf {
  client: SyncClient<LanguageState>;
  plan: LanguageFiles;
  store: EventStore;
  orgId: string;
  languageId: string;
  actorId: string;
  files: Pick<LocalFiles, 'snapshot' | 'presentView' | 'sizes' | 'sizeOf' | 'remove'>;
  kept: () => ReadonlySet<string>;
  /** What is kept changed: the passages chosen, or the ones let go (`LanguageFiles.letGo`). */
  changed: (kept: ReadonlySet<string>) => void;
}

export class LanguageSpace {
  constructor(private readonly o: SpaceOf) {}

  get state(): LanguageState {
    return this.o.client.getState();
  }

  /** The files here, each with its size read: one not sized yet would be taken as not confirmed. */
  private here(): { present: ReadonlySet<string>; sizes: ReadonlyMap<string, number> } {
    const { files } = this.o;
    const present = files.presentView?.() ?? files.snapshot();
    for (const hash of present) files.sizeOf(hash);
    return { present, sizes: files.sizes() };
  }

  private async scope(): Promise<Set<string>> {
    return new Set([...await this.o.plan.scope(this.o.actorId), ...this.o.kept()]);
  }

  async files(): Promise<SpaceFiles> {
    const { plan } = this.o;
    const { present, sizes } = this.here();
    const scope = await this.scope();
    const p = await plan.plan({ units: scope, hashes: present });
    const passages = new Set(indexesOf(this.state).passages);
    const units = new Set([...scope].filter((u) => passages.has(u)));
    const mine = new Set<string>();
    for (const hash of present) {
      const ref = p.refs.get(hash);
      if (!ref) continue;
      mine.add(hash);
      if (passages.has(ref.unitId)) units.add(ref.unitId);
    }
    const played = filesHereOf(p, units, present);
    const byUnit = new Map<string, string[]>();
    for (const [u, files] of played) byUnit.set(u, files);
    // A part as recorded that a cleaned sound plays instead of is its passage's too, though no download brings it.
    for (const hash of p.aside) if (mine.has(hash)) byUnit.get(p.refs.get(hash)!.unitId)?.push(hash);
    for (const files of byUnit.values()) for (const hash of files) mine.delete(hash);
    return { byUnit, rest: [...mine], waiting: new Set(removableOf(p, present, scope, 'all', sizes).waiting) };
  }

  /** What removing these passages, or the whole language, would delete now, and which passages stay: what a person is told first. */
  async removable(units: readonly string[] | 'all'): Promise<Removable> {
    const { present, sizes } = this.here();
    return this.o.plan.removable(units, present, await this.scope(), sizes);
  }

  /**
   * Delete these passages' files from this phone, or the whole language's: only those the server is sure to have, and
   * none of a passage with work still to upload, whatever was so when the person was told (`removable`, worked out again
   * here with nothing awaited between its answer and the deleting). The passages removed are no longer kept.
   */
  async remove(units: readonly string[] | 'all'): Promise<Removable> {
    const { plan, actorId, store, orgId, languageId } = this.o;
    const mine = await plan.scope(actorId);
    const result = await this.removable(units);
    const stay = new Set(result.waiting);
    const kept = new Set(this.o.kept());
    const letGo = new Map(plan.letGo);
    for (const u of units === 'all' ? new Set([...mine, ...kept]) : units) {
      if (stay.has(u)) continue;
      kept.delete(u);
      if (mine.has(u)) letGo.set(u, plan.requestsTo(u, actorId));
    }
    // Let go before the files go, so no download pass asks for them again.
    plan.letGo = letGo;
    this.o.changed(kept);
    this.o.files.remove?.(result.files);
    await store.commit({ meta: { [keepKey(orgId, languageId)]: JSON.stringify([...kept]), [letGoKey(orgId, languageId)]: JSON.stringify([...letGo]) } });
    return result;
  }

  /** The person wants these passages on this phone again: a removal of theirs is over. */
  async wanted(units: readonly string[]): Promise<void> {
    const { plan, store, orgId, languageId } = this.o;
    if (!units.some((u) => plan.letGo.has(u))) return;
    const letGo = new Map(plan.letGo);
    for (const u of units) letGo.delete(u);
    plan.letGo = letGo;
    await store.setMeta(letGoKey(orgId, languageId), JSON.stringify([...letGo]));
  }

  /** The person wrote these: a passage they work on again is theirs again, as before they removed it. */
  async workedOn(items: readonly { type: EventType; payload: unknown }[]): Promise<void> {
    if (this.o.plan.letGo.size === 0) return;
    const units: string[] = [];
    for (const item of items) {
      if (!WORK.has(item.type)) continue;
      const of = eventPassage(item as unknown as AnyEvent);
      if (!of || of === 'settings') continue;
      if ('unitId' in of && of.unitId) units.push(of.unitId);
      else if ('take' in of && of.take) {
        const kept = this.o.client.keptRecords();
        const unitId = this.state.takes[of.take]?.unitId ?? (kept ? await kept.passageOf(this.state, of) : null);
        if (unitId) units.push(unitId);
      }
    }
    await this.wanted(units);
  }
}

/** A language that is not open, read from the phone: its files, and removing them. It is never synced for this. */
export async function readClosedLanguage(o: {
  orgId: string; languageId: string; actorId: string; deviceId: string; store: EventStore; files: SpaceOf['files'];
  client: Pick<SyncClientOptions, 'transport'> & Partial<Pick<SyncClientOptions, 'newId' | 'diag' | 'build'>>;
  keepOnDisk?: boolean;
}): Promise<LanguageSpace> {
  const { orgId, languageId, actorId, deviceId, store } = o;
  const client = new SyncClient<LanguageState>({ ...o.client, orgId, streamId: languageId, actorId, deviceId, store, keepOnDisk: o.keepOnDisk ?? true });
  await client.load('other');
  const plan = new LanguageFiles(client, store, orgId, languageId);
  plan.letGo = await readLetGo(store, orgId, languageId);
  let kept: ReadonlySet<string> = new Set(JSON.parse((await store.meta(keepKey(orgId, languageId))) || '[]') as string[]);
  return new LanguageSpace({ client, plan, store, orgId, languageId, actorId, files: o.files, kept: () => kept, changed: (next) => { kept = next; } });
}

/** The languages this phone holds anything of, by organization, whoever opened them: never the organizations' own streams. */
export async function languagesHere(store: Pick<EventStore, 'metaUnder'>, orgStream: string): Promise<Map<string, string[]>> {
  const out = new Map<string, Set<string>>();
  for (const prefix of ['snapshotSeq:', 'keep:', 'files-waiting:']) {
    for (const [tail, value] of await store.metaUnder(prefix)) {
      const cut = tail.indexOf('/');
      const [orgId, languageId] = [tail.slice(0, cut), tail.slice(cut + 1)];
      if (cut < 1 || !languageId || languageId === orgStream || value === '') continue;
      const list = out.get(orgId);
      if (list) list.add(languageId);
      else out.set(orgId, new Set([languageId]));
    }
  }
  return new Map([...out].map(([orgId, ids]) => [orgId, [...ids].sort()]));
}

