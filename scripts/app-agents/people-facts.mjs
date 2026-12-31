#!/usr/bin/env node
// What is true on the local server after a person used the app (docs/app-agents.md, groups 1 and 2), and the few acts
// that code does for a person, so that the next one has work. An agent says "I sent it"; this says whether it is there.
// Local only: the fixture world refuses any server but this machine's. Run with tsx, as it reads the app's own rules:
//
//   npx tsx scripts/app-agents/people-facts.mjs <world.json> facts
//   npx tsx scripts/app-agents/people-facts.mjs <world.json> invite '{"as":"COORD","role":"translator","name":"Esther"}'
//   npx tsx scripts/app-agents/people-facts.mjs <world.json> do '{"act":"ask|record|review", ...}'
//
// Prints one line of JSON, last.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { commands, derivePassage, usualTarget } from '@langquest-next/core';
import { blobKey } from '@langquest-next/sync/server';
import { setupBlobs } from '../../e2e/ui/blob-upload.ts';
import { clientAs, localServer, send, signIn } from '../../e2e/ui/fixture.ts';

const [, , worldFile, op = 'facts', raw = '{}'] = process.argv;
const world = JSON.parse(readFileSync(worldFile, 'utf8'));
const args = JSON.parse(raw);

const service = () => {
  const s = localServer();
  return createClient(s.url, s.service, { auth: { persistSession: false, autoRefreshToken: false } });
};

/** The name each account shows, by its id: the fixture's people, and everyone who joined through the app. */
async function names(ids) {
  const out = Object.fromEntries(Object.values(world.accounts).map((a) => [a.id, a.name]));
  const more = ids.filter((id) => !out[id]);
  if (more.length) {
    const { data } = await service().from('profiles').select('id, display_name').in('id', more);
    for (const p of data ?? []) out[p.id] = p.display_name;
  }
  return out;
}

/** A stream as the first of these accounts that may still read it: a turn can take a person's rights away. */
async function clientOf(accounts, stream) {
  let why = null;
  for (const a of accounts) { try { return await clientAs(world, a, stream); } catch (e) { why = e; } }
  throw why;
}

/** One organization as its admin's phone would work it out: who is in it and with which role, and its languages. */
async function orgFacts(stream, accounts, orgName) {
  const team = (await clientOf(accounts, stream)).getState();
  const members = Object.entries(team.members).flatMap(([id, scopes]) => Object.values(scopes).filter((m) => !m.removed.value)
    .map((m) => ({ id, org: orgName, role: team.roles[m.roleId.value]?.name.value ?? m.roleId.value, level: m.scope.level })));
  const languages = Object.entries(team.languages).filter(([, l]) => l.added && !l.removed?.value.removed).map(([id, l]) => ({ id, org: orgName, name: l.renamed?.value ?? l.added.name }));
  return { members, languages };
}

/** The passages of a language that somebody touched, and the fixture's own ones always, under the fixture's keys. */
async function passagesOf(key, accounts, name) {
  const state = (await clientOf(accounts, key)).getState();
  const keyOf = key === 'A' ? Object.fromEntries(Object.entries(world.passages).map(([k, p]) => [p.unitId, k])) : {};
  const out = {};
  for (const [unitId, u] of Object.entries(state.units)) {
    const p = derivePassage(state, unitId), known = keyOf[unitId];
    if (!known && !p.versions.length && !p.drafts.length && !p.requests.length) continue;
    out[known ?? `${key}:${unitId}`] = {
      ref: world.passages[known]?.ref ?? u.label?.value ?? u.label ?? unitId, language: world.languages[key].name,
      versions: p.versions.map((v) => ({ n: v.n, by: name(v.by), parts: v.cardHashes.length })),
      drafts: p.drafts.map((d) => ({ by: name(d.by), parts: d.cardHashes.length })),
      reviews: p.reviews.map((r) => ({ kind: r.kindId, says: r.outcome, by: name(r.actorId ?? r.by), of: r.versionN, words: r.comment ?? null, voice: Boolean(r.commentBlobHash) })),
      asks: p.requests.map((r) => ({ what: r.what, kind: r.kindId ?? null, by: name(r.by ?? r.actorId), to: r.team?.name ?? name(r.profileId), guest: r.guest?.name ?? null, status: r.status })),
      done: p.done
    };
  }
  return out;
}

/** What is true now in both organizations, and how many the server holds. A language that nobody may read any more is left out, not the rest. */
async function facts() {
  const [one, two] = await Promise.all([orgFacts('org', ['ADMIN', 'COORD', 'LADMIN'], world.orgName), orgFacts('org2', ['OWNER2', 'ADMIN'], world.org2Name)]);
  const by = await names([...one.members, ...two.members].map((m) => m.id));
  const name = (id) => by[id] ?? null;
  const passages = {};
  for (const [key, accounts] of [['A', ['COORD', 'ADMIN', 'TRANS']], ['B', ['COORD', 'ADMIN']], ['C', ['OWNER2', 'ADMIN']]]) {
    Object.assign(passages, await passagesOf(key, accounts, name).catch(() => ({})));
  }
  // An ask by link is no event of the language: it is a row of the server's own.
  const { data: links } = await service().from('review_links').select('unit_id, kind_id').in('org_id', [world.languages.A.orgId, world.languages.C.orgId]);
  const units = Object.fromEntries(Object.entries(world.passages).map(([k, p]) => [p.unitId, k]));
  for (const l of links ?? []) { const p = passages[units[l.unit_id]]; if (p) p.links = [...(p.links ?? []), l.kind_id]; }
  const { count, error } = await service().from('org_names').select('org_id', { count: 'exact', head: true });
  if (error) throw new Error(`organizations: ${error.message}`);
  return { organizations: count ?? 0, passages, languages: [...one.languages, ...two.languages], members: [...one.members, ...two.members].map(({ id, ...m }) => ({ name: name(id), ...m })) };
}

/** An invite as the Invite screen makes one: the link a teammate would send in a message. */
async function invite({ as = 'COORD', role = 'translator', name = null, language = 'A' }) {
  const { sb } = await signIn(world, as);
  const token = createHash('sha256').update(randomUUID() + randomUUID()).digest('hex');
  const { error } = await sb.rpc('issue_invite_v3', {
    p_org: world.languages[language].orgId, p_invite_id: randomUUID(), p_token_hash: createHash('sha256').update(token).digest('hex'), p_role_id: role,
    p_scope: { level: 'language', languageId: world.languages[language].languageId },
    p_expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), p_label: name, p_max_uses: 1
  });
  if (error) throw new Error(`invite: ${error.message}`);
  return { link: `${world.apiUrl}/invite#org=${encodeURIComponent(world.languages[language].orgId)}&token=${token}` };
}

/** Three seconds of sound that no other recording has, as a WAV file. */
function sound() {
  const rate = 16000, total = rate * 3, bytes = Buffer.alloc(44 + total * 2), pitch = 150 + Math.random() * 90;
  bytes.write('RIFF', 0); bytes.writeUInt32LE(36 + total * 2, 4); bytes.write('WAVEfmt ', 8); bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(total * 2, 40);
  for (let k = 0; k < rate * 1.5; k++) bytes.writeInt16LE(Math.round(Math.sin((2 * Math.PI * pitch * k) / rate) * 15000), 44 + k * 2);
  return bytes;
}

/** Does for a person what that person did not manage, so that the work of the next one can start. */
async function act({ act: what, as, passage, to, kind = 'peer', says = 'needs_changes', words = '', parts = 3 }) {
  const client = await clientAs(world, as, 'A');
  const unitId = world.passages[passage].unitId;
  const step = async (make) => client.appendMany(make(commands(client.getState())));
  const id = () => randomUUID();
  if (what === 'ask') {
    await step((c) => c.ask({ commandId: id(), unitId, what: kind === 'record' ? 'record' : 'review', ...(kind === 'record' ? {} : { kindId: kind }), profileId: world.accounts[to].id }));
  } else if (what === 'record') {
    const { session } = await signIn(world, as);
    const cards = [];
    for (let i = 0; i < parts; i++) {
      const bytes = sound(), hash = createHash('sha256').update(bytes).digest('hex');
      await setupBlobs(localServer().api, session.access_token).put(blobKey(world.orgId, world.languages.A.languageId, hash, 'wav'), bytes);
      cards.push({ hash, durationMs: 3000, format: 'wav' });
    }
    for (const card of cards) {
      const recordingId = id();
      await step((c) => c.addRecording({ commandId: recordingId, recordingId, unitId, kind: 'target', card }));
    }
    // A second version says what is new in it, as the app asks.
    const hashes = cards.map((c) => c.hash), actorId = world.accounts[as].id, again = Boolean(derivePassage(client.getState(), unitId).latest);
    await step((c) => c.keepTake({ commandId: id(), unitId, cardHashes: hashes, actorId }));
    await step((c) => c.publishVersion({ commandId: id(), unitId, cardHashes: hashes, actorId, ...(again ? { note: words || 'Said again' } : {}) }));
    // As the app's main button does: it gives the recording to who usually checks next. With nobody asked, the next
    // person would have nothing on their first screen, and that would be this program's doing.
    const target = usualTarget(client.getState(), 'peer', actorId);
    if (target) await step((c) => c.ask({ commandId: id(), unitId, what: 'review', kindId: 'peer', ...('teamId' in target ? { teamId: target.teamId } : { profileId: target.profileId }) }));
  } else if (what === 'review') {
    const latest = derivePassage(client.getState(), unitId).latest;
    if (!latest) throw new Error(`${passage} has nothing to hear`);
    await step((c) => c.recordReview({ commandId: id(), takeIds: [latest.takeId], kindId: kind, outcome: says, via: 'app', ...(words ? { comment: words } : {}) }));
  } else throw new Error(`no act ${what}`);
  await send(client, `${as}: ${what} ${passage}`);
  return { ok: true };
}

const answer = op === 'invite' ? await invite(args) : op === 'do' ? await act(args) : await facts();
console.log(JSON.stringify(answer));
process.exit(0);
