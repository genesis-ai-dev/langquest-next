/**
 * A read tried again until it answers (diagnostics/report.ts `retriedRead`). Why these tests: the
 * Inbox badge's two counts are read again every 15 seconds while one fails, and on 2026-12-08 and
 * 12-09 one to three phones without a connection made 870 of the counts of failures shown to people.
 */
import { RpcError } from '../src/session/authOutcome';

const rec = vi.hoisted(() => ({ expected: [] as { where: string; name: string; code: string | undefined }[] }));

vi.mock('../src/diagnostics/diagnostics', () => ({
  diagnostics: {
    record: () => undefined,
    expected: (where: string, name: string, code?: string) => { rec.expected.push({ where, name, code }); }
  }
}));

const { retriedRead } = await import('../src/diagnostics/report');

/** What supabase-js answers for a read that never reached the server, as the badges throw it. */
const offline = () => new RpcError({ message: 'TypeError: Network request failed', code: '' });
const unrenewed = () => Object.assign(new Error('held'), { name: 'UnrenewedError' });
const refused = () => new RpcError({ message: 'permission denied for function x', code: '42501' });
const codes = () => rec.expected.map((r) => r.code);

beforeEach(() => {
  rec.expected.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); });

describe('a read tried again until it answers', () => {
  it('counts a failure that never reached the server once, however often it is tried again', () => {
    const note = retriedRead('open report count');
    for (let i = 0; i < 20; i++) note.failed(i % 2 ? offline() : unrenewed());
    expect(rec.expected).toEqual([{ where: 'open report count', name: 'UnrenewedError', code: 'unrenewed' }]);
  });

  it('counts the next outage once a read has answered', () => {
    const note = retriedRead('pending request count');
    note.failed(offline());
    note.failed(offline());
    note.answered();
    note.failed(offline());
    note.failed(offline());
    expect(codes()).toEqual(['offline', 'offline']);
  });

  it('counts every failure the server gave, and an outage after one', () => {
    const note = retriedRead('open report count');
    note.failed(offline());
    note.failed(refused());
    note.failed(refused());
    note.failed(offline());
    note.failed(offline());
    expect(codes()).toEqual(['offline', '42501', '42501', 'offline']);
  });

  it('keeps each read\'s outage apart', () => {
    const reports = retriedRead('open report count');
    const requests = retriedRead('pending request count');
    reports.failed(offline());
    requests.failed(offline());
    reports.failed(offline());
    expect(rec.expected.map((r) => r.where)).toEqual(['open report count', 'pending request count']);
  });
});
