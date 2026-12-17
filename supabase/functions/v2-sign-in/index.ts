import { headers, reply, serviceClient, signInAs } from '../_shared/session.ts';
import { jsonUpTo } from '../_shared/requestBody.ts';

/**
 * Sign in with a LangQuest v2 account (docs/v2-import.md section 3). The
 * app calls this when this app does not know the email and password typed
 * on Sign In. v2 checks them once, through its own sign-in, as the old app
 * would; the session v2 hands back is signed out again at once, and nothing
 * else in v2 is touched. Then this app makes the account with the v2 id,
 * so everything the import brought over in that person's name is already
 * theirs, with the same email and password, and signs the phone in.
 *
 * An email this app already has under another id is not taken over: that
 * person signs in with their own password here, and brings their v2 work
 * from Settings.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The words the app already shows for a wrong email or password. */
const WRONG = { error: 'Invalid login credentials', code: 'invalid_credentials' };
const BUSY = { error: 'Unable to sign in right now. Please retry.', code: 'unavailable' };
const UNREACHABLE = { error: 'LangQuest could not be reached. Please retry.', code: 'unavailable' };

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  const v2Url = Deno.env.get('V2_SUPABASE_URL');
  const v2Key = Deno.env.get('V2_SUPABASE_ANON_KEY');
  // Only production reaches v2. Elsewhere there is no v2 account to find, so Sign In says what it would have said
  // without asking: the email or password is wrong (v2SignIn.ts reads this code).
  if (!v2Url || !v2Key) return reply({ error: 'Signing in with a LangQuest account is not set up here.', code: 'v2_not_set_up' }, 503);

  let email: unknown, password: unknown;
  try { ({ email, password } = await jsonUpTo(request)); } catch { return reply({ error: 'Invalid request' }, 400); }
  if (typeof email !== 'string' || !EMAIL.test(email.trim()) || typeof password !== 'string' || password.length < 1 || password.length > 200) {
    return reply(WRONG, 400);
  }
  const address = email.trim().toLowerCase();
  const service = serviceClient();
  // Counted before v2 is asked: per email, per caller's address, and overall (20261016070000_v2_sign_in_limits.sql).
  const stopped = await service.rpc('v2_import_sign_in_begin', { p_email: address, p_ip: callerAddress(request) });
  if (stopped.error) return reply(BUSY, 503);
  if (stopped.data === 'email') return reply({ error: 'Too many tries with this email. Wait an hour.', code: 'over_request_rate_limit' }, 429);
  if (stopped.data) return reply({ error: 'Too many tries just now. Wait a while and retry.', code: 'over_request_rate_limit' }, 429);

  // v2's own answer to these credentials.
  let v2: { access_token?: string; user?: { id?: string; email?: string; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown> } };
  try {
    const res = await fetch(`${v2Url}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { apikey: v2Key, 'content-type': 'application/json' }, body: JSON.stringify({ email: address, password })
    });
    if (res.status === 400 || res.status === 401) return reply(WRONG, 400);
    if (!res.ok) return reply(UNREACHABLE, 503);
    v2 = await res.json();
    await service.rpc('v2_import_sign_in_passed', { p_email: address });
  } catch {
    return reply(UNREACHABLE, 503);
  }
  const v2Id = v2.user?.id;
  const valid = !!v2Id && UUID.test(v2Id) && !!v2.user?.email_confirmed_at;
  // Their projects, read as them, while v2 still has them signed in.
  const projects = valid && v2.access_token ? await projectsOf(v2Url, v2Key, v2.access_token, v2Id!) : [];
  if (v2.access_token) {
    // Leave no v2 session behind: the person signed in here, not there.
    void fetch(`${v2Url}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: v2Key, authorization: `Bearer ${v2.access_token}` } }).catch(() => {});
  }
  if (!valid) return reply(WRONG, 400);

  const existing = await service.auth.admin.getUserById(v2Id);
  if (existing.data.user) {
    // Already brought over: its password here is its own now.
    return reply({ error: 'This account has already moved here. Use the password you set here.', code: 'v2_already_here' }, 409);
  }
  const made = await service.auth.admin.createUser({
    id: v2Id, email: address, password, email_confirm: true,
    user_metadata: { has_password: true, from_v2: true }
  });
  if (made.error) {
    if (/already|exists|registered/i.test(made.error.message)) {
      return reply({ error: 'You already have an account here with this email. Sign in with the password you use here.', code: 'v2_same_email' }, 409);
    }
    return reply(BUSY, 503);
  }
  // A name for someone the import has not named yet; one already there is theirs.
  // Not an email address, which some v2 usernames are: names are shown to others.
  const username = typeof v2.user.user_metadata?.['username'] === 'string' ? (v2.user.user_metadata['username'] as string).trim().slice(0, 100) : '';
  const name = username.includes('@') ? '' : username;
  if (name) await service.from('profiles').upsert({ id: v2Id, display_name: name }, { onConflict: 'id', ignoreDuplicates: true });
  // What Welcome back checks for: which of these have come over (v2_welcome).
  await service.rpc('v2_import_arrived', { p_profile: v2Id, p_projects: projects });
  try {
    return reply({ session: await signInAs(service, address), fromV2: true });
  } catch {
    return reply(BUSY, 503);
  }
});

/** Who is asking, as the platform's proxy saw them: Cloudflare's header, else the first forwarded address. */
function callerAddress(request: Request): string | null {
  const ip = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0];
  return ip?.trim().slice(0, 64) || null;
}

/**
 * The projects someone belongs to in v2, [{ id, name }], as v2 lists them to
 * that person. Best effort: without them Welcome back only shows what has
 * already arrived, so a slow or failed read never holds up signing in.
 */
async function projectsOf(url: string, key: string, token: string, id: string): Promise<{ id: string; name: string }[]> {
  const get = async <T>(path: string): Promise<T[]> => {
    const res = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: key, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
    return res.ok ? (await res.json()) as T[] : [];
  };
  try {
    const links = await get<{ project_id: string }>(`profile_project_link?select=project_id&profile_id=eq.${id}&active=eq.true&limit=200`);
    const ids = [...new Set(links.map((l) => l.project_id).filter((p) => UUID.test(p)))];
    if (!ids.length) return [];
    const rows = await get<{ id: string; name: string | null }>(`project?select=id,name&active=eq.true&id=in.(${ids.join(',')})&order=name`);
    return rows.map((r) => ({ id: r.id, name: (r.name ?? '').trim().slice(0, 200) }));
  } catch {
    return [];
  }
}
