import { INVITE_REFUSALS, makeSignInName, MANAGED_DOMAIN, refusalStatus } from '../src/accounts';

describe('looked-after accounts', () => {
  it('names a sign-in from the person, with digits that keep two apart', () => {
    expect(MANAGED_DOMAIN).toBe('people.langquest.org');
    expect(makeSignInName('Nyibol Deng', 482)).toBe('nyibol-deng-482');
    expect(makeSignInName('ሰላም', 3)).toBe('member-003');
    expect(makeSignInName('Kept Person', 1234567, 5)).toBe('kept-person-34567');
  });
});

describe('refused invites', () => {
  it('reads each refusal, an invite\'s or a pass\'s, as the word the app knows', () => {
    expect(['pass expired', 'invite expired', 'invite already expired', 'pass already used', 'invite already used', 'joining offline is off for this organization',
      'invite not found', 'pass not found', 'pass role retired', 'invite role is no longer available from whoever sent it']
      .map(refusalStatus)).toEqual(['expired', 'expired', 'expired', 'used', 'used', 'off', 'not_found', 'not_found', 'retired', 'retired']);
  });

  it('reads every status `join` answers back from its own words', () => {
    for (const [status, words] of Object.entries(INVITE_REFUSALS)) expect(refusalStatus(words)).toBe(status);
  });
});
