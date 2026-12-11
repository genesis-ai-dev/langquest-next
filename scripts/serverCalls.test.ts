import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { FIELD_PROFILES, brokenCalls, callsAt, callsIn, missing, phoneCalls, releaseBranch, schemaAfter, serverHere, serverOfMain, supportedBuilds, versionFloors } from './server-calls.mjs';

/** A release branch deploys no server, so its code's calls are on main's (decisions.md 155). */
const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim();
const serverForThisBranch = () => (releaseBranch(process.env, branch) ? serverOfMain() : serverHere());

/**
 * Every server call that a supported store build makes, in its own code or
 * in an OTA update sent to it, has to still be there (scripts/server-calls.mjs,
 * decisions.md 151). These hold the parts of that check: what counts as a
 * call, what the migrations leave, and how a broken call is named.
 */

// That the store build guard holds the same two is in storeBuildGuard.test.ts: a copy onto a
// release branch takes this file from main, but not the guard (scripts/release-branches.mjs MACHINERY).
describe('the builds whose calls are held', () => {
  it('are the store build\'s and the carried build\'s (docs/nearby-sync-plan.md 14.4)', () => {
    expect(FIELD_PROFILES).toEqual(['production', 'carried']);
  });
});

describe('the builds whose calls the server keeps', () => {
  const build = (platform: string, n: number, version?: string) => ({ platform, build: n, version, commit: `c${n}`, at: '' });
  const builds = [build('ios', 50, '2026.1201.900'), build('ios', 45, '2026.1101.900'), build('ios', 40, '2026.1001.900'), build('android', 30, '2026.1110.900'), build('android', 20), build('ios', 30, '1.0.0')];
  const listed = { oldestSupported: { ios: 33, android: 13 }, retired: [{ platform: 'ios', build: 45 }] };
  const numbers = (kept: { platform: string; build: number }[]) => kept.map((b) => `${b.platform} ${b.build}`);

  it('are from the oldest supported on, less the retired ones', () => {
    expect(numbers(supportedBuilds(builds, listed))).toEqual(['ios 50', 'ios 40', 'android 30', 'android 20']);
  });

  it('leave out a build below its platform\'s lowest version that may still sync, and keep one with no version', () => {
    const floors = { ios: '2026.1101.900', android: '2026.1110.900' };
    expect(numbers(supportedBuilds(builds, { ...listed, floors }))).toEqual(['ios 50', 'android 30', 'android 20']);
  });

  it('read the floors from production\'s Worker, or none when it cannot say', async () => {
    const answer = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    const floors = { floors: [{ platform: 'ios', minVersion: '2026.1101.900', nextMinVersion: null, nextMinAt: null }, { platform: 'android', minVersion: '0', nextMinVersion: null, nextMinAt: null }] };
    expect(await versionFloors('https://x/api/version-floor', answer(floors))).toEqual({ ios: '2026.1101.900', android: '0' });
    expect(await versionFloors('https://x/api/version-floor', answer({ floors: null }, 503))).toBeNull();
    expect(await versionFloors('https://x/api/version-floor', answer({ floors: [floors.floors[0]] }))).toBeNull();
    expect(await versionFloors('https://x/api/version-floor', (async () => { throw new Error('offline'); }) as unknown as typeof fetch)).toBeNull();
  });
});

describe('the calls in some code', () => {
  it('reads database functions, tables, Edge Functions and Worker routes', () => {
    const code = `
      supabase.rpc('pull_events', { p_stream: s });
      supabase.from('profiles').select('id');
      supabase.storage.from('audio').upload(x);
      Array.from({ length: 3 });
      supabase.functions.invoke('send-invite', { body });
      invokeFunction('join', body);
      fetch(\`\${api()}/api/blob-urls/\${key}\`);
    `;
    expect([...callsIn(code)].sort()).toEqual(['from:profiles', 'invoke:join', 'invoke:send-invite', 'route:blob-urls', 'rpc:pull_events']);
  });

  it('finds about as many in the code on this branch as the app makes today', () => {
    const calls = [...callsAt('HEAD')];
    expect(calls.filter((c) => c.startsWith('rpc:')).length).toBeGreaterThan(40);
    expect(calls).toContain('route:blobs');
  });

  it('finds every call in the code on this branch on the server that it reaches', () => {
    expect(missing(callsAt('HEAD'), serverForThisBranch())).toEqual([]);
  });
});

describe('a release branch', () => {
  it('is a pull request\'s base, or the checkout\'s branch, for release branches and copies onto them only', () => {
    expect(releaseBranch({ GITHUB_BASE_REF: 'release/ios' }, 'copy/ios/abbde04c-fc0760f0')).toBe('release/ios');
    expect(releaseBranch({}, 'copy/android/253640c7')).toBe('copy/android/253640c7');
    expect(releaseBranch({}, 'release/android')).toBe('release/android');
    expect(releaseBranch({ GITHUB_BASE_REF: 'main' }, 'claude/x')).toBeNull();
    expect(releaseBranch({}, 'main')).toBeNull();
    expect(releaseBranch({}, 'release-notes')).toBeNull();
  });

  it('reads main\'s server from git, which has what main\'s code calls', () => {
    const main = serverOfMain('HEAD');
    expect(main.schema.function.size).toBeGreaterThan(40);
    expect(main.route('blobs')).toBe(true);
    expect(missing(callsAt('HEAD'), main)).toEqual(missing(callsAt('HEAD'), serverHere()));
  });
});

describe('what the migrations leave', () => {
  it('adds what is created and takes away what is dropped or renamed', () => {
    const have = schemaAfter([
      `create table public.a (id int); create table if not exists b (id int);
       create or replace function public.f(p int) returns int as $$ select 1 $$ language sql;
       create function g() returns int as $$ select 1 $$ language sql;
       create view v as select 1; create materialized view mv as select 1;`,
      `-- drop function f(int);  (a comment, not a drop)
       drop function if exists public.g();
       alter table a rename to a2;
       drop view if exists v, mv;`,
    ]);
    expect([...have.function].sort()).toEqual(['f']);
    expect([...have.relation].sort()).toEqual(['a2', 'b']);
  });

  it('reads the migrations on this branch', () => {
    const { schema } = serverHere();
    expect(schema.function.has('pull_events') || schema.function.size > 40).toBe(true);
    expect(schema.relation.has('profiles')).toBe(true);
  });
});

describe('a broken call', () => {
  const server = {
    schema: { function: new Set(['kept']), relation: new Set(['profiles']) },
    edgeFunction: (name: string) => name === 'join',
    route: (name: string) => name === 'blobs',
  };
  const builds = [
    { platform: 'android', build: 25, commit: 'c25' },
    { platform: 'android', build: 23, commit: 'c23' },
  ];

  it('is named with the newest store build whose own code makes it', () => {
    const byBuild = new Map([
      ['c25', new Set(['rpc:kept', 'rpc:gone'])],
      ['c23', new Set(['rpc:gone', 'route:bible'])],
    ]);
    expect(brokenCalls({ byBuild, added: new Map() }, builds, server)).toEqual([
      { call: 'rpc:gone', build: builds[0], commit: undefined },
      { call: 'route:bible', build: builds[1], commit: undefined },
    ]);
  });

  it('is named with its OTA update when no build has it in its own code', () => {
    const byBuild = new Map([['c25', new Set<string>()], ['c23', new Set<string>()]]);
    expect(brokenCalls({ byBuild, added: new Map([['from:old_view', 'abc']]) }, builds, server)).toEqual([
      { call: 'from:old_view', build: undefined, commit: 'abc' },
    ]);
  });
});

describe('the calls an OTA update brought', () => {
  // PR 980 merged with a merge commit; a commit on its branch added languoid_requests_of and a later one took it out.
  const merge = '5f70c6709fdee451fa67bcae7c5c859b307d3ce2';
  const known = (() => {
    try { execFileSync('git', ['cat-file', '-e', `${merge}^{commit}`], { stdio: 'ignore' }); return true; } catch { return false; }
  })();

  it.skipIf(!known)('are what each merge brought to main, never what a merged branch added and took out again', () => {
    const { added } = phoneCalls(`${merge}^1`, [], merge);
    expect(added.has('rpc:languoid_request_send')).toBe(true);
    expect(added.has('rpc:languoid_requests_of')).toBe(false);
    expect(added.has('rpc:languoid_request_withdraw')).toBe(false);
  });
});
