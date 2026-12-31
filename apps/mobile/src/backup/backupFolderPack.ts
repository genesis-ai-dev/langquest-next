/**
 * Upload a backup folder, on the web app (docs/backups.md): a kept folder, as a phone writes it,
 * packed into one file the Worker and the server's job take as any backup file. Its `header`
 * file first, so the upload's head reads as a file's; then `LQBKPACK`, the list's length and
 * the list, `[name, size]` pairs as JSON; then each file's bytes. Core's `readBackupPackList`
 * reads it, but the web app may not import core's backup entry, so the bytes are written here
 * and test/backupFolderPack.test.ts opens what this writes. Nothing is read: the Blob only names
 * the files, so a folder of gigabytes takes no memory, and the same folder packs to the same
 * bytes, so choosing it again goes on where an upload stopped.
 */

const PACK_MAGIC = 'LQBKPACK';
const HEADER = 'header.bin';
const INDEX = /^index-(\d{1,9})\.bin$/;
const PIECE = /^[0-9a-f]{32}\.bin$/;

/** Where a chosen file sits, below the folder the person chose. */
const dirOf = (f: File) => (f.webkitRelativePath || f.name).split('/').slice(0, -1).join('/');

/**
 * One pack for each backup in what the person chose: each folder holding a header and an index.
 * The two newest indexes go: an update cut off leaves the one before beside its own, and a reader
 * takes the newest that opens. Files that are not the
 * folder's (a backup file saved by hand beside it, what a computer adds) are left out. Empty
 * when no backup is there.
 */
export function packBackupFolders(files: readonly File[]): File[] {
  const byDir = new Map<string, File[]>();
  for (const f of files) byDir.set(dirOf(f), [...(byDir.get(dirOf(f)) ?? []), f]);
  const packs: File[] = [];
  for (const [dir, here] of [...byDir].sort(([a], [b]) => a.localeCompare(b))) {
    const header = here.find((f) => f.name === HEADER);
    const indexes = here.filter((f) => INDEX.test(f.name)).sort((a, b) => indexOf(b) - indexOf(a)).slice(0, 2);
    if (!header || !indexes[0]) continue;
    const pieces = here.filter((f) => PIECE.test(f.name)).sort((a, b) => (a.name < b.name ? -1 : 1));
    const listed = [...indexes, ...pieces];
    const list = new TextEncoder().encode(JSON.stringify(listed.map((f) => [f.name, f.size])));
    const head = new Uint8Array(12 + list.length);
    head.set(Uint8Array.from(PACK_MAGIC, (c) => c.charCodeAt(0)), 0);
    new DataView(head.buffer).setUint32(8, list.length);
    head.set(list, 12);
    const name = `${dir.split('/').pop() || 'backup'}.lqb`;
    packs.push(new File([header, head, ...listed], name, { type: 'application/octet-stream' }));
  }
  return packs;
}

const indexOf = (f: File) => Number(INDEX.exec(f.name)?.[1] ?? -1);
