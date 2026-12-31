// Files and folders from the computer, picked or dropped, as the reader
// (packages/own-content) takes them: nothing is read until it is asked for.
// Web only: the page that uses this shows on a computer alone.
import type { GivenFile } from '@langquest-next/own-content';

type Picked = File & { webkitRelativePath?: string };

const given = (file: Picked, path?: string): GivenFile => ({
  path: path ?? (file.webkitRelativePath || file.name), bytes: file.size, blob: file, read: async () => new Uint8Array(await file.arrayBuffer())
});

/** Ask the browser for files, or for a whole folder. None when the person closes the picker. */
export function pickFiles(folder: boolean): Promise<GivenFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (folder) (input as HTMLInputElement & { webkitdirectory: boolean }).webkitdirectory = true;
    input.onchange = () => resolve([...(input.files ?? [])].map((f) => given(f)));
    input.oncancel = () => resolve([]);
    input.click();
  });
}

interface Entry { isFile: boolean; name: string; file?: (ok: (f: File) => void, no: (e: unknown) => void) => void; createReader?: () => { readEntries: (ok: (e: Entry[]) => void, no: (e: unknown) => void) => void } }

async function filesUnder(e: Entry, dir: string): Promise<GivenFile[]> {
  const path = dir ? `${dir}/${e.name}` : e.name;
  if (e.isFile) return [given(await new Promise<File>((ok, no) => e.file!(ok, no)), path)];
  const reader = e.createReader!();
  const out: GivenFile[] = [];
  // A browser hands over a folder a hundred names at a time, and none at its end.
  for (;;) {
    const some = await new Promise<Entry[]>((ok, no) => reader.readEntries(ok, no));
    if (!some.length) return out;
    for (const x of some) out.push(...await filesUnder(x, path));
  }
}

/** What was dropped on the page, folders with all that is in them. */
export async function droppedFiles(data: DataTransfer): Promise<GivenFile[]> {
  // The entries are gone once the event ends, so all are taken before the first wait.
  const entries = [...data.items].flatMap((i) => { const e = (i as unknown as { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.(); return e ? [e] : []; });
  const files = [...data.files];
  if (!entries.length) return files.map((f) => given(f));
  return (await Promise.all(entries.map((e) => filesUnder(e, '')))).flat();
}

/** Save words as a file on the computer. */
export function saveAsFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Can this browser draw the picture? A phone's copy is made from it when it is published (guides/files.ts). */
export async function drawable(bytes: Uint8Array<ArrayBuffer>): Promise<boolean> {
  try { (await createImageBitmap(new Blob([bytes]))).close(); return true; } catch { return false; }
}
