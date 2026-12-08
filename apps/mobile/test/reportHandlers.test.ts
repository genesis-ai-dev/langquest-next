/**
 * The reporter's global handlers (diagnostics/report.ts). Why these tests: React Native has no
 * `unhandledrejection` event and turns Hermes's tracker of rejected promises on only in
 * development, so a release build reported no promise anyone forgot to catch.
 */
const rec = vi.hoisted(() => ({
  errors: [] as Record<string, string>[],
  expected: [] as { where: string; name: string; code: string | undefined }[]
}));

vi.mock('../src/diagnostics/diagnostics', () => ({
  diagnostics: {
    record: (_kind: string, r: { t: Record<string, string> }) => { rec.errors.push(r.t); },
    expected: (where: string, name: string, code?: string) => { rec.expected.push({ where, name, code }); }
  }
}));

type Tracker = { allRejections: boolean; onUnhandled: (id: number, r?: unknown) => void; onHandled: (id: number) => void };
const g = globalThis as unknown as { HermesInternal?: unknown; __DEV__?: boolean };

/** The reporter as a fresh start loads it, with Hermes's tracker seen here. */
async function start(dev: boolean): Promise<{ trackers: Tracker[] }> {
  const trackers: Tracker[] = [];
  g.HermesInternal = { hasPromise: () => true, enablePromiseRejectionTracker: (o: Tracker) => { trackers.push(o); } };
  g.__DEV__ = dev;
  vi.resetModules();
  const { installGlobalHandlers } = await import('../src/diagnostics/report');
  installGlobalHandlers();
  return { trackers };
}

beforeEach(() => {
  rec.errors.length = 0;
  rec.expected.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  delete g.HermesInternal;
  delete g.__DEV__;
  vi.restoreAllMocks();
});

describe('promises nobody caught, on a phone', () => {
  it('a release build turns Hermes\'s tracker on and reports each one, with its class and no message', async () => {
    const { trackers } = await start(false);
    expect(trackers).toHaveLength(1);
    expect(trackers[0]!.allRejections).toBe(true);
    trackers[0]!.onUnhandled(1, new TypeError('what someone typed'));
    expect(rec.errors).toEqual([expect.objectContaining({ where: 'unhandled promise', name: 'TypeError', fatal: 'no' })]);
    expect(JSON.stringify(rec.errors)).not.toContain('typed');
    // A play a pause overtook is expected, as on the web.
    trackers[0]!.onUnhandled(2, Object.assign(new Error('x'), { name: 'AbortError' }));
    expect(rec.expected).toEqual([{ where: 'media play interrupted', name: 'AbortError', code: undefined }]);
    // A rejection handled late is no fault.
    trackers[0]!.onHandled(1);
    expect(rec.errors).toHaveLength(1);
  });

  it('development keeps React Native\'s own tracker and its warnings', async () => {
    const { trackers } = await start(true);
    expect(trackers).toEqual([]);
  });
});

describe('a failure already shown (noteExpected)', () => {
  it('names PostgREST\'s plain answer and keeps its code', async () => {
    vi.resetModules();
    const { noteExpected, reportError } = await import('../src/diagnostics/report');
    noteExpected('pending request count', { message: 'TypeError: Network request failed', details: '', hint: '', code: '' });
    expect(rec.expected).toEqual([{ where: 'pending request count', name: 'PostgrestError', code: 'offline' }]);
    reportError('global viewer organizations', { message: 'permission denied', details: null, hint: null, code: '42501' });
    expect(rec.errors).toEqual([expect.objectContaining({ where: 'global viewer organizations', name: 'PostgrestError', code: '42501' })]);
  });
});

describe('one fault, one record', () => {
  it('an error reported where it happened and again by the boundary keeps its first id and one record', async () => {
    vi.resetModules();
    const { reportError } = await import('../src/diagnostics/report');
    const e = new TypeError('x');
    const id = reportError('open language', e);
    expect(reportError('app render', e)).toBe(id);
    expect(rec.errors).toEqual([expect.objectContaining({ where: 'open language', errorId: id })]);
    // Another error is another fault.
    expect(reportError('app render', new TypeError('y'))).not.toBe(id);
    expect(rec.errors).toHaveLength(2);
  });
});
