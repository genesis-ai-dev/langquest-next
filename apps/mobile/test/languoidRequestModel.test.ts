// A language the language list lacks, asked for from any search: the pending
// language the answer picks, and what the app writes once LangQuest merges
// or declines it (src/org/languoidRequestModel.ts,
// docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md).
import { describe, expect, it } from 'vitest';
import { foldOrg, HlcClock, ORG_STREAM, PRIVILEGES, type AnyEvent, type EventPayloads, type EventType } from '@langquest-next/core';
import { askAnswer, languoidsToCheck, mayBePending, otherNamesOf, parseLanguoidStates, relinksToWrite } from '../src/org/languoidRequestModel';
import { languoidHits } from '../src/org/languoidModel';

let seq = 0;
const clock = new HlcClock('dev1', () => 1_700_000_000_000 + seq * 1000);
function o<T extends EventType>(type: T, payload: EventPayloads[T]): AnyEvent {
  seq += 1;
  return { id: `r${seq}`, type, orgId: 'o1', streamId: ORG_STREAM, actorId: 'admin', deviceId: 'dev1', hlc: clock.next(), payload } as AnyEvent;
}
const org = () => foldOrg([
  o('v1.OrgCreated', { name: 'Rasuwa Bible Team' }),
  o('v1.RoleDefined', { roleId: 'org_admin', name: 'Organization Admin', privileges: [...PRIVILEGES] }),
  o('v1.RoleDefined', { roleId: 'translator', name: 'Translator', privileges: ['translate', 'view_status'] }),
  o('v1.MemberAdded', { profileId: 'admin', roleId: 'org_admin', scope: { level: 'org' } }),
  o('v1.MemberAdded', { profileId: 'deng', roleId: 'translator', scope: { level: 'org' } }),
  o('v1.LanguageAdded', { languageId: 'L1', name: 'Rasuwa Tamang', code: 'ras', sourceCode: 'eng' }),
  o('v1.LanguageCodeSet', { languageId: 'L1', code: 'x-rasuwa-tamang', languoidId: P1 }),
  o('v1.LanguageAdded', { languageId: 'L2', name: 'Kutang', code: 'kut', sourceCode: 'eng' }),
  o('v1.LanguageCodeSet', { languageId: 'L2', code: 'x-ghale-kutang', languoidId: P2 }),
  o('v1.LanguageAdded', { languageId: 'L3', name: 'Nepali', code: 'npi', sourceCode: 'eng' }),
  o('v1.LanguageCodeSet', { languageId: 'L3', code: 'npi', languoidId: G3 }),
  o('v1.LanguageAdded', { languageId: 'L4', name: 'Ghale', code: 'x-ghale', sourceCode: 'eng' })
]);

// Languoid ids are UUIDs (core validate.ts).
const P1 = '00000000-0000-4000-8000-0000000000a1';
const P2 = '00000000-0000-4000-8000-0000000000a2';
const P3 = '00000000-0000-4000-8000-0000000000a3';
const P4 = '00000000-0000-4000-8000-0000000000a4';
const G3 = '00000000-0000-4000-8000-0000000000b3';
const G9 = '00000000-0000-4000-8000-0000000000b9';

describe('a pending language in a search', () => {
  it('is marked pending; a Glottolog one and an older server\'s answer are not', () => {
    const hits = languoidHits([
      { id: P1, name: 'Rasuwa Tamang', level: 'language', parent_name: null, matched_alias_name: null, matched_alias_type: null, iso_code: null, glottocode: 'x-rasuwa-tamang', pending: true },
      { id: 'g1', name: 'Tamang', level: 'language', parent_name: null, matched_alias_name: null, matched_alias_type: null, iso_code: 'taj', glottocode: 'east2347', pending: false },
      { id: 'g2', name: 'Ghale', level: 'language', parent_name: null, matched_alias_name: null, matched_alias_type: null, iso_code: 'ghh', glottocode: null }
    ]);
    expect(hits.map((h) => [h.code, h.pending])).toEqual([['x-rasuwa-tamang', true], ['taj', false], ['ghh', false]]);
  });

  it('is what a sent request picks', () => {
    expect(askAnswer({ ok: true, existing: false, languoid: { id: P1, name: 'Rasuwa Tamang', code: 'X-Rasuwa-Tamang' } }))
      .toEqual({ ok: true, hit: { id: P1, name: 'Rasuwa Tamang', dialect: false, parentName: null, alsoCalled: null, code: 'x-rasuwa-tamang', pending: true } });
    expect(askAnswer({ ok: true, existing: true, languoid: { id: P1, name: 'Rasuwa Tamang', code: 'x-rasuwa-tamang' } }).ok).toBe(true);
    expect(askAnswer({ ok: false, reason: 'too_many' })).toEqual({ ok: false, reason: 'tooMany' });
    expect(askAnswer({ ok: false, reason: 'bad_name' })).toEqual({ ok: false, reason: 'badName' });
    expect(askAnswer(null)).toEqual({ ok: false, reason: 'offline' });
  });
});

describe('the other names typed', () => {
  it('splits lines, commas and semicolons, once each, without its own name', () => {
    expect(otherNamesOf('Tamang (Rasuwa)\n tamang (rasuwa), Rasuwa Tamang; Western Tamang\n\n', 'Rasuwa Tamang')).toEqual(['Tamang (Rasuwa)', 'Western Tamang']);
    expect(otherNamesOf('', 'Rasuwa Tamang')).toEqual([]);
  });
});

describe('after LangQuest decides', () => {
  const states = parseLanguoidStates([
    { id: P1, name: 'Rasuwa Tamang', code: 'x-rasuwa-tamang', state: 'gone' },
    { id: P2, name: 'Ghale Kutang', code: 'x-ghale-kutang', state: 'merged', merged_id: G9, merged_code: 'KUTA1234', merged_name: 'Kutang Ghale' },
    { id: P3, name: 'Odd', state: 'merged' },
    { id: P4, name: 'Odd', state: 'someday' },
    null
  ]);

  it('reads only states it understands', () => {
    expect(states.map((s) => s.id)).toEqual([P1, P2]);
    expect(states[1]!.merged).toEqual({ id: G9, code: 'kuta1234', name: 'Kutang Ghale' });
  });

  it('asks only about languages linked to a language LangQuest added', () => {
    expect(mayBePending('X-Rasuwa')).toBe(true);
    expect(mayBePending('npi')).toBe(false);
    expect(languoidsToCheck(org())).toEqual([P1, P2]);
  });

  it('links a merged one to the language it was merged into, unlinks a declined one, for whoever may link it', () => {
    expect(relinksToWrite(org(), states, 'admin')).toEqual([
      { languageId: 'L2', name: 'Kutang', from: 'Ghale Kutang', code: 'kuta1234', languoidId: G9, to: 'Kutang Ghale' },
      { languageId: 'L1', name: 'Rasuwa Tamang', from: 'Rasuwa Tamang', code: 'x-rasuwa-tamang', languoidId: null, to: null }
    ]);
    expect(relinksToWrite(org(), states, 'deng')).toEqual([]);
    expect(relinksToWrite(org(), [{ id: P1, name: 'Rasuwa Tamang', state: 'pending', merged: null }], 'admin')).toEqual([]);
  });
});
