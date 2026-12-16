import { foldOrg, SEED_ROLES, type AnyEvent } from '@langquest-next/core';
import { chapterStage, chapterTone, type PassageFacts } from '../src/reference/canon';
import { needsConnection, openableLanguages } from '../src/map/mapModel';
import { EDGES, SCREEN_IDS } from '../src/shell/flow';
import { edgeAllowed, tabsFor } from '../src/shell/session';
import { nextSub, readinessFrom, updateTarget, waitingWhat, waitingWho, workEmpty, workIcon, workSub, workTarget, workWhat } from '../src/work/homeModel';
import { offlineCount } from '../src/account/meModel';
import { inSeveral } from '../src/account/model';
import { roleSession } from './sessions';

describe('the simple My Work (decision 71)', () => {
  it('asks the four questions in order, and Get ready names the first one not answered', () => {
    // Why: the coordinator's Home leads with the next question until the
    // language is ready (demo ADR-039); the Get ready screen opens at it by
    // number. The answers and whether the language is ready are the ready
    // summary's (admin/adminModel.ts readiness), so Home never disagrees with it.
    const none = readinessFrom({ ready: false, done: [false, false, false, false] });
    expect(none).toMatchObject({ done: 0, total: 4, step: 1 });
    expect(none.next?.question).toBe('What will they record?');

    const helps = readinessFrom({ ready: false, done: [true, false, true, false] });
    expect(helps).toMatchObject({ done: 2, step: 2 });
    expect(helps.next?.question).toBe('What will help them?');

    const team = readinessFrom({ ready: false, done: [true, true, true, false] });
    expect(team.next?.id).toBe('invite');
    expect(team.step).toBe(4);

    // What helps them is never required: ready without it, with no next question.
    const ready = readinessFrom({ ready: true, done: [true, false, true, true] });
    expect(ready).toMatchObject({ done: 3, total: 4, next: null, step: 0 });
  });

  it('opens the right screen for each kind: recording and feedback open the passage', () => {
    expect(workTarget('record')).toBe('passage');
    expect(workTarget('draft')).toBe('passage');
    expect(workTarget('respond')).toBe('passage');
    expect(workTarget('review')).toBe('review');
    expect(workTarget('produce')).toBe('back_translation');
  });

  it('opens a check asked in the Inbox as My Work does, and anything else at the passage (UI audit, finding 111)', () => {
    const produces = (kindId: string) => kindId === 'bt';
    const asked = (what: string, status = 'open', kindId = 'peer') => ({ kind: 'request', request: { what, status, kindId } });
    expect(updateTarget(asked('review'), produces, true)).toBe('review');
    expect(updateTarget(asked('review', 'open', 'bt'), produces, true)).toBe('back_translation');
    expect(updateTarget(asked('review', 'withdrawn'), produces, true)).toBe('passage');
    expect(updateTarget(asked('record'), produces, true)).toBe('passage');
    expect(updateTarget(asked('review'), produces, false)).toBe('passage');
    expect(updateTarget({ kind: 'review' }, produces, true)).toBe('passage');
  });

  it('reads each row by its tile: mic, amber chat, check, globe', () => {
    expect(workIcon('record')).toEqual({ icon: 'mic', tone: 'brand' });
    expect(workIcon('respond')).toEqual({ icon: 'chat', tone: 'amber' });
    expect(workIcon('review').icon).toBe('check');
    expect(workIcon('produce').icon).toBe('globe');
  });

  it('says what to do in few words, then who asked', () => {
    expect(workWhat('respond')).toBe('Feedback to hear');
    expect(workWhat('review', 'Community Check')).toBe('Community Check');
    expect(workSub('Record')).toBe('Record');
    expect(workSub('Record', { by: 'Mary' })).toBe('Record · asked by Mary');
    expect(workSub('Community Check', { by: 'Abebe' })).toBe('Community Check · asked by Abebe');
    // The Next card has room for both.
    expect(nextSub('record', 'Record', { by: 'Mary' })).toBe('Record it · asked by Mary');
  });

  it('names who a request is waiting on: the person, the check\'s team, an older team, or the guest', () => {
    // Why: a check carries its own people (decisions.md 91) and "Ask the Peer
    // check team" reaches all of them; Waiting on others said "someone" (NAV-015).
    const opts = { name: (id: string) => (id === 'p1' ? 'Rita' : id), checkName: (k: string) => (k === 'peer' ? 'Peer check' : k) };
    expect(waitingWho({ what: 'review', kindId: 'peer', profileId: 'p1' }, opts)).toBe('Rita');
    expect(waitingWho({ what: 'review', kindId: 'peer', teamId: 'check:peer', team: { name: 'old name' } }, opts)).toBe('the Peer check team');
    expect(waitingWho({ what: 'review', kindId: 'peer', teamId: 'team-1', team: { name: 'Alpha checkers' } }, opts)).toBe('the Alpha checkers team');
    expect(waitingWho({ what: 'review', kindId: 'peer', guest: { name: 'Pastor John' } }, opts)).toBe('Pastor John');
    expect(waitingWho({ what: 'review', kindId: 'peer' }, opts)).toBe('someone');
    expect(waitingWhat({ what: 'record' }, opts.checkName)).toBe('Recording');
    expect(waitingWhat({ what: 'review', kindId: 'peer' }, opts.checkName)).toBe('Peer check');
  });

  it('says a language is not on this device even beside a join request (LAN-251)', () => {
    // Why: a join request or another language's news is the organization's, not
    // the open language's; with one on screen, offline My Work showed only it
    // and never said Alpha had not come down yet (NAV-023).
    const away = { open: 'alpha', pulled: false, online: false, loaded: true, passages: 0, gettingReady: false };
    expect(workEmpty(away)).toBe('notHere');
    expect(workEmpty({ ...away, others: 1 })).toBe('notHere');
    expect(workEmpty({ ...away, loaded: false, others: 2 })).toBe('notHere');
    // Online, a language with no passages is "not set up" only when nothing else shows.
    const unset = { ...away, pulled: true, online: true };
    expect(workEmpty(unset)).toBe('noPassages');
    expect(workEmpty({ ...unset, others: 1 })).toBeNull();
    // On this phone, with passages: nothing to explain.
    expect(workEmpty({ ...away, passages: 3, others: 1 })).toBeNull();
  });
});

describe('the simple tabs (decision 71)', () => {
  it('are Work, Map, Manage for admins, and Me; the bell replaces the Inbox', () => {
    expect(tabsFor(roleSession('translator')).map((t) => t.label)).toEqual(['Work', 'Map', 'Me']);
    expect(tabsFor(roleSession('coordinator')).map((t) => t.label)).toEqual(['Work', 'Map', 'Manage', 'Me']);
    // Work carries no count: the bell has the unread count, My Work leads with the next thing.
    expect(tabsFor(roleSession('translator'), { forYou: 3, unread: 2 }).find((t) => t.id === 'work')?.badge).toBeUndefined();
    expect(tabsFor(roleSession('translator')).find((t) => t.id === 'me')?.screen).toBe('settings_home');
  });

  it('keeps every setting on Me itself, and deleting the account on Edit Account', () => {
    // Why: More settings held rows that belonged on Me, one tap away for no
    // reason; folded in, Me is the one place (decision 71, amended 2026-12-01).
    // Deleting the account sits with the name, email and password on Edit
    // Account, which Me's account card opens (store rules, decisions.md 46).
    const s = roleSession('translator');
    expect(SCREEN_IDS as readonly string[]).not.toContain('settings_more');
    for (const to of ['profile_edit', 'sync_status', 'vision', 'org_switcher', 'sign_out_confirm'] as const) {
      expect(EDGES.some((e) => e.from === 'settings_home' && e.to === to && edgeAllowed(e, s)), to).toBe(true);
    }
    expect(EDGES.some((e) => e.from === 'profile_edit' && e.to === 'delete_account' && edgeAllowed(e, s))).toBe(true);
    expect(EDGES.some((e) => e.from === 'settings_home' && e.to === 'delete_account')).toBe(false);
  });

  it('lets everyone switch organization from Me, where it also starts a new one', () => {
    // Why: Caleb and a partner found Switch Organization hard to find under
    // Me › More settings (decision 71, amended 2026-10-14); now it is on Me for everyone.
    for (const role of ['translator', 'reviewer', 'coordinator'] as const) {
      const s = roleSession(role);
      expect(EDGES.some((e) => e.from === 'settings_home' && e.to === 'org_switcher' && edgeAllowed(e, s)), role).toBe(true);
    }
    // Known to be in several, or not known yet: the row says which is active. Known to be in one: it offers a new one.
    expect(inSeveral([{ org_id: 'a' }, { org_id: 'b' }])).toBe(true);
    expect(inSeveral([{ org_id: 'a' }])).toBe(false);
    expect(inSeveral([])).toBe(false);
    expect(inSeveral(null)).toBe(false);
  });

  it('lets someone who admits people open a join request from My Work, and nobody else', () => {
    const edge = EDGES.find((e) => e.from === 'my_work' && e.to === 'edit_member')!;
    expect(edgeAllowed(edge, roleSession('coordinator'))).toBe(true);
    expect(edgeAllowed(edge, roleSession('translator'))).toBe(false);
  });
});

describe('the simple Map (decision 71)', () => {
  it('says a language needs a connection only when nothing of it is here and the server cannot be reached (MAP-033)', () => {
    // Why: offline, a language never opened on this phone loaded for ever or
    // looked empty, and only the Sync card said it needed a connection.
    const base = { showing: 'b', open: 'b', pulled: false, online: false as boolean | null, empty: true };
    expect(needsConnection(base)).toBe(true);
    expect(needsConnection({ ...base, online: null })).toBe(false);
    expect(needsConnection({ ...base, online: true })).toBe(false);
    expect(needsConnection({ ...base, pulled: true })).toBe(false);
    expect(needsConnection({ ...base, empty: false })).toBe(false);
    expect(needsConnection({ ...base, open: 'a' })).toBe(false);
  });

  it('lists only the languages a person holds a role in, so opening one never leaves them with no privileges (NAV-042)', () => {
    // Why: a language lead opening a language outside their scope had no
    // privileges there, so the app treated them as having no organization.
    const org = foldOrg([
      { type: 'v1.LanguageAdded', payload: { languageId: 'a', name: 'Alpha', code: 'alp', sourceCode: 'eng' } },
      { type: 'v1.LanguageAdded', payload: { languageId: 'b', name: 'Bravo', code: 'bra', sourceCode: 'eng' } },
      ...SEED_ROLES.map((r) => ({ type: 'v1.RoleDefined', payload: { roleId: r.roleId, name: r.name, privileges: r.privileges } })),
      { type: 'v1.MemberAdded', payload: { profileId: 'lead', roleId: 'coordinator', scope: { level: 'language', languageId: 'a' } } },
      { type: 'v1.MemberAdded', payload: { profileId: 'viewer', roleId: 'viewer', scope: { level: 'org' } } }
    ].map((e, i) => ({ ...e, id: `m${i}`, orgId: 'o', streamId: '_org', actorId: 'x', deviceId: 'd', hlc: `${String(i + 1).padStart(15, '0')}:000000:d` }) as AnyEvent));
    const all = [{ languageId: 'a', name: 'Alpha' }, { languageId: 'b', name: 'Bravo' }];
    expect(openableLanguages(org, 'lead', all).map((l) => l.name)).toEqual(['Alpha']);
    expect(openableLanguages(org, 'viewer', all).map((l) => l.name)).toEqual(['Alpha', 'Bravo']);
    expect(openableLanguages(org, 'stranger', all)).toEqual([]);
    expect(openableLanguages(null, 'lead', all)).toEqual([]);
  });

  const s = (o: Partial<PassageFacts>): PassageFacts => ({ recorded: false, done: false, drafting: false, awaitingResponse: [], openRequests: [], ...o });

  it('shows a chapter in three states: done, started, not started', () => {
    expect(chapterStage(chapterTone([s({ recorded: true, done: true })]))).toBe('done');
    expect(chapterStage(chapterTone([s({ drafting: true })]))).toBe('started');
    expect(chapterStage(chapterTone([s({ recorded: true })]))).toBe('started');
    expect(chapterStage(chapterTone([s({ recorded: true, awaitingResponse: [1] })]))).toBe('started');
    // Part done, part not: started, not done.
    expect(chapterStage(chapterTone([s({ recorded: true, done: true }), s({})]))).toBe('started');
    expect(chapterStage(chapterTone([s({})]))).toBe('new');
    expect(chapterStage(chapterTone([]))).toBe('none');
  });
});

describe('Me (decision 71)', () => {
  it('says how many passages are on this device, in the fewest words', () => {
    expect(offlineCount(null)).toBe('Checking this device…');
    expect(offlineCount({ kept: 0, ready: 0 })).toBe('No passages kept on this device yet');
    expect(offlineCount({ kept: 12, ready: 12 })).toBe('12 passages on this device');
    expect(offlineCount({ kept: 1, ready: 1 })).toBe('1 passage on this device');
    expect(offlineCount({ kept: 12, ready: 5 })).toBe('5 of 12 passages ready on this device');
  });
});
