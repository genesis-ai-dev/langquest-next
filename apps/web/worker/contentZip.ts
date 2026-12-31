/**
 * A zip of files already in the file store, not packed smaller (docs/own-content.md): each one's size and CRC-32 are
 * known, so the Worker only passes the bytes on. Names are UTF-8. No zip64: a request is 2 GB at most, and a zip
 * holds at most ZIP_FILES files, because each is a read of the store and a Worker makes 1,000 of them a request.
 */
export interface ZipFile { path: string; bytes: number; crc32: number; open(): Promise<ReadableStream<Uint8Array>> }

export const ZIP_FILES = 900;
const UTF8 = 0x0800;
/** 1980-01-01, the first day a zip can say: the files' own dates never reached us. */
const DATE = (0 << 9) | (1 << 5) | 1;

const u16 = (v: DataView, at: number, n: number) => v.setUint16(at, n, true);
const u32 = (v: DataView, at: number, n: number) => v.setUint32(at, n >>> 0, true);

function head(f: ZipFile, name: Uint8Array, at: number | null): Uint8Array {
  const size = at === null ? 30 : 46;
  const out = new Uint8Array(size + name.length);
  const v = new DataView(out.buffer);
  u32(v, 0, at === null ? 0x04034b50 : 0x02014b50);
  const o = at === null ? 4 : 6;
  if (at !== null) u16(v, 4, 20);
  u16(v, o, 20); u16(v, o + 2, UTF8); u16(v, o + 8, DATE);
  u32(v, o + 10, f.crc32); u32(v, o + 14, f.bytes); u32(v, o + 18, f.bytes); u16(v, o + 22, name.length);
  if (at !== null) u32(v, 42, at);
  out.set(name, size);
  return out;
}

/** The zip's bytes in order. A file whose stored size is not the one said stops it, so a broken zip never looks whole. */
export async function* zipBytes(files: readonly ZipFile[]): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder();
  const ends: Uint8Array[] = [];
  let at = 0;
  for (const f of files) {
    const name = encoder.encode(f.path);
    ends.push(head(f, name, at));
    const local = head(f, name, null);
    yield local;
    let sent = 0;
    const reader = (await f.open()).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      sent += value.byteLength;
      yield value;
    }
    if (sent !== f.bytes) throw new Error(`zip: ${sent} bytes of ${f.bytes}`);
    at += local.length + f.bytes;
  }
  let size = 0;
  for (const e of ends) { size += e.length; yield e; }
  const last = new Uint8Array(22);
  const v = new DataView(last.buffer);
  u32(v, 0, 0x06054b50); u16(v, 8, ends.length); u16(v, 10, ends.length); u32(v, 12, size); u32(v, 16, at);
  yield last;
}

/** The same as a stream, read as fast as whoever downloads it takes it. */
export function zipStream(files: readonly ZipFile[]): ReadableStream<Uint8Array> {
  const bytes = zipBytes(files);
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      const { done, value } = await bytes.next();
      if (done) c.close(); else c.enqueue(value);
    },
    async cancel() { await bytes.return(undefined); }
  });
}
