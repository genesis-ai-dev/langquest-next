import { newBackupId, newDataKey, wrapForPassword, wrapForServer, type BackupHeader } from '@langquest-next/core/backup';
import { openBackupUpload, planPieces, updateBackupFolder, type BackupFolder, type BackupSeal, type OpenedBackup } from '@langquest-next/sync/backup';
import { backupKeyPair, nodeBackupCrypto, TEST_SCRYPT } from '../../../packages/sync/src/testing/backupCrypto';
import { packBackupFolders } from '../src/backup/backupFolderPack';

/**
 * Upload a backup folder (src/backup/backupFolderPack.ts): the browser packs a kept folder
 * without core's backup entry, so this opens what it packs with the reader the server's job
 * uses (sync `openBackupUpload`, core `readBackupPackList`), and holds the two together.
 */

const crypto = nodeBackupCrypto('folder-pack');
const server = backupKeyPair('server');
const ORG = 'org-1';

async function keptFolder(savedBy: string) {
  const id = newBackupId(crypto);
  const dataKey = newDataKey(crypto);
  const header: BackupHeader = { v: 1, id, orgIds: [ORG], part: 1, server: await wrapForServer(crypto, dataKey, server.key, id), password: await wrapForPassword(crypto, dataKey, 'pw', id, TEST_SCRYPT) };
  const seal: BackupSeal = { crypto, dataKey, header, savedBy, savedAt: 1_700_000_000_000 };
  const files = new Map<string, Uint8Array>();
  const folder: BackupFolder = {
    list: async () => new Map([...files].map(([n, b]) => [n, b.length])),
    create: async (name) => {
      const chunks: Uint8Array[] = [];
      return { write: async (b) => { chunks.push(b.slice()); files.set(name, Buffer.concat(chunks)); }, close: async () => undefined };
    },
    remove: async (name) => { files.delete(name); },
    read: async (name, o, n) => (files.get(name) ?? new Uint8Array(0)).slice(o, o + n)
  };
  const bytes = new Uint8Array(5_000).map((_, i) => (i * 7) & 0xff);
  const hash = Buffer.from(await crypto.sha256(bytes)).toString('hex');
  const recording = { hash, format: 'm4a', orgId: ORG, streamId: 'lang-1', size: bytes.length, read: async (o: number, n: number) => bytes.slice(o, o + n) };
  await updateBackupFolder(seal, await planPieces(seal, [], [recording]), folder);
  await updateBackupFolder(seal, await planPieces(seal, [], [recording]), folder);
  return { id, files };
}

/** Files as a browser gives them for a chosen folder: each with its path below the folder. */
function chosen(dir: string, files: Map<string, Uint8Array>): File[] {
  return [...files].map(([name, b]) => {
    const f = new File([b], name);
    Object.defineProperty(f, 'webkitRelativePath', { value: `${dir}/${name}` });
    return f;
  });
}

const readable = (b: Uint8Array) => ({ size: b.length, read: async (o: number, n: number) => b.slice(o, o + n) });

describe('a kept folder packed in the browser', () => {
  it('opens in the server\'s reader, by the newest index, one pack for each backup on the stick', async () => {
    const mine = await keptFolder('me');
    const theirs = await keptFolder('sam');
    const stray = new File([new Uint8Array(4)], '.DS_Store');
    Object.defineProperty(stray, 'webkitRelativePath', { value: 'stick/Ana/.DS_Store' });
    const packs = packBackupFolders([...chosen('stick/Ana', mine.files), stray, ...chosen('stick/Sam', theirs.files)]);
    expect(packs.map((p) => p.name)).toEqual(['Ana.lqb', 'Sam.lqb']);

    const opened = await openBackupUpload(readable(new Uint8Array(await packs[0]!.arrayBuffer())), crypto, { secrets: [server.secret] }) as OpenedBackup;
    expect(opened.header.id).toBe(mine.id);
    expect(opened.index.seq).toBe(2);
    expect(opened.index.pieces).toHaveLength(1);
    let got = 0;
    expect(await opened.file(opened.index.pieces[0]!, async (plain) => { got += plain.length; })).toBe(true);
    expect(got).toBe(5_000);
    expect(await openBackupUpload(readable(new Uint8Array(await packs[1]!.arrayBuffer())), crypto, { password: 'pw' })).toMatchObject({ header: { id: theirs.id } });
  });

  it('takes the index before the newest too, which is the one that opens when an update was cut off', async () => {
    const mine = await keptFolder('me');
    mine.files.set('index-3.bin', mine.files.get('index-2.bin')!.subarray(0, 40));
    const [pack] = packBackupFolders(chosen('Ana', mine.files));
    expect(await openBackupUpload(readable(new Uint8Array(await pack!.arrayBuffer())), crypto, { password: 'pw' })).toMatchObject({ index: { seq: 2 } });
  });

  it('packs the same folder to the same bytes, and finds no backup in a folder without a header', async () => {
    const mine = await keptFolder('me');
    const a = new Uint8Array(await packBackupFolders(chosen('Ana', mine.files))[0]!.arrayBuffer());
    const b = new Uint8Array(await packBackupFolders(chosen('Ana', mine.files).reverse())[0]!.arrayBuffer());
    expect(Buffer.compare(a, b)).toBe(0);
    mine.files.delete('header.bin');
    expect(packBackupFolders(chosen('Ana', mine.files))).toEqual([]);
  });
});
