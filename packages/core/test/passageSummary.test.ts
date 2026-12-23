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
    expect(passageSummary(s({}), 'me')).toEqual({ key: 'version', n: 1 });
    expect(passageSummary(s({ latest: { n: 4, by: 'me' } }), 'me')).toEqual({ key: 'version', n: 4 });
  });

  it('says what is next by the checks of the step still to do', () => {
    // Why: with the peer check done, the line still read "Next: Peer Check + Back Translation" (Carl, 2026-12-23).
    const step = { id: 's', kindIds: ['peer', 'bt'], checkpoint: false };
    const next = (peer: string, bt: string) => passageSummary(s({
      steps: [{ kinds: [{ kindId: 'peer', state: peer }, { kindId: 'bt', state: bt }] as never }], next: { step, index: 0 }
    }), 'me');
    expect(next('todo', 'todo')).toEqual({ key: 'next', kindIds: ['peer', 'bt'] });
    expect(next('approved', 'todo')).toEqual({ key: 'next', kindIds: ['bt'] });
    expect(next('todo', 'skipped')).toEqual({ key: 'next', kindIds: ['peer'] });
    // Answered feedback goes back to the check.
    expect(next('addressed', 'approved')).toEqual({ key: 'next', kindIds: ['peer'] });
    // A checkpoint whose checks were logged afterwards is still open, so all of it is still to do.
    expect(next('approved', 'approved')).toEqual({ key: 'next', kindIds: ['peer', 'bt'] });
  });
});
