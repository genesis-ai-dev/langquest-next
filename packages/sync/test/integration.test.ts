import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  CLIENT_PROTOCOL_VERSION, derivePassage, deriveUploadWork, isStored, languageLines, LINES_VERSION, ORG_STREAM, PART_OF_KIND, putEntry, REDUCER_VERSION, SEED_ROLES, withOwnParts,
  type LanguageState, type OrgState, type Scope
} from '@langquest-next/core';
import { PART_KINDS, SnapshotRows, SPLIT_MAPS } from '../src/keptLanguage';
import { keptRowsOf } from '../src/serverCut';
import { stateSplitter } from '../src/stateSplit';
import type { KeptRecord, SnapshotRowsPage } from '../src/types';
import { MemoryStore } from '../src/memoryStore';
import { runSnapshotWorker } from '../src/snapshotWorker';
import { runProjections } from '../../../server/projectionWorker';
import { runBlobReconciler } from '../src/blobReconciler';
import type { BlobFiles } from '../src/workerBlobs';
import { BadDigest, handleBlobs, type BlobBucket, type BlobDeps } from '../../../apps/web/worker/blobs';
import { SupabaseTransport } from '../src/supabaseTransport';
import { SyncClient } from '../src/syncClient';
import { ORG_MATERIALIZER } from '../src/orgSession';

/**
 * Runs against the local Supabase started by `npm run db:start`. Skipped when
 * it is not reachable so `npm test` stays green without Docker. Not under
 * `npm run test:integration` (the CI server job, `npm run guardrails -- --all`),
 * which sets REQUIRE_STACK=1: there a stack that does not answer fails the run,
 * where a skip would pass it with no test run.
 */
const URL = process.env['SUPABASE_URL'] ?? 'http://127.0.0.1:54421';
const ANON = process.env['SUPABASE_ANON_KEY'] ?? '';
const SERVICE = process.env['SUPABASE_SERVICE_ROLE_KEY'] ?? '';
const REQUIRED = process.env['REQUIRE_STACK'] === '1';

/** Whether auth answers; when the stack is required, a busy runner gets about 20 s before that counts as no. */
async function reachable(): Promise<boolean> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${URL}/auth/v1/health`, { signal: AbortSignal.timeout(1500) });
      if (res.ok) return true;
    } catch {
      // not answering yet
    }
    if (!REQUIRED || attempt >= 10) return false;
    await new Promise((r) => setTimeout(r, 500)); // sleep: between health checks; nothing to wait on
  }
}

async function signUp(email: string): Promise<{ sb: SupabaseClient; userId: string }> {
  const sb = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signUp({ email, password: 'password-123' });
  if (error || !data.user || !data.session) throw new Error(`signUp failed: ${error?.message}`);
  return { sb, userId: data.user.id };
}

function orgClient(orgId: string, user: { sb: SupabaseClient; userId: string }, deviceId: string): SyncClient<OrgState> {
  return new SyncClient<OrgState>({
    materializer: ORG_MATERIALIZER, orgId, streamId: ORG_STREAM, actorId: user.userId, deviceId,
    store: new MemoryStore(), transport: new SupabaseTransport(user.sb)
  });
}

function languageClient(orgId: string, languageId: string, user: { sb: SupabaseClient; userId: string }, deviceId: string, store = new MemoryStore()): SyncClient {
  return new SyncClient({ orgId, streamId: languageId, actorId: user.userId, deviceId, store, transport: new SupabaseTransport(user.sb) });
}

/**
 * A fresh organization per test: its creator bootstraps the organization
 * stream (an organization that already has members refuses a stranger's
 * bootstrap) and lists the language, which its stream needs before it
 * accepts anything.
 */
async function newOrg(lead: { sb: SupabaseClient; userId: string }, orgId: string, languageId: string): Promise<SyncClient<OrgState>> {
  const org = orgClient(orgId, lead, 'dA');
  await org.load();
  await org.append('v1.OrgCreated', { name: orgId });
  for (const r of SEED_ROLES) await org.append('v1.RoleDefined', { roleId: r.roleId, name: r.name, privileges: r.privileges });
  await org.append('v1.MemberAdded', { profileId: lead.userId, roleId: 'org_admin', scope: { level: 'org' } });
  await org.append('v1.LanguageAdded', { languageId, name: 'Luke', code: 'din', sourceCode: 'eng' });
  const r = await org.sync();
  expect(r.rejected).toBe(0);
  expect(r.pushed).toBe(SEED_ROLES.length + 3);
  return org;
}

const sha256 = async (bytes: Uint8Array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))).map((b) => b.toString(16).padStart(2, '0')).join('');

/** R2 in memory: the files the reconciler sees, and (`asBucket`) the bucket the Worker writes, which refuses bytes that do not hash to their name. */
class MemoryFiles implements BlobFiles {
  readonly objects = new Map<string, Uint8Array>();
  async list(prefix: string) {
    return [...this.objects].filter(([k]) => k.startsWith(prefix)).map(([key, b]) => ({ key, size: b.byteLength }));
  }
  async get(key: string) {
    const bytes = this.objects.get(key);
    if (!bytes) throw new Error(`no ${key}`);
    return bytes;
  }
  async put(key: string, bytes: Uint8Array) { this.objects.set(key, bytes); }
  async remove(key: string) { this.objects.delete(key); }
  asBucket(): BlobBucket {
    return {
      get: async (key) => {
        const bytes = this.objects.get(key);
        return bytes ? { size: bytes.byteLength, body: new Response(bytes as BodyInit).body! } : null;
      },
      head: async (key) => (this.objects.has(key) ? { size: this.objects.get(key)!.byteLength } : null),
      put: async (key, body, _length, hash) => {
        const bytes = body instanceof Uint8Array ? body : new Uint8Array(await new Response(body).arrayBuffer());
        if ((await sha256(bytes)) !== hash) throw new BadDigest('did not match what we received');
        this.objects.set(key, bytes);
        return { size: bytes.byteLength };
      },
      delete: async (key) => { this.objects.delete(key); },
      list: async (prefix) => ({ objects: await this.list(prefix) })
    };
  }
}

/** The Worker's blob routes (apps/web/worker/blobs.ts) against the local database. */
function blobWorker(files: MemoryFiles): BlobDeps {
  const service = createClient(URL, SERVICE, { auth: { persistSession: false } });
  return {
    bucket: files.asBucket(),
    serviceKey: SERVICE,
    profileOf: async (token) => (await service.auth.getUser(token)).data.user?.id ?? null,
    mayUse: async (key, profileId, write) => {
      const { data, error } = await service.rpc('blob_access', { p_name: key, p_profile: profileId, p_write: write });
      if (error) throw new Error(error.message);
      return data === true;
    },
    record: async (orgId, streamId, hash, size) => {
      const { error } = await service.rpc('record_blob', { p_org: orgId, p_stream: streamId, p_hash: hash, p_size: size });
      if (error) throw new Error(error.message);
    }
  };
}

async function putAs(worker: BlobDeps, user: { sb: SupabaseClient }, key: string, bytes: Uint8Array): Promise<number> {
  const token = (await user.sb.auth.getSession()).data.session!.access_token;
  const res = await handleBlobs(new Request(`http://worker.test/api/blobs/${key}`, {
    method: 'PUT', body: bytes as BodyInit, headers: { authorization: `Bearer ${token}`, 'content-length': String(bytes.byteLength) }
  }), worker);
  return res.status;
}

const up = ANON ? await reachable() : false;
if (REQUIRED && !up) {
  throw new Error(ANON
    ? `REQUIRE_STACK=1, and the local Supabase at ${URL} did not answer /auth/v1/health: start it with npm run db:start`
    : 'REQUIRE_STACK=1, and SUPABASE_ANON_KEY is not set: run through node scripts/with-local-keys.mjs (npm run test:integration does)');
}

/** The lead invites someone, and they redeem it as themselves: nobody is added without joining (decisions.md 75). */
async function joinByInvite(lead: { sb: SupabaseClient }, who: { sb: SupabaseClient }, orgId: string, roleId: string, scope: Scope) {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const issued = await lead.sb.rpc('issue_invite_v3', {
    p_org: orgId, p_invite_id: crypto.randomUUID(), p_token_hash: hash, p_role_id: roleId, p_scope: scope,
    p_expires_at: new Date(Date.now() + 86_400_000).toISOString(), p_label: null, p_max_uses: 1
  });
  if (issued.error) throw new Error(`invite: ${issued.error.message}`);
  const redeemed = await who.sb.rpc('redeem_invite_v2', { p_token: token });
  if (redeemed.error) throw new Error(`join: ${redeemed.error.message}`);
}

describe.skipIf(!up)('integration: two real users against local Supabase', () => {
  it('owner bootstraps, translator records, owner reviews, both converge', async () => {
    const stamp = Date.now();
    const lead = await signUp(`lead-${stamp}@example.test`);
    const trans = await signUp(`t1-${stamp}@example.test`);
    const orgId = `org-${stamp}`;
    const languageId = `lang-${stamp}`;
    const org = await newOrg(lead, orgId, languageId);
    const inLanguage: Scope = { level: 'language', languageId };
    // The lead may not add someone who never joined; the translator joins by invite.
    await org.append('v1.MemberAdded', { profileId: trans.userId, roleId: 'translator', scope: inLanguage });
    expect((await org.sync()).rejected).toBe(1);
    await joinByInvite(lead, trans, orgId, 'translator', inLanguage);
    await org.sync();

    const a = languageClient(orgId, languageId, lead, 'dA');
    const b = languageClient(orgId, languageId, trans, 'dB');
    await a.load();
    await b.load();
    await a.append('v1.UnitAdded', { unitId: 'u1', parentUnitId: null, kind: 'passage', label: 'Luke 1', order: 'a' });
    await a.append('v1.FlowSelected', { flowId: 'custom' });
    await a.append('v1.FlowStepSet', { stepId: 'custom/community', order: 's00', kindIds: ['community'], checkpoint: false });
    const r1 = await a.sync();
    expect(r1.rejected).toBe(0);
    expect(r1.pushed).toBe(3);

    // The translator's language-scope membership lets them read the language.
    await b.sync();
    expect(b.getState().units['u1']?.label).toBe('Luke 1');

    await b.append('v1.TakeComposed', { takeId: 'take1', unitId: 'u1', cardHashes: ['c1'], parentTakeId: null });
    // Translator tries something outside their role: kept locally, rejected by server.
    await b.append('v1.TemplateSelected', { itemId: 'tpl', docHash: 'a'.repeat(64), unitPrefix: 'tpl' });
    const r2 = await b.sync();
    expect(r2.pushed).toBe(1);
    expect(r2.rejected).toBe(1);
    expect(b.getState().template).toBeNull();

    // A language-scope translator may not grant roles in the organization stream either.
    const orgB = orgClient(orgId, trans, 'dB');
    await orgB.load();
    await orgB.append('v1.MemberAdded', { profileId: trans.userId, roleId: 'org_admin', scope: { level: 'org' } });
    expect((await orgB.sync()).rejected).toBe(1);

    await b.append('v1.TakeSubmitted', { takeId: 'take1' });
    await b.sync();
    await a.sync();
    expect(a.getState().takes['take1']).toBeDefined();
    await a.append('v1.ReviewRecorded', { reviewId: 'rv1', takeId: 'take1', kindId: 'community', outcome: 'looks_good', via: 'app' });
    await a.sync();
    await b.sync();

    expect(derivePassage(a.getState(), 'u1').done).toBe(true);
    expect(derivePassage(b.getState(), 'u1').done).toBe(true);
  });

  it('a lost phone signed out from a new phone can no longer read or add work with its last sign-in', async () => {
    // Why: LAN-442. A translator loses a phone, signs in on a new one and
    // ends the other sign-ins (what the sign-in code does for a lost phone).
    // Supabase Auth deletes the old sessions, but the old phone's access token
    // stays valid for up to an hour, and the database checked only the token.
    // The thief's sync must neither pull the team's new work nor add any.
    const stamp = Date.now();
    const lead = await signUp(`lost-lead-${stamp}@example.test`);
    const email = `lost-t-${stamp}@example.test`;
    const lostPhone = await signUp(email);
    const orgId = `org-lost-${stamp}`;
    const languageId = `lang-lost-${stamp}`;
    await newOrg(lead, orgId, languageId);
    const inLanguage: Scope = { level: 'language', languageId };
    await joinByInvite(lead, lostPhone, orgId, 'translator', inLanguage);
    const leadPhone = languageClient(orgId, languageId, lead, 'dLead');
    await leadPhone.load();
    await leadPhone.append('v1.UnitAdded', { unitId: 'u1', parentUnitId: null, kind: 'passage', label: 'Luke 1', order: 'a' });
    expect((await leadPhone.sync()).pushed).toBe(1);
    const thief = languageClient(orgId, languageId, lostPhone, 'dLost');
    await thief.load();
    await thief.sync();
    expect(thief.getState().units['u1']?.label).toBe('Luke 1');
    const oldToken = (await lostPhone.sb.auth.getSession()).data.session!.access_token;

    // The translator signs in on a new phone and ends every other sign-in.
    const newPhone = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    expect((await newPhone.auth.signInWithPassword({ email, password: 'password-123' })).error).toBeNull();
    expect((await newPhone.auth.signOut({ scope: 'others' })).error).toBeNull();

    // The team goes on working; the thief syncs the lost phone.
    await leadPhone.append('v1.UnitAdded', { unitId: 'u2', parentUnitId: null, kind: 'passage', label: 'Luke 2', order: 'b' });
    expect((await leadPhone.sync()).pushed).toBe(1);
    await thief.append('v1.TakeComposed', { takeId: 'stolen', unitId: 'u1', cardHashes: ['c1'], parentTakeId: null });
    const r = await thief.sync();
    expect(r.pushed).toBe(0);
    expect(thief.getState().units['u2']).toBeUndefined();
    // Outside the app too: the old token reads nothing.
    const raw = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${oldToken}` } } });
    const pulled = await raw.rpc('pull_events', { p_org_id: orgId, p_stream_id: languageId, p_after: 0, p_limit: 100, p_client_version: CLIENT_PROTOCOL_VERSION });
    expect(pulled.error?.code).toBe('LQ002');
    expect(pulled.data).toBeNull();
    // The team's copy holds no work from the lost phone.
    await leadPhone.sync();
    expect(leadPhone.getState().takes['stolen']).toBeUndefined();
  });

  it('a language stream accepts nothing until the organization lists the language', async () => {
    // Why: rule 2 of docs/streams-and-languages.md. A language's identity
    // has one home, the organization stream; there is no bootstrap rule for
    // an empty language stream any more.
    const stamp = Date.now();
    const lead = await signUp(`unlisted-${stamp}@example.test`);
    const orgId = `org-u-${stamp}`;
    await newOrg(lead, orgId, `lang-${stamp}`);
    const c = languageClient(orgId, `unlisted-${stamp}`, lead, 'dA');
    await c.load();
    await c.append('v1.UnitAdded', { unitId: 'u1', parentUnitId: null, kind: 'passage', label: 'P', order: 'a' });
    const r = await c.sync();
    expect(r.pushed).toBe(0);
    expect(r.rejected === 1 || r.refused !== null).toBe(true);
  });

  it('the snapshot worker folds every language stream and a new device cold-starts from it', async () => {
    // Why: gate 4. Cold start must be snapshot plus tail, produced by the
    // same reducer the phone runs, written by the service role only.
    const stamp = Date.now();
    const lead = await signUp(`snap-${stamp}@example.test`);
    const orgId = `org-s-${stamp}`;
    const languageId = `ls-${stamp}`;
    await newOrg(lead, orgId, languageId);
    const a = languageClient(orgId, languageId, lead, 'dA');
    await a.load();
    for (let i = 0; i < 5; i++) {
      await a.append('v1.UnitAdded', { unitId: `u${i}`, parentUnitId: null, kind: 'passage', label: `P${i}`, order: `a${i}` });
    }
    await a.sync();

    const service = createClient(URL, SERVICE, { auth: { persistSession: false } });
    const done = await runSnapshotWorker(service);
    expect(done.find((d) => d.streamId === languageId)?.serverSeq).toBe(5);
    // The organization stream is small and never snapshotted.
    expect(done.some((d) => d.orgId === orgId && d.streamId === ORG_STREAM)).toBe(false);

    await a.append('v1.UnitHidden', { unitId: 'u0', hidden: true });
    await a.sync();

    const store = new MemoryStore();
    const b = languageClient(orgId, languageId, lead, 'dB', store);
    await b.load();
    const pulled = await b.pull();
    expect(pulled).toBe(1);
    expect(Object.keys(b.getState().units).length).toBe(5);
    expect(b.getState().hiddenUnits['u0']?.value).toBe(true);
    expect(await store.cursor(orgId, languageId)).toBe(6);

    // A second worker pass with nothing new is a no-op for this language.
    const again = await runSnapshotWorker(service);
    expect(again.find((d) => d.streamId === languageId)?.serverSeq).toBe(6);
  });

  it('the pass cuts a snapshot in Postgres as the phone cuts its pieces, and a phone kept on disk fills the language from the cut', async () => {
    // Why: decisions.md 147. The rows a phone fills its passages from must be the rows it would cut from the
    // snapshot's text itself, read in the key order Postgres gives jsonb, through the RPCs a phone calls.
    const stamp = Date.now();
    const lead = await signUp(`cut-${stamp}@example.test`);
    const orgId = `org-c-${stamp}`;
    const languageId = `lc-${stamp}`;
    await newOrg(lead, orgId, languageId);
    const a = languageClient(orgId, languageId, lead, 'dA');
    await a.load();
    for (let i = 0; i < 4; i++) {
      const unitId = `u${i}`;
      await a.append('v1.UnitAdded', { unitId, parentUnitId: null, kind: 'passage', label: `P${i}`, order: `a${i}` });
      await a.append('v1.RecordingAdded', { recordingId: `r${i}`, unitId, kind: 'target', cards: [{ hash: `${i}`.repeat(64), durationMs: 900 }] });
      await a.append('v1.TakeComposed', { takeId: `t${i}`, unitId, cardHashes: [`${i}`.repeat(64)], parentTakeId: null });
      await a.append('v1.ReviewRecorded', { reviewId: `rv${i}`, takeId: `t${i}`, kindId: 'peer', outcome: 'needs_changes', via: 'app', comment: 'slower' });
      await a.append('v1.NoteAdded', { noteId: `n${i}`, unitId, anchor: { kind: 'passage' }, text: 'ŋäɔ' });
    }
    await a.append('v1.TakeArchived', { takeId: 'never-composed' });
    expect((await a.sync()).rejected).toBe(0);
    const service = createClient(URL, SERVICE, { auth: { persistSession: false } });
    await runSnapshotWorker(service, 1000, undefined, (o, l) => o === orgId && l === languageId);

    const t = new SupabaseTransport(lead.sb);
    const head = (await t.snapshotHead(orgId, languageId, REDUCER_VERSION, LINES_VERSION))!;
    expect(head.units.map((u) => u.unitId)).toEqual(['u0', 'u1', 'u2', 'u3']);
    const server: KeptRecord[] = [];
    for (let after: Parameters<typeof t.snapshotRows>[5] = null; ;) {
      const page: SnapshotRowsPage = (await t.snapshotRows(orgId, languageId, REDUCER_VERSION, 0, head.units.map((u) => u.unitId), after, 3))!;
      server.push(...page.rows);
      after = page.next;
      if (!after) break;
    }
    // The phone's own cut of the same snapshot's pieces, as Postgres hands them out.
    const meta = (await t.snapshotMeta(orgId, languageId, REDUCER_VERSION))!;
    const rows: KeptRecord[] = [];
    const placing = new SnapshotRows();
    const splitter = stateSplitter(SPLIT_MAPS, (map, id, json) => { rows.push(...placing.entry(map, id, json)); });
    for (let i = 0; i < meta.chunks; i++) splitter.push((await t.snapshotChunk(orgId, languageId, REDUCER_VERSION, meta.serverSeq, i))!);
    const shared = JSON.parse(splitter.end()) as LanguageState;
    rows.push(...placing.end(shared));
    const byKey = (list: KeptRecord[]) => new Map(list.map((r) => [`${r.kind}\u0000${r.id}`, { ...r, json: JSON.parse(r.json) as unknown }]));
    expect(byKey(server.flatMap((r) => keptRowsOf(r)))).toEqual(byKey(rows));
    expect({ ...(head.shared as LanguageState), appliedEventIds: {} }).toEqual({ ...shared, appliedEventIds: {} });
    expect(head.lines!.seq).toBe(meta.serverSeq);
    expect((await t.snapshotPassages(orgId, languageId, REDUCER_VERSION, [{ kind: 'review', id: 'rv2' }, { kind: 'take', id: 'nowhere' }]))).toEqual([{ kind: 'review', id: 'rv2', unitId: 'u2' }]);

    // A phone kept on disk takes the shared part and the lines, then fills every passage in.
    const store = new MemoryStore();
    const kept = new SyncClient({ orgId, streamId: languageId, actorId: lead.userId, deviceId: 'dK', store, transport: t, keepOnDisk: true });
    await kept.load();
    for (let i = 0; i < 10; i++) {
      const r = await kept.sync();
      if (!r.more && !r.filling) break;
      if (!r.more) await kept.fillSome();
    }
    expect(kept.fillProgress()).toBeNull();
    const whole = withOwnParts(structuredClone(kept.getState()) as LanguageState);
    for (const kind of PART_KINDS) for (const row of await store.keptAll(orgId, languageId, kind)) putEntry(whole, PART_OF_KIND.get(kind)!, row.id, JSON.parse(row.json));
    const truth = a.getState();
    expect({ ...whole, appliedEventIds: {}, blobs: {} }).toEqual({ ...truth, appliedEventIds: {}, blobs: {} });
    for (const u of ['u0', 'u1', 'u2', 'u3']) expect(JSON.parse(JSON.stringify(kept.passageLines().get(u)))).toEqual(JSON.parse(JSON.stringify(languageLines(truth).get(u))));
  });

  it('the projection pass moves past quiet events without a snapshot download, and folds on any other', async () => {
    // Why: decisions.md 68 and 142. A note cannot change an Inbox row or the
    // language's report inputs, so the pass reads just those events and moves
    // the stored inputs' position with its mark; new audio changes the report
    // and a unit changes both, so either folds the language again.
    const stamp = Date.now();
    const lead = await signUp(`proj-${stamp}@example.test`);
    const orgId = `org-p-${stamp}`;
    const languageId = `lp-${stamp}`;
    await newOrg(lead, orgId, languageId);
    const a = languageClient(orgId, languageId, lead, 'dA');
    await a.load();
    await a.append('v1.UnitAdded', { unitId: 'u1', parentUnitId: null, kind: 'passage', label: 'P1', order: 'a0' });
    await a.sync();
    const service = createClient(URL, SERVICE, { auth: { persistSession: false } });
    const markOf = async () => Number(((await service.from('projection_marks').select('seq')
      .eq('org_id', orgId).eq('stream_id', languageId).single()).data as { seq: number }).seq);

    await runProjections(service);
    expect(await markOf()).toBe(1);

    const inputsSeq = async () => Number(((await service.from('language_report_inputs').select('seq')
      .eq('org_id', orgId).eq('language_id', languageId).single()).data as { seq: number }).seq);
    expect(await inputsSeq()).toBe(1);

    await a.append('v1.NoteAdded', { noteId: 'n1', unitId: 'u1', anchor: { kind: 'verse', verse: '1:1', translation: 'BSB' }, text: 'A note.' });
    await a.sync();
    const quiet = await runProjections(service);
    expect(quiet.quiet).toBeGreaterThanOrEqual(1);
    expect(await markOf()).toBe(2);
    expect(await inputsSeq()).toBe(2);
    // The snapshot was not touched: it still ends at the first event.
    const snap = await service.from('snapshots').select('server_seq').eq('org_id', orgId).eq('stream_id', languageId)
      .order('server_seq', { ascending: false }).limit(1);
    expect(Number(snap.data?.[0]?.server_seq)).toBe(1);

    // A reply to a note is an Inbox row of whoever wrote it, so it folds, though a note is quiet (LAN-727).
    await a.append('v1.NoteAdded', { noteId: 'n2', unitId: 'u1', anchor: { kind: 'verse', verse: '1:1', translation: 'BSB', replyTo: 'n1' }, text: 'An answer.' });
    await a.sync();
    expect((await runProjections(service)).languages).toBeGreaterThanOrEqual(1);
    expect(await markOf()).toBe(3);
    expect(await inputsSeq()).toBe(3);

    await a.append('v1.RecordingAdded', { recordingId: 'r1', unitId: 'u1', kind: 'target', cards: [{ hash: 'h1', durationMs: 10 }] });
    await a.sync();
    const audio = await runProjections(service);
    expect(audio.languages).toBeGreaterThanOrEqual(1);
    expect(await markOf()).toBe(4);
    expect(await inputsSeq()).toBe(4);

    await a.append('v1.UnitAdded', { unitId: 'u2', parentUnitId: null, kind: 'passage', label: 'P2', order: 'a1' });
    await a.sync();
    const loud = await runProjections(service);
    expect(loud.languages).toBeGreaterThanOrEqual(1);
    expect(await markOf()).toBe(5);
  });

  it('the projection pass leaves a language alone when the organization moved in a way it does not read', async () => {
    // Why: performance-audit-2026-10-26.md item 2. Any organization event used
    // to fold every language of the organization again; now only a change to
    // its people, its name and code or the licence does (orgFingerprint).
    const stamp = Date.now();
    const lead = await signUp(`projfp-${stamp}@example.test`);
    const orgId = `org-fp-${stamp}`;
    const languageId = `lfp-${stamp}`;
    const org = await newOrg(lead, orgId, languageId);
    // The pass projects a language with a log of its own: one unit.
    const a = languageClient(orgId, languageId, lead, 'dA');
    await a.load();
    await a.append('v1.UnitAdded', { unitId: 'u1', parentUnitId: null, kind: 'passage', label: 'P1', order: 'a0' });
    await a.sync();
    const service = createClient(URL, SERVICE, { auth: { persistSession: false } });
    const markOf = async () => (await service.from('projection_marks').select('org_seq,org_fp')
      .eq('org_id', orgId).eq('stream_id', languageId).single()).data as { org_seq: number; org_fp: string | null };
    const foldedAt = async () => ((await service.from('language_report_inputs').select('updated_at')
      .eq('org_id', orgId).eq('language_id', languageId).single()).data as { updated_at: string }).updated_at;

    await runProjections(service);
    const first = await markOf();
    expect(first.org_fp).toBeTruthy();
    const folded = await foldedAt();

    // A role nobody holds: the organization moved, what the language reads did not.
    await org.append('v1.RoleDefined', { roleId: 'spare', name: 'Spare', privileges: ['view_status'] });
    await org.sync();
    await runProjections(service);
    const second = await markOf();
    expect(Number(second.org_seq)).toBeGreaterThan(Number(first.org_seq));
    expect(second.org_fp).toBe(first.org_fp);
    expect(await foldedAt()).toBe(folded);

    // A new member of the language is read: the language is folded again.
    // Someone joins only by invite: a member added who never joined is refused.
    const joiner = await signUp(`projfp2-${stamp}@example.test`);
    await joinByInvite(lead, joiner, orgId, 'translator', { level: 'language', languageId });
    await org.sync();
    await runProjections(service);
    expect((await markOf()).org_fp).not.toBe(first.org_fp);
    expect(await foldedAt()).not.toBe(folded);
  });

  it('a member upload through the Worker lands a BlobStored confirmation in the log', async () => {
    // Why: PLAN.md section 14 rule 2. The client never declares completion;
    // the Worker appends the confirmation once R2 has the bytes, and every
    // device pulls it (decisions.md 69).
    const stamp = Date.now();
    const lead = await signUp(`blob-${stamp}@example.test`);
    const stranger = await signUp(`blob-x-${stamp}@example.test`);
    const orgId = `org-b-${stamp}`;
    const languageId = `lb-${stamp}`;
    await newOrg(lead, orgId, languageId);
    const a = languageClient(orgId, languageId, lead, 'dA');
    await a.load();
    const bytes = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0]);
    const hash = await sha256(bytes);
    await a.append('v1.RecordingAdded', { recordingId: 'r1', unitId: 'u1', kind: 'target', cards: [{ hash, durationMs: 10, format: 'wav' }] });
    await a.sync();
    expect(deriveUploadWork(a.getState(), new Set([hash])).map((r) => r.hash)).toEqual([hash]);

    const worker = blobWorker(new MemoryFiles());
    const key = `${orgId}/${languageId}/${hash}.wav`;
    expect(await putAs(worker, stranger, key, bytes)).toBe(403);
    expect(await putAs(worker, lead, `${orgId}/${languageId}/${'b'.repeat(64)}.wav`, bytes)).toBe(422);
    expect(await putAs(worker, lead, key, bytes)).toBe(200);

    await a.sync();
    expect(a.getState().blobs[hash]?.size).toBe(bytes.byteLength);
    expect(deriveUploadWork(a.getState(), new Set([hash]))).toEqual([]);

    // A client cannot forge the confirmation.
    await a.append('v1.BlobStored', { hash: 'forged', size: 1 });
    const r = await a.sync();
    expect(r.rejected).toBe(1);
    expect(a.getState().blobs['forged']).toBeUndefined();
  });

  it('the reconciler confirms what was never confirmed and invalidates bytes that hash wrong', async () => {
    // Why: decision 17. A confirmation can be lost after the bytes land, and
    // bytes can rot; nothing else checks the bucket. A corrupt file must not
    // be served to other devices, and the device holding the real file must
    // upload it again.
    const stamp = Date.now();
    const lead = await signUp(`recon-${stamp}@example.test`);
    const orgId = `org-r-${stamp}`;
    const languageId = `lr-${stamp}`;
    await newOrg(lead, orgId, languageId);
    const a = languageClient(orgId, languageId, lead, 'dA');
    await a.load();
    const good = new TextEncoder().encode('good bytes');
    const goodHash = await sha256(good);
    const badName = 'b'.repeat(64);
    await a.append('v1.RecordingAdded', { recordingId: 'r1', unitId: 'u1', kind: 'target', cards: [{ hash: goodHash, durationMs: 10, format: 'wav' }, { hash: badName, durationMs: 10, format: 'wav' }] });
    await a.sync();
    // Straight into the bucket, past the Worker: no confirmation, no hash check.
    const bucket = new MemoryFiles();
    bucket.objects.set(`${orgId}/${languageId}/${goodHash}.wav`, good);
    bucket.objects.set(`${orgId}/${languageId}/${badName}.wav`, new TextEncoder().encode('garbage'));

    const service = createClient(URL, SERVICE, { auth: { persistSession: false } });
    const report = await runBlobReconciler(service, bucket, { verify: true });
    expect(report.invalidated).toBeGreaterThanOrEqual(1);

    await a.sync();
    expect(isStored(a.getState(), goodHash)).toBe(true);
    expect(isStored(a.getState(), badName)).toBe(false);
    expect(deriveUploadWork(a.getState(), new Set([goodHash, badName])).map((r) => r.hash)).toEqual([badName]);
    expect(bucket.objects.has(`${orgId}/${languageId}/${badName}.wav`)).toBe(false);
  });
});
