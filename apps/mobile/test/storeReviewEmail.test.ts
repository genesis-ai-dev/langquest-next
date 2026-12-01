import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STORE_REVIEW_PROFILES, sendsNoEmail } from '../../../supabase/functions/_shared/storeReview';

// Play's pre-launch robot signs in as the store review account and taps
// every button: its reset links and invites bounced and got the address
// blocked (LAN-354). The Edge Functions send no email for it.
describe('no email for the store review account', () => {
  it('holds the review account only', () => {
    expect([...STORE_REVIEW_PROFILES]).toEqual(['94cf11b1-a942-4d53-9c7b-f2054cbb9285']);
  });

  it('sends nothing for it, in any case', () => {
    expect(sendsNoEmail('94cf11b1-a942-4d53-9c7b-f2054cbb9285')).toBe(true);
    expect(sendsNoEmail('94CF11B1-A942-4D53-9C7B-F2054CBB9285')).toBe(true);
  });

  it('sends as before for everyone else', () => {
    expect(sendsNoEmail('30763bbc-8dfe-4c6b-8fb8-ed0f73dbad61')).toBe(false);
    expect(sendsNoEmail(null)).toBe(false);
    expect(sendsNoEmail(undefined)).toBe(false);
    expect(sendsNoEmail('')).toBe(false);
  });

  it.each([
    ['password-reset', 'sendsNoEmail(row.profile_id)'],
    ['send-invite', 'sendsNoEmail(auth.user.id)']
  ])('%s asks before it sends', (fn, check) => {
    const code = readFileSync(join(__dirname, '../../../supabase/functions', fn, 'index.ts'), 'utf8');
    expect(code).toContain(check);
    expect(code.indexOf(check)).toBeLessThan(code.indexOf('fetch('));
  });
});
