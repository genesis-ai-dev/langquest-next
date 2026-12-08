// A language the language list lacks, sent to LangQuest, and the link the
// app writes once LangQuest adds it (src/org/languoidRequestModel.ts,
// docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md).
import { describe, expect, it } from 'vitest';
import { foldOrg, HlcClock, ORG_STREAM, PRIVILEGES, type AnyEvent, type EventPayloads, type EventType } from '@langquest-next/core';
import { linksToWrite, otherNamesOf, parseLanguoidRequests, requestOf, type LanguoidRequest } from '../src/org/languoidRequestModel';

let seq = 0;
const clock = new HlcClock('dev1', () => 1_700_000_000_000 + seq * 1000);
function o<T extends EventType>(type: T, payload: EventPayloads[T]): AnyEvent {
  seq += 1;
  return { id: `r${seq}`, type, orgId: 'o1', streamId: ORG_STREAM, actorId: 'admin', deviceId: 'dev1', hlc: clock.next(), payload } as AnyEvent;
}
const org = (extra: AnyEvent[] = []) => foldOrg([
  o('v1.OrgCreated', { name: 'Rasuwa Bible Team' }),
  o('v1.RoleDefined', { roleId: 'org_admin', name: 'Organization Admin', privileges: [...PRIVILEGES] }),
  o('v1.RoleDefined', { roleId: 'translator', name: 'Translator', privileges: ['translate', 'view_status'] }),
  o('v1.LanguageAdded', { languageId: 'L1', name: 'Rasuwa Tamang', code: 'ras', sourceCode: 'eng' }),
  o('v1.LanguageAdded', { languageId: 'L2', name: 'Ghale', code: 'gha', sourceCode: 'eng' }),
  o('v1.MemberAdded', { profileId: 'admin', roleId: 'org_admin', scope: { level: 'org' } }),
  o('v1.MemberAdded', { profileId: 'deng', roleId: 'translator', scope: { level: 'org' } }),
  ...extra
]);

const req = (r: Partial<LanguoidRequest>): LanguoidRequest => ({
  id: 'q1', languageId: 'L1', name: 'Rasuwa Tamang', otherNames: [], place: '', country: null, status: 'waiting',
  createdAt: '2026-12-08T22:00:00Z', decidedAt: null, languoid: null, ...r
});

describe('the server\'s answer', () => {
  it('keeps what the app can read and drops the rest', () => {
    const rows = parseLanguoidRequests([
      { id: 'q1', languageId: 'L1', name: 'Rasuwa Tamang', otherNames: ['Tamang (Rasuwa)', 3], place: 'Rasuwa', country: 'NP', status: 'added',
        createdAt: '2026-12-08T22:00:00Z', decidedAt: '2026-12-09T08:00:00Z', languoid: { id: 'g1', name: 'Rasuwa Tamang', code: 'x-rasuwa-tamang' } },
      { id: 'q2', languageId: 'L2', name: 'Ghale', status: 'someday', createdAt: '2026-12-08T22:00:00Z' },
      { id: 'q3', languageId: 'L2', name: 'Ghale', status: 'waiting', createdAt: '2026-12-08T22:00:00Z', languoid: { id: 'g2', name: 'Ghale', code: '' } },
      null
    ]);
    expect(rows.map((r) => r.id)).toEqual(['q1', 'q3']);
    expect(rows[0]).toMatchObject({ otherNames: ['Tamang (Rasuwa)'], country: 'NP', languoid: { code: 'x-rasuwa-tamang' } });
    // Why: a languoid with no code cannot be linked (a link takes its code).
    expect(rows[1]!.languoid).toBeNull();
    expect(parseLanguoidRequests({ error: 'x' })).toEqual([]);
    expect(requestOf(rows, 'L2')?.id).toBe('q3');
    expect(requestOf(rows, 'L9')).toBeNull();
  });
});

describe('other names', () => {
  it('are one a line or between commas, each once, without the language\'s own name', () => {
    expect(otherNamesOf('Tamang (Rasuwa), Western Tamang\nrasuwa tamang;  ; western tamang', 'Rasuwa Tamang')).toEqual(['Tamang (Rasuwa)', 'Western Tamang']);
    expect(otherNamesOf('', 'Ghale')).toEqual([]);
  });
});

describe('the link the app writes once LangQuest answers', () => {
  const added = req({ status: 'added', languoid: { id: 'g1', name: 'Rasuwa Tamang', code: 'x-rasuwa-tamang' } });

  it('links a language LangQuest added or found, for whoever may link it', () => {
    expect(linksToWrite([added, req({ id: 'q2', languageId: 'L2', name: 'Ghale', status: 'found', languoid: { id: 'g2', name: 'Ghale', code: 'ghe' } })], org(), 'admin'))
      .toEqual([
        { languageId: 'L1', name: 'Rasuwa Tamang', picked: { id: 'g1', code: 'x-rasuwa-tamang' } },
        { languageId: 'L2', name: 'Ghale', picked: { id: 'g2', code: 'ghe' } }
      ]);
  });

  it('writes nothing for someone who may not link it, nor while it waits or after a no', () => {
    expect(linksToWrite([added], org(), 'deng')).toEqual([]);
    expect(linksToWrite([req({}), req({ status: 'declined' })], org(), 'admin')).toEqual([]);
    expect(linksToWrite([added], null, 'admin')).toEqual([]);
  });

  it('leaves a language someone linked meanwhile as it is', () => {
    // Why: an admin may have found it in the list under another name before LangQuest answered.
    const linked = org([o('v1.LanguageCodeSet', { languageId: 'L1', code: 'taj', languoidId: '00000000-0000-4000-8000-000000000001' })]);
    expect(linksToWrite([added], linked, 'admin')).toEqual([]);
  });
});
