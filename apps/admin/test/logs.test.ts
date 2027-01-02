import { describe, expect, it } from 'vitest';
import { handleLogs, hideLinkCodes, LOGS_MAX_LINES, redact, tail, type LogsDeps } from '../src/logs';
import { READ_RULES, sha256 } from '../src/read';
import type { OidcRule } from '../../web/worker/githubOidc';
import { logStoreRefusal } from './logStore';

/** The log gate (src/logs.ts, docs/production-reads.md, "Logs"). */

const TOKEN = 'a'.repeat(48);
const AGENT_JWT = 'header.claims.signature';
const BUILD = '0f1e2d3c-4b5a-4968-8776-655443322110';

type Call = { url: string; init?: RequestInit | undefined };
/** What the logs door answers: the lines, who read them, a note, or why not. */
type Answer = { login?: string; lines: string[]; note?: string; error?: string };

async function deps(answer: (url: string, init?: RequestInit) => unknown, over: { [K in keyof LogsDeps['env']]?: LogsDeps['env'][K] | undefined } = {}): Promise<LogsDeps & { calls: Call[]; logs: string[] }> {
  const calls: Call[] = [];
  const logs: string[] = [];
  return {
    calls, logs,
    env: {
      CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_WORKERS: 'langquest-next,langquest-next-admin', SUPABASE_PROJECTS: 'ref1:Next',
      EXPO_PROJECT_ID: 'app1', GITHUB_REPO: 'o/r',
      ADMIN_CLOUDFLARE_TOKEN: 'cf', ADMIN_CLOUDFLARE_LOGS_TOKEN: 'cflogs', ADMIN_SUPABASE_TOKEN: 'sb', ADMIN_EXPO_TOKEN: 'ex', ADMIN_GITHUB_TOKEN: 'gh',
      ...over
    } as LogsDeps['env'],
    fetcher: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      const body = answer(url, init);
      return typeof body === 'string' ? new Response(body) : Response.json(body);
    }) as typeof fetch,
    tokenSha256: await sha256(TOKEN),
    verify: async (token: string, rule: OidcRule) => (token === AGENT_JWT && rule === READ_RULES[0]
      ? { repository: 'genesis-ai-dev/langquest-next', workflowRef: rule.workflowRef, runId: '77', runAttempt: '1', eventName: 'schedule' }
      : null),
    allowed: async () => true,
    log: (line) => logs.push(line),
    now: () => Date.parse('2026-11-22T12:00:00Z')
  };
}

const post = (body: unknown, token?: string) => new Request('https://app.langquest.org/ops/api/read/logs', {
  method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body)
});

describe('who reads logs', () => {
  it('takes the read gate\'s tokens and nothing else', async () => {
    const d = await deps(() => ({}));
    expect((await handleLogs(post({ source: 'worker-builds' }), d)).status).toBe(401);
    expect((await handleLogs(post({ source: 'worker-builds' }, 'b'.repeat(48)), d)).status).toBe(401);
    expect(d.calls).toHaveLength(0);
  });

  it('names the sources when none is given, and refuses one it does not know', async () => {
    const d = await deps(() => ({}));
    for (const source of [undefined, 'x', '__proto__', 'constructor']) {
      const res = await handleLogs(post({ source }, TOKEN), d);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ sources: expect.objectContaining({ 'worker-build-log': expect.any(String) }) });
    }
  });

  it('says which key the Worker lacks', async () => {
    const d = await deps(() => ({}), { ADMIN_CLOUDFLARE_LOGS_TOKEN: undefined });
    const res = await handleLogs(post({ source: 'worker-logs' }, TOKEN), d);
    expect(res.status).toBe(503);
    expect((await res.json<Answer>()).error).toContain('ADMIN_CLOUDFLARE_LOGS_TOKEN');
  });
});

describe('Workers Builds', () => {
  it('lists each Worker\'s builds by its tag, and reads one build\'s log page by page', async () => {
    const d = await deps((url) => {
      if (url.endsWith('/workers/scripts')) return { result: [{ id: 'langquest-next', tag: 'tag1' }, { id: 'other', tag: 'tag9' }] };
      if (url.includes('/builds/workers/tag1/builds')) return { result: [{ build_uuid: BUILD, created_on: '2026-11-19T10:00:00Z', build_outcome: 'fail', build_trigger_metadata: { branch: 'main', commit_hash: 'abcdef1234567890', commit_message: 'Fix it\nmore' } }] };
      if (url.endsWith(`/builds/builds/${BUILD}/logs`)) return { result: { lines: [[1763546400000, 'npm ci'], [1763546401000, 'Error: budget']], cursor: 'c2', truncated: true } };
      if (url.includes('cursor=c2')) return { result: { lines: [[1763546402000, 'exit 1']], truncated: false } };
      throw new Error(url);
    });
    const list = await (await handleLogs(post({ source: 'worker-builds' }, AGENT_JWT), d)).json<Answer>();
    expect(list.login).toBe('agent_reader');
    expect(list.lines[1]).toBe(`langquest-next\t2026-11-19T10:00:00Z\tfail\tmain\tabcdef123456\t${BUILD}\tFix it`);
    expect(d.calls.some((c) => c.url.includes('tag9'))).toBe(false);

    const log = await (await handleLogs(post({ source: 'worker-build-log', build: BUILD }, AGENT_JWT), d)).json<Answer>();
    expect(log.lines.map((l: string) => l.split('\t')[1])).toEqual(['npm ci', 'Error: budget', 'exit 1']);
    expect(d.calls.every((c) => (c.init?.headers as Record<string, string>)?.authorization === 'Bearer cf' || !c.url.includes('cloudflare'))).toBe(true);
    expect(JSON.parse(d.logs.at(-1)!)).toMatchObject({ logs: 'worker-build-log', read: 'agent_reader', outcome: 'ok', lines: 3 });
  });

  it('refuses a build id that is not one, and a Worker it does not report on', async () => {
    const d = await deps(() => ({}));
    expect((await handleLogs(post({ source: 'worker-build-log', build: '../x' }, TOKEN), d)).status).toBe(400);
    expect((await handleLogs(post({ source: 'worker-builds', worker: 'someone-else' }, TOKEN), d)).status).toBe(400);
    expect(d.calls).toHaveLength(0);
  });
});

describe('Workers Logs', () => {
  const events = { result: { events: { events: [
    { timestamp: 1763812800000, $metadata: { level: 'error', message: 'sign-in failed for ann@example.org with token=abc123', url: 'https://app.langquest.org/x?code=9' }, $workers: { scriptName: 'langquest-next', outcome: 'exception' } }
  ] } } };

  it('gives the agent teams every level, with personal data and what could open something taken out', async () => {
    const d = await deps(() => events);
    const answer = await (await handleLogs(post({ source: 'worker-logs', level: 'info', minutes: 99999, worker: 'langquest-next' }, AGENT_JWT), d)).json<Answer>();
    const sent = JSON.parse(String(d.calls[0]!.init!.body));
    expect(sent.parameters.filters).toEqual([
      { key: '$workers.scriptName', operation: 'eq', type: 'string', value: 'langquest-next' },
      { kind: 'group', filterCombination: 'or', filters: [{ key: '$metadata.level', operation: 'eq', type: 'string', value: 'info' }] }]);
    expect(sent.timeframe.to - sent.timeframe.from).toBe(24 * 3_600_000);
    expect(sent.view).toBe('events');
    expect(sent.parameters).not.toHaveProperty('view');
    expect((d.calls[0]!.init!.headers as Record<string, string>).authorization).toBe('Bearer cflogs');
    expect(answer.lines[1]).toContain('[email]');
    expect(answer.lines[1]).toContain('token=[hidden]');
    expect(answer.lines[1]).not.toContain('code=9');
  });

  describe('of an account that other projects share (LAN-774)', () => {
    const APP = '11111111-2222-4333-8444-555555555555';
    const OTHER_APP = '99999999-2222-4333-8444-555555555555';
    const at = 1763812800000;
    // A container's line names its application's id as the service, and no Worker.
    const shared = [
      { timestamp: at, $metadata: { level: 'error', message: 'our app failed', service: 'langquest-next' }, $workers: { scriptName: 'langquest-next' } },
      { timestamp: at + 1, $metadata: { message: 'our dashboard read' }, $workers: { scriptName: 'langquest-next-admin' } },
      { timestamp: at + 2, $metadata: { level: 'error', message: 'uncaught: our job crashed', service: APP } },
      { timestamp: at + 3, $metadata: { level: 'error', message: 'typed in another project', service: 'garden-app' }, $workers: { scriptName: 'garden-app' } },
      { timestamp: at + 4, $metadata: { level: 'error', message: 'typed near another container', service: OTHER_APP } },
      { timestamp: at + 5, $metadata: { level: 'error', message: 'typed with no name' } }
    ];
    type Filter = { key: string; value: string; kind?: undefined } | { kind: 'group'; filterCombination: 'or'; filters: Filter[] };
    /** Cloudflare's side: every top filter holds, a group when one of its own does, then the limit. */
    const holds = (e: unknown, f: Filter): boolean => (f.kind === 'group' ? f.filters.some((g) => holds(e, g))
      : f.key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], e) === f.value);
    const cloudflare = (apps: unknown, filtering = true) => (url: string, init?: RequestInit) => {
      if (url.endsWith('/containers/applications')) return apps;
      const { filters, limit } = (JSON.parse(String(init!.body)) as { parameters: { filters: Filter[]; limit: number } }).parameters;
      const found = filtering ? [...shared].reverse().filter((e) => filters.every((f) => holds(e, f))).slice(0, limit) : shared;
      return { result: { events: { events: found } } };
    };
    const APPS = { result: [{ id: APP, name: 'langquest-next-jobrunner' }, { id: OTHER_APP, name: 'garden-app-runner' }] };
    const read = async (d: LogsDeps, body: object = {}) => (await handleLogs(post({ source: 'worker-logs', ...body }, AGENT_JWT), d)).json<Answer>();
    const said = (a: Answer) => a.lines.slice(1).map((l) => [l.split('\t')[1], l.split('\t').at(-1)]);
    const OURS = [['langquest-next', 'our app failed'], ['langquest-next-admin', 'our dashboard read'], ['langquest-next-jobrunner', 'uncaught: our job crashed']];

    it('gives our Workers and our job container with no Worker named, and no line of another project', async () => {
      const answer = await read(await deps(cloudflare(APPS)));
      expect(said(answer)).toEqual(OURS);
      expect(answer.note).not.toContain('left out');
      // The read the watch makes: another project's errors take none of its places.
      expect(said(await read(await deps(cloudflare(APPS)), { level: 'error', limit: 2 }))).toEqual([OURS[0], OURS[2]]);
    });

    it('drops another project\'s lines itself when Cloudflare sends them all the same', async () => {
      expect(said(await read(await deps(cloudflare(APPS, false))))).toEqual(OURS);
      expect(said(await read(await deps(cloudflare(APPS, false)), { worker: 'langquest-next' }))).toEqual([OURS[0]]);
    });

    it('knows the container when Cloudflare lists its id with no dashes', async () => {
      expect(said(await read(await deps(cloudflare({ result: [{ id: APP.replaceAll('-', ''), name: 'langquest-next-jobrunner' }] }))))).toEqual(OURS);
    });

    it('says so when it cannot tell which container is ours, and still gives the Workers\' lines', async () => {
      for (const [apps, over] of [[{ result: [] }, {}], [{}, {}], [APPS, { ADMIN_CLOUDFLARE_TOKEN: undefined }]] as const) {
        const answer = await read(await deps(cloudflare(apps), over));
        expect(said(answer)).toEqual(OURS.slice(0, 2));
        expect(answer.note).toContain('The server jobs\' own lines are left out');
      }
    });
  });

  it('gives claude_reader the level it asks, with the same taken out', async () => {
    const d = await deps(() => events);
    const answer = await (await handleLogs(post({ source: 'worker-logs', worker: 'langquest-next', level: 'info' }, TOKEN), d)).json<Answer>();
    expect(JSON.parse(String(d.calls[0]!.init!.body)).parameters.filters).toHaveLength(2);
    expect(answer.lines[1]).toContain('sign-in failed for [email]');
    expect(answer.lines[1]).not.toMatch(/ann@|abc123|code=9/);
  });
});

describe('Supabase logs', () => {
  it('lets the agent teams run the dashboard\'s grouped queries and their own SQL, with personal data taken out', async () => {
    const d = await deps((url) => (url.includes('postgres_logs') ? { result: [{ code: '57014', n: 3 }] } : { result: [{ event_message: 'sign-in for ann@example.org from 203.0.113.9' }] }));
    const answer = await (await handleLogs(post({ source: 'supabase-logs', query: 'postgres-errors' }, AGENT_JWT), d)).json<Answer>();
    expect(answer.lines).toEqual(['code\tn', '57014\t3']);
    expect(decodeURIComponent(d.calls[0]!.url)).toContain("'postgres_logs'");
    const own = await (await handleLogs(post({ source: 'supabase-logs', sql: 'select event_message from logs where source = \'auth_logs\'' }, AGENT_JWT), d)).json<Answer>();
    expect(own.lines).toEqual(['event_message', 'sign-in for [email] from [ip]']);
  });

  it('asks each grouped query in words the log store takes, so the list of database errors comes (LAN-596)', async () => {
    const store = (url: string) => {
      const refused = logStoreRefusal(new URL(url).searchParams.get('sql') ?? '');
      return refused ? { result: [], error: refused } : { result: [{ code: '42501', fn: 'get_user_state', n: 14 }] };
    };
    for (const query of ['postgres-errors', 'http-errors']) {
      const res = await handleLogs(post({ source: 'supabase-logs', query }, AGENT_JWT), await deps(store));
      expect(await res.json<Answer>(), query).toMatchObject({ lines: ['code\tfn\tn', '42501\tget_user_state\t14'] });
    }
    // The fake store refuses what the real one does, and the error reaches the reader.
    const own = await handleLogs(post({ source: 'supabase-logs', sql: "select extract(event_message, 'a\\\\.b') from logs" }, AGENT_JWT), await deps(store));
    expect({ status: own.status, ...(await own.json<Answer>()) }).toMatchObject({ status: 400, error: expect.stringContaining('cannot contain backslashes') });
  });

  it('runs claude_reader\'s own SQL, with personal data taken out', async () => {
    const said = await deps(() => ({ result: [{ event_message: 'sign-in for ann@example.org from 203.0.113.9', actor_name: 'Ann Lee', level: 'info' }] }));
    const row = await (await handleLogs(post({ source: 'supabase-logs', sql: 'select event_message, actor_name, level from auth_logs' }, TOKEN), said)).json<Answer>();
    expect(row.lines).toEqual(['event_message\tactor_name\tlevel', 'sign-in for [email] from [ip]\t[hidden]\tinfo']);
    const d = await deps(() => ({ result: [{ event_message: 'boot error' }] }));
    const answer = await (await handleLogs(post({ source: 'supabase-logs', sql: 'select event_message from function_logs limit 5' }, TOKEN), d)).json<Answer>();
    expect(answer.lines).toEqual(['event_message', 'boot error']);
    expect(d.calls[0]!.url).toContain('/projects/ref1/analytics/endpoints/logs?sql=');
  });
});

describe('a review link in a log', () => {
  // A made-up code with one digit: Cloudflare hides an id in an address only when it holds two.
  const CODE = 'aBcDeFgHiJkLmNoPqRsT_7';
  const said = `agent api GET /api/v1/links/${CODE}/reviews: Error: no answer`;
  const url = `https://app.langquest.org/r/${CODE}?lang=sw`;

  it('never gives its code to either login: the code alone opens the recording (LAN-688)', async () => {
    for (const token of [AGENT_JWT, TOKEN]) {
      const worker = await deps(() => ({ result: { events: { events: [
        { timestamp: 1763812800000, $metadata: { level: 'error', message: said, url }, $workers: { scriptName: 'langquest-next', outcome: 'ok' } },
        { timestamp: 1763812801000, $workers: { scriptName: 'langquest-next' }, source: { referer: url, next: `/connect?to=%2Fr%2F${CODE}` } }
      ] } } }));
      const lines = (await (await handleLogs(post({ source: 'worker-logs' }, token), worker)).json<Answer>()).lines.join('\n');
      expect(lines).not.toContain(CODE);
      expect(lines).toContain('/api/v1/links/[code]/reviews: Error: no answer');
      expect(lines).toContain('https://app.langquest.org/r/[code]');

      const supabase = await deps(() => ({ result: [{ event_message: said }] }));
      const rows = await (await handleLogs(post({ source: 'supabase-logs', sql: 'select event_message from logs' }, token), supabase)).json<Answer>();
      expect(rows.lines).toEqual(['event_message', 'agent api GET /api/v1/links/[code]/reviews: Error: no answer']);

      // A provider's own API, and what a provider says when it refuses.
      const api = await deps(() => ({ data: { path: `/r/${CODE}` } }));
      expect(await (await handleLogs(post({ source: 'cloudflare-graphql', query: '{ viewer { a } }' }, token), api)).text()).not.toContain(CODE);
      const refused = await deps(() => ({}));
      refused.fetcher = (async () => new Response(`no such address: ${url}`, { status: 400 })) as typeof fetch;
      const error = (await (await handleLogs(post({ source: 'worker-logs' }, token), refused)).json<Answer>()).error;
      expect(error).toContain('/r/[code]');
      expect(error).not.toContain(CODE);
    }
  });

  it('hides a code that a long line cut short, and keeps ids and paths that are not a link', () => {
    expect(hideLinkCodes(`/r/${CODE.slice(0, 20)}…`)).toBe('/r/[code]…');
    for (const kept of [
      `POST /api/v1/session/review-links/${BUILD}/revoke`, 'GET /api/v1/links/REDACTED', 'GET /repos/o/r/actions/runs/52115468325', `slow agent read ${BUILD}`
    ]) expect(hideLinkCodes(kept)).toBe(kept);
  });
});

describe('EAS and GitHub', () => {
  it('reads an EAS build\'s log files as lines', async () => {
    const d = await deps((url) => url.includes('graphql')
      ? { data: { builds: { byId: { status: 'ERRORED', logFiles: ['https://logs.expo.dev/a', 'https://evil.example/b'], error: { errorCode: 'X', message: 'pod install failed' } } } } }
      : '{"time":"t1","phase":"INSTALL_PODS","msg":"[!] CocoaPods could not find"}\nplain line\n');
    const answer = await (await handleLogs(post({ source: 'eas-build-log', build: BUILD }, AGENT_JWT), d)).json<Answer>();
    expect(answer.lines).toEqual(['t1\tINSTALL_PODS\t[!] CocoaPods could not find', 'plain line']);
    expect(answer.note).toContain('pod install failed');
    expect(d.calls.some((c) => c.url.includes('evil'))).toBe(false);
  });

  it('reads a job\'s log in this repository only', async () => {
    const d = await deps(() => 'step 1\nstep 2');
    expect((await handleLogs(post({ source: 'github-job-log', job: '../../x' }, TOKEN), d)).status).toBe(400);
    const answer = await (await handleLogs(post({ source: 'github-job-log', job: '123' }, TOKEN), d)).json<Answer>();
    expect(answer.lines).toEqual(['step 1', 'step 2']);
    expect(d.calls[0]!.url).toBe('https://api.github.com/repos/o/r/actions/jobs/123/logs');
  });

  it('answers a read of a run, job or build that is not there with the provider\'s 4xx, not a server error (LAN-327)', async () => {
    const asked = async (code: number, body: unknown) => {
      const d = await deps(() => ({}));
      d.fetcher = (async () => new Response('{"message":"Not Found"}', { status: code })) as typeof fetch;
      const res = await handleLogs(post(body, AGENT_JWT), d);
      return { status: res.status, error: (await res.json<Answer>()).error };
    };
    expect(await asked(404, { source: 'github-api', path: 'actions/runs/1/jobs' })).toEqual({ status: 404, error: expect.stringContaining('HTTP 404') });
    expect((await asked(404, { source: 'github-job-log', job: '1' })).status).toBe(404);
    expect((await asked(410, { source: 'github-job-log', job: '1' })).status).toBe(410);
    expect((await asked(422, { source: 'github-api', path: 'actions/runs?status=nonsense' })).status).toBe(422);
    expect((await asked(404, { source: 'worker-build-log', build: BUILD })).status).toBe(404);
    // A refused key, a rate limit or a failure of the provider is the gate's trouble, and stays a server error.
    for (const code of [401, 403, 429, 500, 503]) {
      expect((await asked(code, { source: 'github-api', path: 'actions/runs' })).status, String(code)).toBe(502);
      expect((await asked(code, { source: 'github-job-log', job: '1' })).status, String(code)).toBe(502);
    }
  });
});

describe('redact and tail', () => {
  it('keeps ids, codes and times, and takes out what could name a person or open something', () => {
    expect(redact('install 0f1e2d3c-4b5a-4968-8776-655443322110 E-7K2Q01 at 2026-11-22T10:00:00Z size 5292797'))
      .toBe('install 0f1e2d3c-4b5a-4968-8776-655443322110 E-7K2Q01 at 2026-11-22T10:00:00Z size 5292797');
    expect(redact('Bearer abc.def password: "hunter2" eyJhbGciOi.eyJzdWIi.sig call +1 555 123 4567 key=Zx9'))
      .toBe('Bearer [hidden] password: "[hidden]" [jwt] call [number] key=[hidden]');
    expect(redact('sig a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8 end')).toBe('sig [long value] end');
    expect(redact('key not found in node_modules/expo-router/build/fork/useLinking')).toBe('key not found in node_modules/expo-router/build/fork/useLinking');
  });

  it('takes out a person\'s name in the sign-in log\'s JSON, however its quotes are escaped', () => {
    const entry = JSON.stringify({ action: 'login', actor_id: 'a1', actor_name: 'Ann "Bo" Lee', actor_username: 'ann@example.org', user_metadata: { full_name: 'Ann Lee', picture: 'https://x.example/ann.jpg' } });
    for (const line of [entry, JSON.stringify({ event_message: entry }), JSON.stringify({ m: JSON.stringify({ event_message: entry }) })]) {
      const out = redact(line);
      expect(out).not.toMatch(/Ann|Bo|Lee|example/);
      expect(out).toMatch(/action[\\"]+:[\\"]+login/);
    }
  });

  it('takes out the values of a query in the database\'s log, and keeps its shape and its error', () => {
    expect(redact('new row violates check constraint "x" DETAIL: Failing row contains (1, Ann Lee, my words (here)).')).toBe('new row violates check constraint "x" DETAIL: Failing row contains ([hidden])');
    expect(redact('Key (display_name)=(Ann (Bo) Lee) already exists.')).toBe('Key (display_name)=([hidden]) already exists.');
    expect(redact('invalid input syntax for type uuid: "Ann Lee"')).toBe('invalid input syntax for type uuid: "[hidden]"');
    expect(redact("parameters: $1 = 'Ann''s words', $2 = '7'")).toBe("parameters: $1 = '[hidden]', $2 = '[hidden]'");
    expect(redact("update public.profiles set display_name = 'Ann Lee' where id = $1")).toBe("update public.profiles set display_name = '[hidden]' where id = $1");
    expect(redact('code: 42501, "code":"PGRST" code=123456 code=404')).toBe('code: 42501, "code":"PGRST" code=[hidden] code=404');
  });

  it('keeps the newest lines', () => {
    const lines = Array.from({ length: LOGS_MAX_LINES + 5 }, (_, i) => String(i));
    const t = tail(lines);
    expect(t.truncated).toBe(true);
    expect(t.lines[0]).toBe('5');
  });
});
