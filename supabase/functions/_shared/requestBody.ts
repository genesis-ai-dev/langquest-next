/**
 * A function's JSON body, read up to a size: the signed-out ones (LAN-460:
 * joining, a reset, a helper's code, a v2 sign-in) and the signed-in ones
 * (LAN-589: an invite email, a changed email, a blue check's code), since a
 * free account is all those ask for. Each sends a few short fields, but
 * `request.json()` holds a body of any size before it parses it, and a
 * function has 256 MB. Reading stops at `max` bytes, with Content-Length or
 * without it (a chunked body has none). The Worker has the same reader
 * (apps/web/worker/requestBody.ts): the two runtimes share no module.
 */

/** The largest body these functions take: a password, an email or a token and an id, with room to spare. */
export const JSON_BODY_MAX = 16 * 1024;

export async function textUpTo(request: Request, max: number): Promise<string | null> {
  const length = Number(request.headers.get('content-length') ?? NaN);
  if (Number.isFinite(length) && length > max) {
    await request.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!request.body) return '';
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
  return new TextDecoder().decode(bytes);
}

/**
 * The body as `request.json()` gives it, or a throw: on JSON that does not
 * parse, as before, and on a body over `max` bytes. Each function answers
 * both with its "Invalid request".
 */
// deno-lint-ignore no-explicit-any
export async function jsonUpTo(request: Request, max = JSON_BODY_MAX): Promise<any> {
  const text = await textUpTo(request, max);
  if (text === null) throw new RangeError(`The body is over ${max} bytes.`);
  return JSON.parse(text);
}
