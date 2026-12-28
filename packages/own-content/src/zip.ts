/**
 * Reading the files of a zip archive held in memory: a Word or Excel file is
 * one, organizations send folders as one, and eBible.org gives each Bible as
 * one (server/ebibleBibles.ts). The directory at its end names each file, how
 * it is packed (stored, or deflated) and where it starts; a file is inflated
 * only when asked for, with the platform's own `DecompressionStream`
 * (browsers, Workers and Node have it). No zip64: nothing here is past 4 GB.
 */

/** One file in an archive, as its directory names it. */
interface ZipEntry { name: string; method: number; compressed: number; size: number; offset: number }

const u16 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8);
const u32 = (b: Uint8Array, at: number) => (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16)) + b[at + 3]! * 0x1000000;

/** The archive's files, as its central directory lists them. Throws for bytes that are not a zip archive. */
export function zipEntries(bytes: Uint8Array): ZipEntry[] {
  // The end record is the last 22 bytes, or more when the archive has a comment (at most 65,535 bytes).
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (u32(bytes, i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('not a zip archive');
  const count = u16(bytes, end + 10);
  let at = u32(bytes, end + 16);
  const names = new TextDecoder();
  const out: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (u32(bytes, at) !== 0x02014b50) throw new Error('a zip archive whose directory is broken');
    const nameLength = u16(bytes, at + 28), extra = u16(bytes, at + 30), comment = u16(bytes, at + 32);
    out.push({
      name: names.decode(bytes.subarray(at + 46, at + 46 + nameLength)),
      method: u16(bytes, at + 10), compressed: u32(bytes, at + 20), size: u32(bytes, at + 24), offset: u32(bytes, at + 42)
    });
    at += 46 + nameLength + extra + comment;
  }
  return out;
}

/** One file's bytes, inflated when it was deflated. Throws for a way of packing other than these two. */
export async function zipFile(bytes: Uint8Array<ArrayBuffer>, e: ZipEntry): Promise<Uint8Array> {
  if (u32(bytes, e.offset) !== 0x04034b50) throw new Error(`${e.name}: no file where the directory says`);
  const start = e.offset + 30 + u16(bytes, e.offset + 26) + u16(bytes, e.offset + 28);
  const packed = bytes.subarray(start, start + e.compressed);
  if (e.method === 0) return packed;
  if (e.method !== 8) throw new Error(`${e.name}: packed in a way this reader does not know (${e.method})`);
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
