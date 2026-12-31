// A phone's cut (wavCut.ts) on a phone that filled while recording: the files are in memory, with only so much room.
import { randomUUID } from 'node:crypto';
import { wavHeader } from '../src/audio/wavModel';

const disk = vi.hoisted(() => ({ files: new Map<string, Uint8Array>(), room: Infinity, makesNoFile: false }));
vi.mock('expo-crypto', () => ({ randomUUID: () => randomUUID() }));
vi.mock('expo-file-system', () => {
  class Directory {
    exists = true;
    uri: string;
    constructor(...parts: string[]) { this.uri = parts.join('/'); }
  }
  class File {
    uri: string;
    constructor(...parts: (string | Directory)[]) { this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/'); }
    get size() { return disk.files.get(this.uri)?.length ?? 0; }
    get exists() { return disk.files.has(this.uri); }
    // An iPhone with no room makes no file and does not say so.
    create() { if (!disk.makesNoFile) disk.files.set(this.uri, new Uint8Array()); }
    delete() { disk.files.delete(this.uri); }
    open() {
      const uri = this.uri;
      return {
        offset: 0,
        readBytesSync(n: number) { const b = disk.files.get(uri)!.slice(this.offset, this.offset + n); this.offset += b.length; return b; },
        writeBytesSync(b: Uint8Array) {
          if (b.length > disk.room) throw new Error('write failed: ENOSPC (No space left on device)');
          disk.room -= b.length;
          disk.files.set(uri, new Uint8Array([...disk.files.get(uri)!, ...b]));
        },
        close() {}
      };
    }
  }
  return { Directory, File, FileMode: { ReadOnly: 'r', WriteOnly: 'w' }, Paths: { document: 'file:///doc' } };
});

const CHUNK = 'file:///doc/recording-staging/chunk.wav';
const MONO = { rate: 1000, channels: 1, bits: 16 };

/** A chunk with a second of sound in it, its header never finished. */
beforeEach(() => {
  disk.files.clear();
  disk.room = Infinity;
  disk.makesNoFile = false;
  disk.files.set(CHUNK, new Uint8Array([...wavHeader(0, MONO), ...new Uint8Array(2000).fill(7)]));
});

describe('cutting a part from a chunk that a full phone cut short', () => {
  it('gives what the file holds of it', async () => {
    const { cutWav } = await import('../src/audio/wavCut');
    const uri = await cutWav(CHUNK, 500, 3000);
    expect(disk.files.get(uri)).toHaveLength(44 + 1000);
  });

  it('refuses a part that is not in the file, and makes no empty one', async () => {
    const { cutWav } = await import('../src/audio/wavCut');
    await expect(cutWav(CHUNK, 1000, 3000)).rejects.toThrow('nothing of the part');
    expect([...disk.files.keys()]).toEqual([CHUNK]);
  });

  it('leaves no half a copy when the phone has no room for it', async () => {
    const { cutWav } = await import('../src/audio/wavCut');
    disk.room = 100;
    await expect(cutWav(CHUNK, 0, 1000)).rejects.toThrow('ENOSPC');
    expect([...disk.files.keys()]).toEqual([CHUNK]);
  });

  it('says that the phone is full when the file for the part was not made', async () => {
    const { cutWav } = await import('../src/audio/wavCut');
    const { recorderFaultCode } = await import('../src/diagnostics/recorderFaultModel');
    disk.makesNoFile = true;
    const failed = await cutWav(CHUNK, 0, 1000).catch((e: unknown) => e);
    expect(recorderFaultCode(failed)).toBe('nospace');
  });
});
