/**
 * A request's body read up to a size, for the doors anyone can knock on
 * (LAN-460). `request.text()` holds the whole body before a caller can
 * measure it, and Cloudflare lets a body of 100 MB through to a Worker whose
 * isolate has 128 MB for every request it serves at once. Reading stops at
 * `max` bytes, with Content-Length or without it (a chunked body has none).
 */
export async function textUpTo(request: Request, max: number): Promise<string | null> {
  const bytes = await bytesUpTo(request, max);
  // As request.text() decodes: UTF-8, a leading BOM dropped, bad bytes replaced.
  return bytes && new TextDecoder().decode(bytes);
}

/** The body's bytes, read as `textUpTo` reads them: null past `max`, with no more than one piece over it taken. */
export async function bytesUpTo(request: Request, max: number): Promise<Uint8Array | null> {
  const length = Number(request.headers.get('content-length') ?? NaN);
  if (Number.isFinite(length) && length > max) {
    await request.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}
