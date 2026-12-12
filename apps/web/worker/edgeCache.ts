import type { ResponseCache } from './bible';

/**
 * Answers that are the same for everyone, kept at the data centre they were
 * asked in (`caches.default`) for as long as their own cache-control says.
 * Saying `public` is not enough: Cloudflare keeps nothing a Worker answers
 * unless the Worker puts it there, so each phone's question went on to the
 * database or R2.
 */
export interface Edge {
  cache: ResponseCache;
  waitUntil: (p: Promise<unknown>) => void;
}

const ROOT = 'https://edge-cache.langquest.internal/v1/';

/**
 * The kept answer named `name`, or `make`'s. `name` must hold everything the
 * answer depends on (its language, above all): a name shared by two answers
 * gives one person the other's. Only a 200 that says it is public is kept,
 * so a failure, or a page that could not read its list, must not say so.
 */
export async function edgeCached(name: string, edge: Edge | null, make: () => Promise<Response>): Promise<Response> {
  if (!edge) return make();
  const key = new Request(ROOT + name);
  const kept = await edge.cache.match(key).catch(() => undefined);
  if (kept) return new Response(kept.body, kept);
  const made = await make();
  if (made.status === 200 && /\bpublic\b/.test(made.headers.get('cache-control') ?? '')) {
    edge.waitUntil(edge.cache.put(key, made.clone()).catch(() => undefined));
  }
  return made;
}
