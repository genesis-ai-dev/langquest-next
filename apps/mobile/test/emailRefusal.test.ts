import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RECIPIENT_REFUSALS, refusesRecipient } from '../../../supabase/functions/_shared/emailRefusal';

// The email service refuses an address that bounced or complained before, on
// every try. The functions that send email answer `email_refused` for it, so
// the app does not tell the person to try again (LAN-353).
describe('an address the email service refuses for good', () => {
  it('holds the recipient refusals the email Worker passes back', () => {
    expect([...RECIPIENT_REFUSALS].sort()).toEqual(['E_RECIPIENT_NOT_ALLOWED', 'E_RECIPIENT_SUPPRESSED']);
    const worker = readFileSync(join(__dirname, '../../invite-email/src/index.ts'), 'utf8');
    for (const code of RECIPIENT_REFUSALS) expect(worker).toContain(`'${code}'`);
  });

  it('is told apart from a failure a retry can fix', () => {
    expect(refusesRecipient('E_RECIPIENT_SUPPRESSED')).toBe(true);
    expect(refusesRecipient('E_RECIPIENT_NOT_ALLOWED')).toBe(true);
    expect(refusesRecipient('E_RATE_LIMIT_EXCEEDED')).toBe(false);
    expect(refusesRecipient('unreached')).toBe(false);
    expect(refusesRecipient(null)).toBe(false);
    expect(refusesRecipient(undefined)).toBe(false);
  });

  it.each(['password-reset', 'send-invite', 'verify-org-email'])('%s answers email_refused for it, before its retry answer', (fn) => {
    const code = readFileSync(join(__dirname, '../../../supabase/functions', fn, 'index.ts'), 'utf8');
    const check = code.indexOf('if (refusesRecipient(');
    expect(check).toBeGreaterThan(-1);
    expect(code.indexOf("'email_refused'", check) - check).toBeLessThan(250);
  });
});
