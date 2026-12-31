import { sha256Hex } from './agent/tokens';

/** What the poke route needs from the Worker: the shared secret, and the wake of one organization's object. */
export interface PokeDeps {
  /** WEBHOOK_POKE_SECRET; with none set, every call is refused. */
  secret: string | undefined;
  /** Wakes the organization's object after the answer (ctx.waitUntil around webhookPoke). */
  wake: (orgId: string) => void;
}

/** Compared by digest, so the time taken says nothing about the secret. */
async function sameSecret(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256Hex(given), sha256Hex(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * `POST /api/internal/poke`: the database says an organization's log moved
 * (decisions.md 101), and its object looks a few seconds later. Only a call
 * with the shared secret wakes anything.
 */
export async function handlePoke(request: Request, deps: PokeDeps): Promise<Response> {
  if (!deps.secret || !(await sameSecret(request.headers.get('x-poke-secret') ?? '', deps.secret))) return new Response(null, { status: 401 });
  const orgId = ((await request.json().catch(() => null)) as { orgId?: unknown } | null)?.orgId;
  if (typeof orgId !== 'string' || !orgId) return new Response(null, { status: 400 });
  deps.wake(orgId);
  return new Response(null, { status: 202 });
}
