import { describe, expect, it } from 'vitest';
import { passageSummary, type SummaryOf } from '../src/passageSummary';

const s = (over: Partial<SummaryOf>): SummaryOf => ({ done: false, recorded: true, drafting: false, awaitingResponse: [], steps: [], ...over });
const asked = (request: object) => s({ steps: [{ kinds: [{ kindId: 'peer', state: 'asked', request } as never] }] });

describe('a passage summary', () => {
  it('says which line it is by key, naming people and kinds by id', () => {
    expect(passageSummary(s({ done: true }), 'me')).toEqual({ key: 'recordedDone' });
    expect(passageSummary(s({ done: true, steps: [{ kinds: [] }] }), 'me')).toEqual({ key: 'done' });
    expect(passageSummary(s({ recorded: false, drafting: true }), 'me')).toEqual({ key: 'recording' });
    expect(passageSummary(s({ recorded: false }), 'me')).toEqual({ key: 'notStarted' });
    const feedback = s({ awaitingResponse: [{}] as never, latest: { n: 2, by: 'akol' } });
    expect(passageSummary(feedback, 'akol')).toEqual({ key: 'feedbackForYou' });
    expect(passageSummary(feedback, 'me')).toEqual({ key: 'waitingOnFeedback', profileId: 'akol' });
    expect(passageSummary(asked({ team: { teamId: 't', name: 'Peers', memberIds: ['me'] } }), 'me')).toEqual({ key: 'yourTurn', kindId: 'peer' });
    expect(passageSummary(asked({ team: { teamId: 't', name: '', memberIds: [] } }), 'me')).toEqual({ key: 'waitingOnTeam', kindId: 'peer', team: null });
    expect(passageSummary(asked({ guest: { name: 'Mary' } }), 'me')).toEqual({ key: 'waitingOnPerson', kindId: 'peer', who: 'Mary' });
    expect(passageSummary(asked({}), 'me')).toEqual({ key: 'waitingOnPerson', kindId: 'peer', who: null });
    const step = { id: 's', kindIds: ['bt'], checkpoint: false };
    expect(passageSummary(s({ next: { step } }), 'me')).toEqual({ key: 'next', step });
    expect(passageSummary(s({}), 'me')).toEqual({ key: 'version', n: 1 });
    expect(passageSummary(s({ latest: { n: 4, by: 'me' } }), 'me')).toEqual({ key: 'version', n: 4 });
  });
});
