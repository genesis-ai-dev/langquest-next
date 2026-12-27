import { createHash } from 'node:crypto';
import { MemoryStore } from '@langquest-next/sync';
import type { Directory } from 'expo-file-system';
import { language } from './configFixtures';

/**
 * A phone's folders, files and store, for the tests of the phone's backups
 * (backupKeptFolder.test.ts, backupRestorePhone.test.ts), which mock the app's modules with these.
 * A folder is found again by its address, as a memory card's is.
 */

class Node {
  exists = true;
  readonly files = new Map<string, FakeFile>();
  readonly dirs = new Map<string, FakeDirectory>();
}

export interface Phone { store: MemoryStore; blobs: Map<string, Uint8Array>; secure: Map<string, string> }

export const world = {
  phone: null as unknown as Phone,
  disk: new Map<string, Node>(),
  /** How often a file's name was asked: one question each to the folder's app, on Android. */
  names: 0,
  /** What writing a file throws, as a full card does. */
  writeFails: null as string | null,
  /** The files forced onto the card (modules/backup-native), by name, in order; and what forcing one throws. */
  forced: [] as string[],
  forceFails: null as string | null,
  /** The cards and sticks in the phone, by Android's names; and the address each picker was opened at. */
  cards: ['6BFE-131A', '1A2B-3C4D'] as string[] | null,
  pickedAt: [] as (string | undefined)[],
  /** The sticks in an iPhone, by name; null in a build that cannot say, nor reach a folder again without the picker. */
  sticks: null as string[] | null,
  /** The phone's own free room, in bytes; null when the system does not say. A file on the phone takes from it, and gives it back when deleted. */
  free: null as number | null
};

/** The room the system says is free on the phone, as expo-file-system's `Paths`. */
export const Paths = {
  get availableDiskSpace() {
    if (world.free === null) throw new Error('not known');
    return world.free;
  }
};

/** A folder on a card or a stick, by its volume's name (`6BFE-131A`): not on the phone. */
const onCard = (uri: string) => /tree\/[0-9A-F]{4}-[0-9A-F]{4}/i.test(uri);

/** The build's own backup module, on a phone that has it. */
export const backupNative = {
  force: async (uri: string) => {
    if (world.forceFails) throw new Error(world.forceFails);
    world.forced.push(uri.split('/').pop()!);
    return true;
  },
  get sticks() { return world.sticks ? () => world.sticks! : undefined; },
  get keepWay() { return world.sticks ? async (uri: string) => `way to ${uri}` : undefined; },
  get takeWay() {
    return world.sticks ? async (way: string) => {
      const uri = way.replace('way to ', '');
      return (world.sticks!.length > 0 || !uri.includes('/LiveFiles/')) && new FakeDirectory(uri).exists ? uri : null;
    } : undefined;
  }
};

export class FakeFile {
  constructor(private readonly called: string, private readonly gone: () => void, public bytes = new Uint8Array(0), private readonly onPhone = false) {}
  get name() { world.names += 1; return this.called; }
  get size() { return this.bytes.length; }
  get uri() { return `content://card/${this.called}`; }
  exists = true;
  /** Only the phone's list of what is mounted is read as text. */
  async text() {
    if (!world.cards) throw new Error('EACCES');
    return ['tmpfs /storage tmpfs rw,nosuid 0 0', '/dev/fuse /storage/emulated fuse rw 0 0', ...world.cards.map((c) => `/dev/fuse /storage/${c} fuse rw 0 0`)].join('\n');
  }
  static async pickFileAsync(o: { initialUri?: string }) { world.pickedAt.push(o.initialUri); return { canceled: true }; }
  create() { this.exists = true; }
  delete() {
    if (this.onPhone && world.free !== null && this.exists) world.free += this.bytes.length;
    this.exists = false;
    this.gone();
  }
  open(_mode?: string) {
    let offset = 0;
    return {
      set offset(n: number) { offset = n; },
      readBytes: async (n: number) => this.bytes.slice(offset, offset + n),
      writeBytes: async (b: Uint8Array) => {
        if (world.writeFails) throw new Error(world.writeFails);
        if (this.onPhone && world.free !== null) {
          // As a phone's own storage: what does not fit is not written.
          if (b.length > world.free) throw new Error('ENOSPC: no space left on device');
          world.free -= b.length;
        }
        const both = new Uint8Array(this.bytes.length + b.length);
        both.set(this.bytes); both.set(b, this.bytes.length);
        this.bytes = both;
      },
      close: () => undefined
    };
  }
}

export class FakeDirectory {
  private readonly node: Node;
  constructor(readonly uri: string) {
    this.node = world.disk.get(uri) ?? new Node();
    world.disk.set(uri, this.node);
  }
  get exists() { return this.node.exists; }
  set exists(on: boolean) { this.node.exists = on; }
  get files() { return this.node.files; }
  static async pickDirectoryAsync(at?: string) { world.pickedAt.push(at); throw new Error('canceled'); }
  list() { return [...this.node.files.values(), ...this.node.dirs.values()]; }
  createFile(name: string) {
    const f = new FakeFile(name, () => { this.node.files.delete(name); }, new Uint8Array(0), !onCard(this.uri));
    this.node.files.set(name, f);
    return f;
  }
  folder(name: string) {
    const d = new FakeDirectory(`${this.uri}/${name}`);
    this.node.dirs.set(name, d);
    return d;
  }
}

export const folderAt = (uri: string) => new FakeDirectory(uri) as unknown as Directory & FakeDirectory;

export const fileSystem = { File: FakeFile, Directory: FakeDirectory, Paths, FileMode: { ReadOnly: 'r', WriteOnly: 'w' } };

export const secureStorage = {
  deviceOnlyStorage: {
    getItem: async (k: string) => world.phone.secure.get(k) ?? null,
    setItem: async (k: string, v: string) => { world.phone.secure.set(k, v); },
    removeItem: async (k: string) => { world.phone.secure.delete(k); }
  }
};

/** The app's file store, over the phone's recordings by hash. */
export const blobStore = {
  has: (hash: string) => world.phone.blobs.has(hash),
  exists: (ref: { hash: string }) => world.phone.blobs.has(ref.hash),
  sizeOf: (hash: string) => world.phone.blobs.get(hash)?.length,
  storedSize: (ref: { hash: string }) => world.phone.blobs.get(ref.hash)?.length ?? 0,
  formatOf: () => 'm4a',
  snapshot: () => new Set(world.phone.blobs.keys()),
  fileFor: (ref: { hash: string }) => {
    const bytes = world.phone.blobs.get(ref.hash);
    const f = new FakeFile(`${ref.hash}.m4a`, () => { world.phone.blobs.delete(ref.hash); }, new Uint8Array(bytes ?? []));
    f.exists = bytes !== undefined;
    return f;
  },
  staged: new Map<string, FakeFile>(),
  stagingFor(ref: { hash: string }) {
    const there = this.staged.get(ref.hash);
    if (there) return there;
    const f = new FakeFile(ref.hash, () => { this.staged.delete(ref.hash); }, new Uint8Array(0), true);
    f.exists = false;
    this.staged.set(ref.hash, f);
    return f;
  },
  commitStaged(ref: { hash: string }) {
    // As the app's: a file already there by this name stays.
    if (!world.phone.blobs.has(ref.hash)) world.phone.blobs.set(ref.hash, this.staged.get(ref.hash)!.bytes);
    this.staged.delete(ref.hash);
  }
};

/** A phone with one change its server lacks, unless `empty`. */
export async function newPhone(actorId: string, o: { store?: MemoryStore; empty?: boolean } = {}): Promise<Phone> {
  const phone: Phone = { store: o.store ?? new MemoryStore(), blobs: new Map(), secure: new Map() };
  if (!o.empty) await phone.store.put({ event: unsentUnit(actorId), status: 'pending' });
  return phone;
}

let made = 0;
/** A change of this person's no server has. */
export function unsentUnit(actorId: string, orgId = 'o', streamId = 'L1') {
  const { run, log } = language();
  const n = ++made;
  run([{ type: 'v1.UnitAdded', payload: { unitId: `luke${n}`, parentUnitId: 'luke', kind: 'passage', label: `Luke ${n}`, order: 'b' } }]);
  return { ...log.at(-1)!, id: `unit-${n}`, actorId, orgId, streamId, serverSeq: undefined } as never;
}

/** A recording of `size` bytes, on the phone, with the change that adds it. */
export function record(phone: Phone, actorId: string, size = 2_000, streamId = 'L1') {
  const n = ++made;
  const bytes = new Uint8Array(size).fill(n % 251);
  bytes.set(new TextEncoder().encode(`take ${n}`));
  const hash = createHash('sha256').update(bytes).digest('hex');
  phone.blobs.set(hash, bytes);
  const event = {
    id: `rec-${n}`, type: 'v1.RecordingAdded', orgId: 'o', streamId, actorId, deviceId: 'd', hlc: `${String(1_700_000_000_000 + n).padStart(15, '0')}:000000:d`,
    payload: { recordingId: `r${n}`, unitId: 'luke15', kind: 'target', cards: [{ hash, durationMs: 1000, format: 'm4a' }] }
  } as never;
  return { hash, bytes, event };
}
