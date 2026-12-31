// Reads what the files on this device take (spaceModel.ts) and removes them: every language of the signed-in account's
// organizations that this phone holds, open or not. A language that is not open is read from the phone alone
// (`readClosedLanguage`), one at a time, only while the list shows.
import { ORG_STREAM, languageName, type OrgState } from '@langquest-next/core';
import { ensureDeviceId, languagesHere, ORG_MATERIALIZER, readClosedLanguage, SyncClient, type LanguageSpace } from '@langquest-next/sync';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { diagnostics } from '../diagnostics/diagnostics';
import { libraryFilesKnown } from '../library/libraryOrigins';
import type { Ctx } from '../shell/ctx';
import { forgetSourceAudio, SOURCE_WANTS, sourceAudioHashes, sourceAudioWants, sourceWantsWithout } from '../sources/offline';
import { getStore } from '../storage/store';
import { forgetGuideFiles, GUIDE_WANTS } from '../study/guideFilesAhead';
import { removeStudyFiles, STUDY_WANTS, studyFileSizes } from '../study/studyFiles';
import { BY_ADDRESS, readStudyUnits, STUDY_UNITS, studyUnitsWithout } from '../study/studyUnits';
import type { BlobStore } from '../sync/blobs';
import { forgetChoiceFor } from '../sync/contentChoice';
import { deviceStorage } from '../sync/storageLow';
import { serverTransport } from '../sync/serverTransport';
import {
  languageKey, materialToRemove, removalPlan, removalsOf, spaceGroups, spacePassages, type RemovalPlan, type Space, type SpaceLanguage, type SpaceTarget
} from './spaceModel';

/** What was read, with what a removal needs of each language. */
export interface SpaceRead {
  space: Space;
  /** The device's whole storage and what is free of it; null where it cannot say. */
  disk: { total: number; free: number } | null;
  spaces: ReadonlyMap<string, LanguageSpace>;
  /** What the saved lists of languages the list does not show need (another account's): never removed. */
  neededElsewhere: ReadonlySet<string>;
  files: BlobStore;
}

/** Between two languages, so taps are answered while a phone with many of them is read. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function readSpace(ctx: Ctx, orgs: readonly { orgId: string; name: string }[], left: () => boolean): Promise<SpaceRead | null> {
  const { language, session } = ctx;
  const files = language.blobs.store;
  if (!files) return null;
  const store = await getStore();
  const deviceId = await ensureDeviceId(store, () => Crypto.randomUUID());
  const at = { actorId: session.actorId, deviceId, store };
  const here = await languagesHere(store, ORG_STREAM);
  const material = await savedMaterial();
  const sizes = new Map<string, number>();
  for (const hash of files.presentView()) sizes.set(hash, files.sizeOf(hash) ?? 0);
  for (const [name, bytes] of studyFileSizes()) sizes.set(BY_ADDRESS + name, bytes);
  const spaces = new Map<string, LanguageSpace>();
  const out: Space['orgs'] = [];
  for (const org of orgs) {
    const languages: SpaceLanguage[] = [];
    const ids = new Set(here.get(org.orgId) ?? []);
    if (org.orgId === language.orgId && language.languageId) ids.add(language.languageId);
    let names: OrgState | null = org.orgId === language.orgId ? ctx.org.state : null;
    if (!names && ids.size) {
      const client = new SyncClient<OrgState>({ materializer: ORG_MATERIALIZER, orgId: org.orgId, streamId: ORG_STREAM, transport: serverTransport(), diag: diagnostics, ...at });
      names = await client.load('other');
    }
    for (const languageId of ids) {
      if (left()) return null;
      const open = org.orgId === language.orgId && languageId === language.languageId ? language.blobs.space() : null;
      const space = open ?? await readClosedLanguage({ orgId: org.orgId, languageId, files, client: { transport: serverTransport(), diag: diagnostics }, ...at });
      const audio = await space.files();
      const key = `${org.orgId}/${languageId}`;
      const mine = material.get(key) ?? { byUnit: new Map<string, string[]>(), all: [] };
      const uses = new Map([...mine.byUnit].map(([unitId, names]) => [unitId, names.filter((f) => sizes.has(f))]));
      const passages = new Set(spacePassages(space.state, new Set([...audio.byUnit.keys(), ...uses.keys()])));
      const listed = new Set([...uses].filter(([unitId]) => passages.has(unitId)).flatMap(([, names]) => names));
      languages.push({
        orgId: org.orgId, languageId, name: languageName(names, languageId), groups: spaceGroups(space.state, passages),
        audio: audio.byUnit, material: new Map([...uses].filter(([unitId]) => passages.has(unitId))),
        audioRest: audio.rest, materialRest: [...new Set([...mine.all, ...[...uses.values()].flat()])].filter((f) => sizes.has(f) && !listed.has(f)),
        waiting: audio.waiting
      });
      spaces.set(key, space);
      await breathe();
    }
    out.push({ orgId: org.orgId, name: org.name, languages });
  }
  const named = new Set(out.flatMap((o) => o.languages).flatMap((l) => [...[...l.audio.values(), ...l.material.values()].flat(), ...l.audioRest, ...l.materialRest]));
  const neededElsewhere = new Set([...material].filter(([key]) => !spaces.has(key)).flatMap(([, m]) => m.all));
  const rest = [...sizes.keys()].filter((f) => !named.has(f));
  const ours = await downloaded(rest);
  const { bytes: texts } = await store.footprint();
  let total = texts;
  for (const bytes of sizes.values()) total += bytes;
  const spare = rest.filter((f) => ours.has(f) && !neededElsewhere.has(f));
  const spared = new Set(spare);
  return { space: { orgs: out, spare, other: rest.filter((f) => !spared.has(f)), sizes, texts, total }, disk: deviceStorage(files), spaces, neededElsewhere, files };
}

/** Which of these files are reference material a source, the library or the organization's file store gave this device, and can give again. */
async function downloaded(names: readonly string[]): Promise<Set<string>> {
  const hashes = names.filter((f) => !f.startsWith(BY_ADDRESS));
  const [library, sources] = await Promise.all([libraryFilesKnown(hashes), sourceAudioHashes()]);
  return new Set(names.filter((f) => f.startsWith(BY_ADDRESS) || library.has(f) || sources.has(f)));
}

/** Each language's reference material as its saved lists say it (`<org>/<language>`): by passage where they do, and all of it. */
async function savedMaterial(): Promise<Map<string, { byUnit: Map<string, string[]>; all: string[] }>> {
  const out = new Map<string, { byUnit: Map<string, string[]>; all: string[] }>();
  const of = (key: string) => { let m = out.get(key); if (!m) out.set(key, (m = { byUnit: new Map(), all: [] })); return m; };
  const add = (key: string, byUnit: ReadonlyMap<string, readonly string[]>) => {
    const m = of(key);
    for (const [unitId, names] of byUnit) { m.byUnit.set(unitId, [...(m.byUnit.get(unitId) ?? []), ...names]); m.all.push(...names); }
  };
  const prefixes = [SOURCE_WANTS, STUDY_UNITS, STUDY_WANTS, GUIDE_WANTS];
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => prefixes.some((p) => k.startsWith(p)));
  for (const [k, raw] of await AsyncStorage.multiGet(keys)) {
    if (k.startsWith(SOURCE_WANTS)) add(k.slice(SOURCE_WANTS.length), await sourceAudioWants(raw));
    else if (k.startsWith(STUDY_UNITS)) add(k.slice(STUDY_UNITS.length), readStudyUnits(raw));
    else {
      const prefix = k.startsWith(STUDY_WANTS) ? STUDY_WANTS : GUIDE_WANTS;
      of(k.slice(prefix.length)).all.push(...(JSON.parse(raw ?? '[]') as string[]).map((name) => (prefix === STUDY_WANTS ? BY_ADDRESS + name : name)));
    }
  }
  return out;
}

/** What a removal would take now, asked of each language: the recordings the server is sure to have, and the material nobody else uses. */
async function worked(read: SpaceRead, target: SpaceTarget, run: 'removable' | 'remove'): Promise<{ audio: string[]; material: string[]; waiting: Map<string, ReadonlySet<string>> }> {
  if (target.kind === 'spare') return { audio: [], material: [...read.space.spare], waiting: new Map() };
  const removals = removalsOf(read.space, target);
  const audio: string[] = [];
  const waiting = new Map<string, ReadonlySet<string>>();
  for (const { language, units } of removals) {
    const key = languageKey(language);
    const result = await read.spaces.get(key)![run](units);
    audio.push(...result.files.map((f) => f.hash));
    waiting.set(key, new Set(result.waiting));
  }
  const material = materialToRemove(read.space, removals, waiting, read.neededElsewhere);
  const ours = await downloaded(material);
  return { audio, material: material.filter((f) => ours.has(f)), waiting };
}

/** What the person is told before a removal (`RemovalPlan`). Nothing is removed by asking. */
export async function askRemoval(read: SpaceRead, target: SpaceTarget, name: string): Promise<RemovalPlan> {
  const { audio, material, waiting } = await worked(read, target, 'removable');
  return removalPlan(read.space, target, name, [...audio, ...material], waiting);
}

/**
 * Remove it, worked out again: a recording whose upload is not confirmed at this moment stays, with its passage's other
 * files (`LanguageSpace.remove`). Then the reference material only the removed passages used, and what the saved lists
 * and choices say of them. Answers the bytes the device gained.
 */
export async function removeSpace(read: SpaceRead, target: SpaceTarget): Promise<number> {
  const { audio, material, waiting } = await worked(read, target, 'remove');
  const { sizes } = read.space;
  const hashes = material.filter((f) => !f.startsWith(BY_ADDRESS));
  const names = material.filter((f) => f.startsWith(BY_ADDRESS)).map((f) => f.slice(BY_ADDRESS.length));
  const gone = new Set<string>();
  for (const { language: l, units } of removalsOf(read.space, target)) {
    const stay = waiting.get(languageKey(l));
    const asked = units === 'all' ? null : new Set(units);
    const goes = (unitId: string) => (!asked || asked.has(unitId)) && !stay?.has(unitId);
    const units_ = [...new Set([...l.audio.keys(), ...l.material.keys()])].filter(goes);
    for (const u of units_) gone.add(u);
    forgetChoiceFor(l.orgId, l.languageId, units_);
    await trimLists(languageKey(l), goes, new Set(material));
  }
  forgetGuideFiles(gone);
  removeStudyFiles(names, gone);
  read.files.remove(hashes.map((hash) => ({ hash, format: read.files.formatOf(hash) ?? 'mp3' })));
  await forgetSourceAudio(new Set(hashes));
  let bytes = 0;
  for (const f of new Set([...audio, ...material])) bytes += sizes.get(f) ?? 0;
  return bytes;
}

/** A language's saved lists no longer name what was removed, so nothing keeps it or fetches it for a passage that is gone. */
async function trimLists(key: string, goes: (unitId: string) => boolean, removed: ReadonlySet<string>): Promise<void> {
  const write = async (k: string, next: (raw: string | null) => string | null) => {
    const raw = await AsyncStorage.getItem(k);
    const text = raw === null ? null : next(raw);
    if (text !== null) await AsyncStorage.setItem(k, text);
  };
  await write(SOURCE_WANTS + key, (raw) => sourceWantsWithout(raw, goes));
  await write(STUDY_UNITS + key, (raw) => studyUnitsWithout(raw, goes));
  await write(STUDY_WANTS + key, (raw) => JSON.stringify((JSON.parse(raw ?? '[]') as string[]).filter((name) => !removed.has(BY_ADDRESS + name))));
  await write(GUIDE_WANTS + key, (raw) => JSON.stringify((JSON.parse(raw ?? '[]') as string[]).filter((hash) => !removed.has(hash))));
}
