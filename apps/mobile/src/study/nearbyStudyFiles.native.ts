import { transferFailureCode } from '@langquest-next/sync';
import { filesFingerprint, type NearbyStudyLinks } from '@langquest-next/sync/nearby';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths, type Directory } from 'expo-file-system';
import { noteExpected } from '../diagnostics/report';
import { timedTransfer } from '../diagnostics/diagnostics';
import { wornNow } from '../shell/appCovered';
import { RECORDING_RESERVE_BYTES } from '../sync/blobsModel';
import { onStudyFiles, refusedBy, studyFolder, studyRevision } from './studyFiles';

/**
 * Study files a teammate's phone hands over by address (docs/nearby-sync-plan.md 5.12, Library
 * files; 2026-11-24): FIA's step audio, pictures and maps, which guides name only by web address,
 * so no hash can hold the bytes to them. They come on the teammate's word, as Carl chose, into the
 * study folder under the address's name, as if this phone had downloaded them. What a kept passage
 * needs comes first; the rest only while the folder's room for files no kept passage needs lasts,
 * so the folder's clearing never throws away what a teammate just gave, to be asked for again.
 * Each address is written down, and once the phone is online it fetches each one again from the
 * address, replacing the teammate's word; one its source refuses goes.
 */

const GIVEN_KEY = 'study-files:nearby';
/** The last few given, not yet in the long list: each file writes only these, not a list of a book's thousand addresses. */
const NEWEST_KEY = 'study-files:nearby:newest';
const NEWEST_MAX = 40;
/** Ends in `.part`, so the folder's start-up clears one a crash left. */
const STAGING = '.nearby.part';
const CHECKING = '.check.part';
const TIMEOUT_MS = 2 * 60 * 1000;
/** Fetching teammates' files again runs at most this often, so an address that keeps failing does not loop. */
const RECHECK_MS = 5 * 60 * 1000;
/**
 * The most one file on a teammate's word may be: FIA sends low-resolution pictures and short step
 * audio. Bytes no hash holds to anything are kept small (security review, 2026-11-24).
 */
const STUDY_LINK_MAX_BYTES = 8 * 1024 * 1024;
/**
 * Room for files on a teammate's word that this language's kept passages need, apart from the
 * spare room the rest share: a kept passage's pictures and step audio still come once the spare
 * room is used, and are bounded all the same (2026-11-24).
 */
const STUDY_LINK_NEEDED_BYTES = 512 * 1024 * 1024;

/**
 * A teammate's phone gives several files a second for minutes, and each telling has the book's screen work out its counts
 * again, which on an Android was most of what a file cost (docs/nearby-stability-plan.md). So the first is told at once and
 * the rest at most this often. Other news of the folder goes its own way and waits for none of this.
 */
export const TEAMMATE_NEWS_MS = 2_000;
let toldAt = -Infinity;
let telling = false;
function teammateNews(): void {
  if (telling) return;
  const tell = () => { telling = false; toldAt = Date.now(); studyFolder.changed(); };
  const wait = toldAt + TEAMMATE_NEWS_MS - Date.now();
  if (wait <= 0) return tell();
  telling = true;
  setTimeout(tell, wait);
}

let newest: string[] = [];
let given: Promise<Set<string>> | null = null;
/** The list once read, for the counts a session works out at once; null until then. */
let givenNow: Set<string> | null = null;
/** The addresses whose file a teammate gave and this phone has not fetched again. A list that cannot be read is not taken as empty. */
function teammates(): Promise<Set<string>> {
  given ??= Promise.all([AsyncStorage.getItem(GIVEN_KEY), AsyncStorage.getItem(NEWEST_KEY)])
    .then(([all, last]) => {
      const read = (raw: string | null) => (JSON.parse(raw ?? '[]') as unknown[]).filter((u): u is string => typeof u === 'string');
      newest = read(last);
      givenNow = new Set([...read(all), ...newest]);
      return givenNow;
    })
    .catch((e: unknown) => { given = null; throw e; });
  return given;
}
void teammates().catch(() => undefined);

/**
 * Each study file's size by name, read from the phone once a run (an address names the same file
 * while it is here), so a session does not ask the phone for every file's size again.
 */
const sizes = new Map<string, number>();
function sizeOf(name: string): number {
  let n = sizes.get(name);
  const dir = studyFolder.dir();
  if (n === undefined && dir) {
    n = new File(dir, name).size ?? 0;
    sizes.set(name, n);
  }
  return n ?? 0;
}

/** One write at a time, each of what stands when its turn comes, so neither list loses what the other took. */
let writing: Promise<unknown> = Promise.resolve();
function inTurn(write: () => Promise<void>): Promise<void> {
  const turn = writing.then(write);
  writing = turn.catch(() => undefined);
  return turn;
}

async function writeAll(urls: ReadonlySet<string>): Promise<void> {
  await AsyncStorage.setItem(GIVEN_KEY, JSON.stringify([...urls]));
  // The long list has them all now. A crash before this leaves an address in both, which reads as one.
  if (newest.length > 0) await AsyncStorage.setItem(NEWEST_KEY, '[]');
  newest = [];
}

const save = (urls: ReadonlySet<string>): Promise<void> => inTurn(() => writeAll(urls));

/** One more address given, already in `urls`. */
const saveOne = (url: string, urls: ReadonlySet<string>): Promise<void> => inTurn(async () => {
  if (newest.length >= NEWEST_MAX) return writeAll(urls);
  const next = [...newest, url];
  await AsyncStorage.setItem(NEWEST_KEY, JSON.stringify(next));
  newest = next;
});

/** A file's first bytes, and no more of it: enough to see its kind (`looksLike`). */
function leadOf(file: File): Uint8Array {
  const handle = file.open();
  try {
    return handle.readBytesSync(12);
  } finally {
    handle.close();
  }
}

const ascii = (b: Uint8Array, at: number, text: string) => [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
/**
 * Do these bytes begin as a file of this kind does? A teammate's bytes for a picture or audio are
 * shown and played by the phone's own decoders: anything else is refused before it is kept.
 */
function looksLike(ext: string, b: Uint8Array): boolean {
  const frame = b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0;
  switch (ext) {
    case 'jpg': case 'jpeg': return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case 'png': return b[0] === 0x89 && ascii(b, 1, 'PNG');
    case 'gif': return ascii(b, 0, 'GIF8');
    case 'webp': return ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP');
    case 'wav': return ascii(b, 0, 'RIFF') && ascii(b, 8, 'WAVE');
    case 'mp3': return ascii(b, 0, 'ID3') || frame;
    case 'aac': return frame;
    case 'm4a': return ascii(b, 4, 'ftyp');
    case 'ogg': return ascii(b, 0, 'OggS');
    default: return false;
  }
}

/** What the language's kept passages want now, by address. */
const neededNow = () => new Set([...studyFolder.wanted().values()].flat());
/** Bytes left of the folder's room for files no kept passage needs, worked out as a session lists what it lacks. */
let spareLeft = 0;
/** On a newcomer's join, the addresses of the work its inviter gave it (`lacking`'s `join`), each taken as a kept passage's; else null. */
let joinWork: ReadonlySet<string> | null = null;
/** Bytes left for files on a teammate's word not yet fetched again that no kept passage needs: within the spare room. */
let wordLeft = 0;
/** Bytes left for files on a teammate's word that kept passages need (`STUDY_LINK_NEEDED_BYTES`). */
let neededWordLeft = 0;

const here = (url: string) => studyFolder.present.get(studyFolder.nameOf(url));

/**
 * Of these addresses, those their source refused and when, by this phone's clock, that are not here: what this phone
 * tells a teammate's over nearby (2026-12-01).
 */
function studyRefusedOf(urls: readonly string[]): { url: string; at: number }[] {
  return urls.flatMap((url) => {
    const at = studyFolder.refused.get(url);
    return at === undefined || here(url) !== undefined ? [] : [{ url, at }];
  });
}

/**
 * A teammate's phone said these addresses' source refused them (2026-12-01): no teammate will bring them, so, as a
 * refusal heard here, they stop counting as files to come. Each keeps the teammate's time, never later than now, so
 * once online the address is asked again a day after the teammate's phone was refused, as its own would be.
 */
function noteStudyRefused(list: readonly { url: string; at: number }[]): void {
  if (!studyFolder.dir()) return;
  const now = Date.now();
  let grew = false;
  for (const { url, at } of list) {
    const when = Math.min(at, now);
    if (here(url) !== undefined || (studyFolder.refused.get(url) ?? -Infinity) >= when) continue;
    studyFolder.refused.set(url, when);
    studyFolder.failed.delete(url);
    grew = true;
  }
  if (!grew) return;
  studyFolder.changed();
  studyFolder.saveRefused();
}

/**
 * The room a session's files on a teammate's word may take, worked out from the files here now,
 * so a file the folder's clearing deleted no longer counts against it. Until the list of them is
 * read it counts none; none can be kept until it is read (`adopt`), so none is kept past the room.
 */
function studyLinkRoom(): { spareLeft: number; wordLeft: number; neededWordLeft: number } {
  const needed = neededNow();
  const neededNames = new Set([...needed].map(studyFolder.nameOf));
  let used = 0;
  for (const name of studyFolder.present.keys()) if (!neededNames.has(name)) used += sizeOf(name);
  let word = 0;
  let neededWord = 0;
  for (const url of givenNow ?? []) if (here(url) !== undefined) {
    if (needed.has(url)) neededWord += sizeOf(studyFolder.nameOf(url));
    else word += sizeOf(studyFolder.nameOf(url));
  }
  return { spareLeft: studyFolder.spare - used, wordLeft: studyFolder.spare - word, neededWordLeft: STUDY_LINK_NEEDED_BYTES - neededWord };
}

/** The folder's fingerprint as last worked out, and what it was worked out after: the room asks every two seconds. */
let print: { after: string; of: string } | null = null;
function folderPrint(): string {
  const { present } = studyFolder;
  const after = `${studyRevision()}:${present.size}`;
  // A file's name begins with its address's hash.
  if (print?.after !== after) print = { after, of: filesFingerprint(present.keys()) };
  return print.of;
}

export const nearbyStudyLinks: NearbyStudyLinks = {
  fingerprint: () => (studyFolder.dir() ? folderPrint() : ''),
  held: (urls) => (studyFolder.dir() ? urls.filter((u) => here(u) !== undefined) : []),
  lacking: (urls, o) => {
    const dir = studyFolder.dir();
    if (!dir) return [];
    const needed = neededNow();
    ({ spareLeft, wordLeft, neededWordLeft } = studyLinkRoom());
    const missing = urls.filter((u) => here(u) === undefined);
    // On a newcomer's join, what the inviter offered is the work it gave them: all of it, as a kept passage's (`stage`).
    joinWork = o?.join ? new Set(missing) : null;
    if (joinWork) return missing;
    // Only what this phone's own kept passages need, on every phone (Carl, 2026-12-09; under a cover since decision 171).
    return missing.filter((u) => needed.has(u));
  },
  neededLacking: (urls) => {
    if (!studyFolder.dir()) return false;
    const needed = neededNow();
    const refused = new Set(studyRefusedOf(urls).map((r) => r.url));
    return urls.some((u) => needed.has(u) && here(u) === undefined && !refused.has(u));
  },
  // A teammate that said it holds one of these is worth a session (2026-12-01); one its source refused, no teammate holds.
  neededMissing: () => {
    if (!studyFolder.dir()) return [];
    const missing = [...neededNow()].filter((u) => here(u) === undefined);
    const refused = new Set(studyRefusedOf(missing).map((r) => r.url));
    return missing.filter((u) => !refused.has(u));
  },
  // What this phone's source refused, and a teammate's word for the same (2026-12-01).
  refused: (urls) => studyRefusedOf(urls),
  noteRefused: (list) => noteStudyRefused(list),
  serve: (url) => {
    const uri = here(url);
    return uri ? { uri, size: new File(uri).size ?? 0 } : null;
  },
  // Read once a run, as the room's sums are: a teammate's download list sizes what this phone holds by it (2026-12-16).
  sizeOf: (url) => (here(url) !== undefined ? sizeOf(studyFolder.nameOf(url)) || undefined : undefined),
  stage: (url) => {
    const dir = studyFolder.dir();
    if (!dir) return null;
    let free: number | null = null;
    try { free = Paths.availableDiskSpace; } catch { /* the room is not known: the spare share still bounds it */ }
    if (free !== null && free < RECORDING_RESERVE_BYTES) return null;
    const needed = neededNow().has(url) || (joinWork?.has(url) ?? false);
    // What a kept passage needs has its own room; the rest share the spare room, and none comes under a cover.
    const left = needed ? neededWordLeft : Math.min(wordLeft, spareLeft);
    if (left <= 0 || (!needed && wornNow())) return null;
    return { stagingUri: new File(dir, studyFolder.nameOf(url) + STAGING).uri, maxBytes: Math.min(STUDY_LINK_MAX_BYTES, left), minFreeBytes: RECORDING_RESERVE_BYTES };
  },
  // Carl, 2026-12-02: with the spare room nearly used, a phone's radio refused every file after, each one an ask. Once
  // one is bigger than the room left, that room takes no more until a session works it out again (`lacking`).
  tooBig: (url) => {
    const needed = neededNow().has(url) || (joinWork?.has(url) ?? false);
    const left = needed ? neededWordLeft : Math.min(wordLeft, spareLeft);
    // Only when the room left, not the most a teammate's file may be, was what it went over.
    if (left >= STUDY_LINK_MAX_BYTES) return false;
    if (needed) neededWordLeft = 0;
    else wordLeft = 0;
    return true;
  },
  adopt: async (url, stagingUri, size) => {
    const dir = studyFolder.dir();
    if (!dir) return;
    const name = studyFolder.nameOf(url);
    const staged = new File(dir, name + STAGING);
    // Only the staging name this address was given: a file staged for one address never becomes another's.
    if (staged.uri !== stagingUri) throw new Error('not this address\'s staging name');
    if (studyFolder.present.has(name)) { staged.delete(); return; }
    // Bytes no hash holds to anything: only a picture or audio of the address's kind, and no larger than a teammate's file may be.
    const ext = name.slice(name.lastIndexOf('.') + 1);
    if (size > STUDY_LINK_MAX_BYTES || !looksLike(ext, leadOf(staged))) {
      staged.delete();
      throw new Error('not a file of the address\'s kind');
    }
    // Written down before it takes the address's name, so a crash between leaves it to be fetched again, never kept as the source's.
    const urls = await teammates();
    urls.add(url);
    try {
      await saveOne(url, urls);
    } catch (e) {
      urls.delete(url);
      staged.delete();
      throw e;
    }
    const dest = new File(dir, name);
    if (dest.exists) dest.delete();
    staged.moveSync(dest);
    studyFolder.present.set(name, dest.uri);
    sizes.set(name, size);
    if (neededNow().has(url)) neededWordLeft -= size;
    else {
      wordLeft -= size;
      spareLeft -= size;
    }
    teammateNews();
  }
};

let checking = false;
let lastCheck = -RECHECK_MS;

/** Delete a teammate's file and forget it: what it stood for is fetched from its address when it is wanted. */
function dropGiven(dir: Directory, url: string, urls: Set<string>): void {
  const name = studyFolder.nameOf(url);
  try { new File(dir, name).delete(); } catch { /* the folder's clearing */ }
  studyFolder.present.delete(name);
  sizes.delete(name);
  urls.delete(url);
}

/**
 * Online: each file a teammate gave that a kept passage needs is fetched again from its address,
 * so the teammate's word is replaced; one no kept passage needs goes (P12 of the 2026-11-24
 * review), once the wish list is whole, and is fetched from its address if it is ever shown.
 */
async function recheck(): Promise<void> {
  const dir = studyFolder.dir();
  if (checking || !dir || !studyFolder.online() || Date.now() - lastCheck < RECHECK_MS) return;
  const urls = await teammates();
  if (urls.size === 0) return;
  checking = true;
  lastCheck = Date.now();
  let changed = false;
  try {
    const needed = neededNow();
    for (const url of [...urls]) {
      if (!studyFolder.online()) break;
      const name = studyFolder.nameOf(url);
      if (!studyFolder.present.has(name)) { urls.delete(url); continue; }
      if (!needed.has(url)) {
        if (studyFolder.whole()) { dropGiven(dir, url, urls); changed = true; }
        continue;
      }
      const staged = new File(dir, name + CHECKING);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const download = async () => {
        if (staged.exists) staged.delete();
        await Promise.race([
          File.downloadFileAsync(url, staged),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), TIMEOUT_MS); })
        ]);
        const dest = new File(dir, name);
        if (dest.exists) dest.delete();
        staged.moveSync(dest);
        return { bytes: dest.size, uri: dest.uri };
      };
      try {
        // Tallied as the study files' own fetches are (studyFiles.ts), under the open language.
        const where = studyFolder.tallyAs();
        const { uri } = await (where ? timedTransfer('down', { ...where, src: 'study' }, download) : download());
        studyFolder.present.set(name, uri);
        sizes.delete(name);
        urls.delete(url);
        changed = true;
      } catch (e) {
        // Its source says it is not there: the teammate's copy goes too. Anything else is tried again later.
        if (refusedBy(e)) {
          dropGiven(dir, url, urls);
          changed = true;
        } else noteExpected('study files: a teammate\'s, fetched again', e, transferFailureCode(e));
        try { if (staged.exists) staged.delete(); } catch { /* next launch */ }
      } finally {
        clearTimeout(timer);
      }
    }
    await save(urls).catch((e: unknown) => noteExpected('study files: a teammate\'s', e));
  } finally {
    checking = false;
    if (changed) studyFolder.changed();
  }
}

// The folder says when the device comes online (the prefetcher's wish list carries it).
onStudyFiles(() => { void recheck().catch((e: unknown) => noteExpected('study files: a teammate\'s, fetched again', e)); });
