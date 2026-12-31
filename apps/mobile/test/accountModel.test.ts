import type { LocalEvent } from '@langquest-next/sync';
import { refusedHere, remoteRowView, speed, unsentWork } from '../src/account/model';
import { t } from '../src/i18n';
import { formatNumber } from '../src/i18n/format';

describe('the account screens\' words for sync', () => {
  it('speeds in the unit that reads best', () => {
    expect(speed(500)).toBe(t('account.sync.speedB', { value: '500' }));
    expect(speed(2048)).toBe(t('account.sync.speedKB', { value: formatNumber(2, { maximumFractionDigits: 0 }) }));
    expect(speed(3 * 1024 * 1024)).toBe(t('account.sync.speedMB', { value: formatNumber(3, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }));
  });
});

describe('what waits before sign-out (unsentWork)', () => {
  const none = { refused: null, pending: 0, uploads: 0, work: { passages: 0, teammates: 0, other: 0 }, orgPending: 0, orgWork: 0, accountQueued: 0 };
  // One recording read "6 changes, 1 recording" here and "1 passage waiting to upload" on every other screen.
  it('names each kind of work still to upload, by passage as the sync icon counts it', () => {
    expect(unsentWork(none)).toEqual([]);
    expect(unsentWork({ ...none, pending: 6, uploads: 1, work: { ...none.work, passages: 1 } })).toEqual(['1 passage']);
    expect(unsentWork({ ...none, pending: 9, uploads: 1, work: { ...none.work, passages: 2, other: 1 }, orgPending: 4, orgWork: 1, accountQueued: 1 })).toEqual([
      '2 passages', t('account.unsent.changes', { count: 1 }), t('account.unsent.orgChanges', { count: 1 }), t('account.unsent.accountChanges', { count: 1 })
    ]);
  });
  it('never lets the person go while an event or a file of theirs waits, whatever the count by passage says', () => {
    expect(unsentWork({ ...none, pending: 2, uploads: 1 })).toEqual([t('account.unsent.changes', { count: 2 }), t('account.unsent.recordings', { count: 1 })]);
    expect(unsentWork({ ...none, orgPending: 2 })).toEqual([t('account.unsent.orgChanges', { count: 2 })]);
    // A teammate's work held here is theirs to have uploaded, and keeps nobody signed in.
    expect(unsentWork({ ...none, work: { ...none.work, teammates: 3 } })).toEqual([]);
  });
  it('work the server refused this person is not waiting: it will never go', () => {
    expect(unsentWork({ ...none, refused: 'NOT_MEMBER', pending: 2, uploads: 1, work: { ...none.work, passages: 1 }, orgPending: 1, orgWork: 1 })).toEqual([t('account.unsent.orgChanges', { count: 1 })]);
  });
});

describe('refused changes, once each, oldest first', () => {
  const ev = (id: string, hlc: string) => ({ event: { id, hlc } } as unknown as LocalEvent);
  it('merges the clients\' view with the log\'s', () => {
    const out = refusedHere({ rejected: [ev('b', '2'), ev('a', '1')] }, null, { rejected: [ev('b', '2')] });
    expect(out.map((l) => l.event.id)).toEqual(['a', 'b']);
  });
});

describe('server notifications in the Inbox (remoteRowView)', () => {
  const here = { orgId: 'org1', languageId: 'din', requestsListed: false, reportsListed: false, mayAdmitAndAssign: true, mayModerate: true };
  const row = (o: Partial<{ org_id: string; kind: string; language_id: string | null }>) => ({ org_id: 'org1', kind: 'update', language_id: 'din', ...o });
  it('another organization\'s rows show, saying so', () => {
    expect(remoteRowView(row({ org_id: 'org2' }), here)).toBe('otherOrg');
  });
  it('the open language\'s updates come from its record, not the server', () => {
    expect(remoteRowView(row({}), here)).toBeNull();
    expect(remoteRowView(row({ language_id: 'nus' }), here)).toBe('otherLanguage');
  });
  it('LangQuest\'s answer about the organization\'s content comes only from the server, so it shows', () => {
    expect(remoteRowView(row({ kind: 'content_request', language_id: null }), here)).toBe('openOwnContent');
    expect(remoteRowView(row({ kind: 'content_key', language_id: null }), here)).toBe('openOwnContent');
    expect(remoteRowView(row({ kind: 'content_new', language_id: null }), here)).toBe('openOwnContent');
    expect(remoteRowView(row({ kind: 'content_request', language_id: null, org_id: 'org2' }), here)).toBe('otherOrg');
  });
  it('join requests and reports show from the server only until they are listed here', () => {
    expect(remoteRowView(row({ kind: 'join_request', language_id: null }), here)).toBe('openMembers');
    expect(remoteRowView(row({ kind: 'join_request', language_id: null }), { ...here, requestsListed: true })).toBeNull();
    expect(remoteRowView(row({ kind: 'content_report' }), here)).toBe('connectToSee');
    expect(remoteRowView(row({ kind: 'content_report' }), { ...here, mayModerate: false })).toBeNull();
  });
});
