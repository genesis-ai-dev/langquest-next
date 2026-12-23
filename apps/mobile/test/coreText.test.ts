// Core decides; the app says it (i18n/coreText.ts): a passage's line from
// core's key, and a refusal from core's code, never from core's English.
import { describe, expect, it } from 'vitest';
import { CommandError, DEFAULT_KINDS, refusal, type PassageGlance } from '@langquest-next/core';
import { commandErrorText, passageSummary } from '../src/i18n/coreText';

const glance = (over: Partial<PassageGlance>): PassageGlance =>
  ({ unitId: 'u', recorded: true, drafting: false, done: false, steps: [], openRequests: [], awaitingResponse: [], madeFeedback: [], ...over }) as PassageGlance;
const name = (id: string) => (id === 'akol' ? 'Akol' : id);
const kinds = DEFAULT_KINDS.filter((k) => k.id === 'peer' || k.id === 'bt');
const asked = (request: object) => glance({ steps: [{ step: { id: 's', kindIds: ['peer'], checkpoint: false }, complete: false, kinds: [{ kindId: 'peer', state: 'asked', request } as never] }] });

describe('a passage line in the language showing', () => {
  it('says each of core\'s keys', () => {
    expect(passageSummary(glance({ done: true }), kinds, 'me', name)).toBe('Recorded · done');
    expect(passageSummary(glance({ recorded: false, drafting: true }), kinds, 'me', name)).toBe('Recording in progress');
    expect(passageSummary(glance({ recorded: false }), kinds, 'me', name)).toBe('Not started');
    expect(passageSummary(glance({ awaitingResponse: [{}] as never, latest: { takeId: 't', n: 1, by: 'akol', hlc: '0' } }), kinds, 'me', name))
      .toBe('Waiting on Akol to answer feedback');
    expect(passageSummary(asked({ profileId: 'me' }), kinds, 'me', name)).toBe('Your turn: Peer Check');
    expect(passageSummary(asked({ team: { teamId: 't', name: '', memberIds: [] } }), kinds, 'me', name)).toBe('Waiting on the review team · Peer Check');
    expect(passageSummary(asked({}), kinds, 'me', name)).toBe('Waiting on a reviewer · Peer Check');
    expect(passageSummary(asked({ profileId: 'akol' }), [], 'me', name)).toBe('Waiting on Akol · a review');
    const step = { id: 's', kindIds: ['peer', 'bt'], checkpoint: false };
    const next = (peer: string) => glance({ steps: [{ step, complete: false, kinds: [{ kindId: 'peer', state: peer }, { kindId: 'bt', state: 'todo' }] as never }], next: { step, index: 0 } });
    expect(passageSummary(next('todo'), kinds, 'me', name)).toBe('Next: Peer Check + Back Translation');
    expect(passageSummary(next('approved'), kinds, 'me', name)).toBe('Next: Back Translation');
    expect(passageSummary(glance({ latest: { takeId: 't', n: 3, by: 'me', hlc: '0' } }), kinds, 'me', name)).toBe('Version 3');
  });
});

describe('a refusal in the language showing', () => {
  it("says core's refusal by its code, and the app's own as it was made", () => {
    expect(commandErrorText(refusal('draftGone'))).toBe('That draft is already gone.');
    // Matched by code: a core message reworded later still finds its words.
    expect(commandErrorText(new CommandError('Reworded', 'sayWhy'))).toBe('Say why.');
    expect(commandErrorText(new CommandError('Ya no está.'))).toBe('Ya no está.');
    // A core refusal the catalog has no words for yet shows core's English.
    expect(commandErrorText(refusal('nameField'))).toBe('Name the field.');
  });
});
