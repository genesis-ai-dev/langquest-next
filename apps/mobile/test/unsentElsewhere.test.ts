// What of a person's work waits outside the open language, which holds back a browser's sign-out and deleting the
// account (LAN-682): both forget or end what could send it, and a device sends only the language it has open.
import { emptyOrgState, encodeHlc, ORG_STREAM, SEED_ROLES, type AnyEvent, type OrgState } from '@langquest-next/core';
import { filesWaitingKey, MemoryStore, workWaitingKey } from '@langquest-next/sync';
import { unsentThings } from '../src/account/model';
import { unsentAfterSaves } from '../src/account/unsentAfterSaves';
import { unsentElsewhere } from '../src/sync/waitingElsewhere';

const ME = 'akol';
let n = 0;

/** One change of `actorId`'s, not sent yet. */
async function unsent(store: MemoryStore, orgId: string, streamId: string, actorId = ME) {
  n += 1;
  const event = { id: `e${n}`, orgId, streamId, actorId, deviceId: 'd', hlc: `000000000000${n}-0000-d`, type: 'v1.NoteAdded', payload: {} } as unknown as AnyEvent;
  await store.commit({ events: [{ event, status: 'pending' }] });
}

const at = (value: unknown) => ({ value, hlc: '0000000000001-0000-d' });
/** An organization with these languages, where `ME` is a translator in `mine`. */
function org(name: string, languages: Record<string, string>, mine: string[] = Object.keys(languages)): OrgState {
  return {
    ...emptyOrgState(),
    org: at({ name }),
    roles: { translator: { roleId: 'translator', name: at('Translator'), privileges: at(SEED_ROLES.find((r) => r.roleId === 'translator')!.privileges), retired: false } },
    languages: Object.fromEntries(Object.entries(languages).map(([id, label]) => [id, { added: { name: label, code: id, sourceCode: 'eng' } }])),
    members: { [ME]: Object.fromEntries(mine.map((id) => [id, { scope: { level: 'language', languageId: id }, roleId: at('translator'), removed: at(false) }])) }
  } as unknown as OrgState;
}

const KABWA = org('Kabwa', { luke: 'Luhya', swa: 'Swahili', yao: 'Yao' }, ['luke', 'swa']);
const read = (store: MemoryStore, orgs: Record<string, OrgState> = { org1: KABWA }, refused: string[] = []) =>
  unsentElsewhere(store, { actorId: ME, orgId: 'org1', languageId: 'luke', refused: new Set(refused), orgState: async (id) => orgs[id] ?? null });

describe('unsent work outside the open language', () => {
  it('names each language that waits, by its changes or by its recordings alone', async () => {
    const store = new MemoryStore();
    expect(await read(store)).toEqual([]);
    await unsent(store, 'org1', 'swa');
    await store.setMeta(workWaitingKey('org1', 'swa'), JSON.stringify({ passages: 2, teammates: 0, other: 0 }));
    expect(unsentThings(await read(store))).toEqual(['Swahili · 2 passages']);
    // Its changes went up and its recordings did not.
    const files = new MemoryStore();
    await files.setMeta(filesWaitingKey('org1', 'swa'), '3');
    expect(unsentThings(await read(files))).toEqual(['Swahili · 1 passage']);
    await files.setMeta(filesWaitingKey('org1', 'swa'), '0');
    expect(await read(files)).toEqual([]);
  });

  it('leaves the open streams to their own counts, and other people\'s work to them', async () => {
    const store = new MemoryStore();
    await unsent(store, 'org1', 'luke');
    await unsent(store, 'org1', ORG_STREAM);
    await unsent(store, 'org1', 'swa', 'someone-else');
    await store.setMeta(filesWaitingKey('org1', 'luke'), '1');
    expect(await read(store)).toEqual([]);
    // Teammates' recordings held here are theirs.
    await store.setMeta(filesWaitingKey('org1', 'swa'), '1');
    await store.setMeta(workWaitingKey('org1', 'swa'), JSON.stringify({ passages: 0, teammates: 1, other: 0 }));
    expect(await read(store)).toEqual([]);
  });

  it('finds the work in another organization, and that organization\'s own changes', async () => {
    const store = new MemoryStore();
    await unsent(store, 'org2', 'cha');
    await unsent(store, 'org2', ORG_STREAM);
    const rows = await read(store, { org1: KABWA, org2: org('Mlima', { cha: 'Chagga' }) });
    expect(unsentThings(rows)).toEqual(['Chagga · 1 change', 'Mlima · 1 organization change']);
    expect(rows.map((r) => [r.orgId, r.languageId])).toEqual([['org2', 'cha'], ['org2', null]]);
  });

  it('finds another organization\'s shared word whose change went up and whose recording did not, for whoever may send it (LAN-779)', async () => {
    const store = new MemoryStore();
    await store.setMeta(filesWaitingKey('org2', ORG_STREAM), '1');
    const runs = { ...org('Mlima', { cha: 'Chagga' }), members: { [ME]: { org: { scope: { level: 'org' }, roleId: at('org_admin'), removed: at(false) } } },
      roles: { org_admin: { roleId: 'org_admin', name: at('Admin'), privileges: at(SEED_ROLES.find((r) => r.roleId === 'org_admin')!.privileges), retired: false } } } as unknown as OrgState;
    expect(unsentThings(await read(store, { org1: KABWA, org2: runs }))).toEqual(['Mlima · 1 organization change']);
    // A translator may not write the organization's files: it can never go as them, so it holds nobody back.
    expect(await read(store, { org1: KABWA, org2: org('Mlima', { cha: 'Chagga' }) })).toEqual([]);
    await store.setMeta(filesWaitingKey('org2', ORG_STREAM), '0');
    expect(await read(store, { org1: KABWA, org2: runs })).toEqual([]);
  });

  it('holds nobody back for what the server would refuse, but does for an organization it cannot read', async () => {
    const store = new MemoryStore();
    await unsent(store, 'org1', 'yao'); // no role there any more
    await unsent(store, 'org1', 'gone'); // not a language of the organization
    await unsent(store, 'org1', 'swa');
    expect((await read(store)).map((r) => r.name)).toEqual(['Swahili']);
    expect(await read(store, { org1: KABWA }, ['org1/swa'])).toEqual([]);
    expect((await read(store, {})).length).toBe(3);
  });

  it('says which language an admin removed: its work still goes, once a screen opens it by name', async () => {
    const store = new MemoryStore();
    await unsent(store, 'org1', 'swa');
    expect((await read(store))[0]!.removed).toBe(false);
    const gone = org('Kabwa', { luke: 'Luhya', swa: 'Swahili' });
    (gone.languages['swa'] as { removed?: unknown }).removed = { value: { removed: true, by: 'admin' }, hlc: encodeHlc(2, 0, 'd') };
    expect(await read(store, { org1: gone })).toMatchObject([{ name: 'Swahili', removed: true }]);
  });

  it('is asked again as the person confirms, after the writes on their way have landed', async () => {
    const store = new MemoryStore();
    const nothing = async () => null;
    const streams = { actorId: ME, org: { inspect: nothing, unsentFiles: async () => [] }, language: { refused: null, inspect: nothing } };
    const elsewhere = async () => (await read(store)).length > 0;
    expect(await unsentAfterSaves({ ...streams, elsewhere })).toBe(false);
    await unsent(store, 'org1', 'swa');
    expect(await unsentAfterSaves({ ...streams, elsewhere })).toBe(true);
    // A phone's sign-out keeps the work, so it does not ask.
    expect(await unsentAfterSaves(streams)).toBe(false);
  });
});
