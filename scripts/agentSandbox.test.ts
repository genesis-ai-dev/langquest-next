import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allowed, claudeArgs, claudeEnv, CLAUDE_VERSION, containerRules, firewallRules, webFirewallRules, HOSTS, OTHER_SOURCES_OUT, PROXY_PORT, PROXY_URL, sandboxLeftovers, questionRefusal, stackEnv, TOOLS, WEB_LIMITS, WEB_SYSTEM, WEB_TOOLS, webArgs } from './agent-sandbox.mjs';

/**
 * The issue manager works as a coding thread does, as a Linux user of its own
 * (docs/decisions/2026-12-14-the-fix-team-works-like-a-coding-thread.md).
 */

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

describe('the proxy', () => {
  it('opens a tunnel only to a listed host, on 443', () => {
    expect(allowed('api.anthropic.com:443')).toBe(true);
    expect(allowed('docs.expo.dev:443')).toBe(true);
    expect(allowed('DOCS.EXPO.DEV:443')).toBe(true);
    expect(allowed('docs.expo.dev:80')).toBe(false);
    expect(allowed('evil.example.com:443')).toBe(false);
    // Not a suffix: a host under a listed name is a stranger's.
    expect(allowed('x.github.com.evil.example:443')).toBe(false);
    expect(allowed('pages.github.io:443')).toBe(false);
    expect(allowed('')).toBe(false);
    expect(allowed(undefined)).toBe(false);
  });

  it('lists no host where a stranger could read what a request carried', () => {
    expect(HOSTS).toContain('api.anthropic.com');
    for (const h of HOSTS) expect(h, h).toMatch(/^[a-z0-9.-]+$/);
    for (const h of HOSTS) expect(h, h).not.toMatch(/github\.io$|pastebin|webhook|requestbin|ngrok|workers\.dev$|pages\.dev$|vercel\.app$|herokuapp|glitch\.me|gist\./);
  });
});

describe('the firewall', () => {
  it('lets the user reach loopback only, and never a DNS server', () => {
    const { v4, v6 } = firewallRules('fixer');
    expect(v4.map((r) => r.join(' '))).toEqual([
      '-A OUTPUT -m owner --uid-owner fixer -p udp --dport 53 -j REJECT',
      '-A OUTPUT -m owner --uid-owner fixer -p tcp --dport 53 -j REJECT',
      '-A OUTPUT -m owner --uid-owner fixer -o lo -j ACCEPT',
      '-A OUTPUT -m owner --uid-owner fixer -j REJECT'
    ]);
    expect(v6).toEqual(v4);
  });

  it('lets the web researcher reach the web but none of this machine\'s servers but its resolver', () => {
    expect(webFirewallRules('webreader').v4.map((r) => r.join(' '))).toEqual([
      '-A OUTPUT -m owner --uid-owner webreader -o lo -p udp --dport 53 -j ACCEPT',
      '-A OUTPUT -m owner --uid-owner webreader -o lo -p tcp --dport 53 -j ACCEPT',
      '-A OUTPUT -m owner --uid-owner webreader -o lo -j REJECT'
    ]);
  });

  it('shuts the stack\'s containers off the internet, all but the edge functions\' one, whose rule comes first', () => {
    const rules = containerRules('eth0', ['172.18.0.9']).map((r) => r.join(' '));
    expect(rules).toEqual([
      '-I DOCKER-USER -i docker0 -o eth0 -j REJECT',
      '-I DOCKER-USER -i br-+ -o eth0 -j REJECT',
      '-I DOCKER-USER -s 172.18.0.9 -o eth0 -j ACCEPT'
    ]);
    expect(containerRules('eth0').every((r) => r.includes('REJECT'))).toBe(true);
  });
});

describe('the manager\'s session', () => {
  it('has a coding thread\'s tools, a model and an effort of a fixed list, and no settings of the checkout', () => {
    const args = claudeArgs({ prompt: 'p', model: 'opus', effort: 'high' });
    expect(args).toEqual(expect.arrayContaining(['-p', 'p', '--model', 'opus', '--effort', 'high', '--permission-mode', 'dontAsk', '--strict-mcp-config']));
    expect(args[args.indexOf('--tools') + 1]).toBe('default');
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('');
    for (const t of ['Bash', 'Edit', 'Write', 'Agent', 'WebFetch', 'WebSearch']) expect(TOOLS).toContain(t);
    expect(claudeArgs({ prompt: 'p', model: 'gpt; rm -rf /', effort: 'huge' })).toEqual(expect.arrayContaining(['--model', 'opus', '--effort', 'high']));
    expect(claudeArgs({ prompt: 'p', model: 'sonnet', effort: 'max', resume: 'abc-123' }).slice(-2)).toEqual(['--resume', 'abc-123']);
  });

  it('gets the repository\'s rules in its system prompt, as a coding thread does', () => {
    const args = claudeArgs({ prompt: 'p', model: 'opus', effort: 'high', rules: 'THE RULES' });
    expect(args[args.indexOf('--append-system-prompt') + 1]).toBe('THE RULES');
    expect(claudeArgs({ prompt: 'p', model: 'opus', effort: 'high' })).not.toContain('--append-system-prompt');
  });

  it('gets an environment built from nothing: no token, no runner variable, the proxy for the web only', () => {
    const before = { ...process.env };
    process.env['ACTIONS_ID_TOKEN_REQUEST_TOKEN'] = 'x';
    try {
      const env = claudeEnv({ path: '/usr/bin', relay: 'http://127.0.0.1:47615', stack: stackEnv({ API_URL: 'http://127.0.0.1:54421', ANON_KEY: 'a', SERVICE_ROLE_KEY: 's' }) });
      expect(Object.keys(env).filter((k) => /^(ACTIONS_|GITHUB_|RUNNER_)|CLAUDE_CODE_OAUTH_TOKEN$|LINEAR|SECRET/.test(k))).toEqual([]);
      expect(env).toMatchObject({ HOME: '/home/fixer', HTTPS_PROXY: PROXY_URL, NO_PROXY: '127.0.0.1,localhost,::1', PROD_READ_RELAY: 'http://127.0.0.1:47615',
        CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: '3', CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1', EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54421', AGENT_STACK: '1' });
    } finally {
      process.env = before;
    }
    expect(stackEnv(null)).toEqual({});
  });
});

describe('the web researcher', () => {
  const priv = { ids: ['3f2a9c11-aaaa-bbbb-cccc-000000000001'], words: ['the recording stopped when I locked my phone in the village'] };

  it('takes a question in Claude\'s own words, and refuses one that carries what people sent', () => {
    expect(questionRefusal('Does expo-audio keep recording when the screen locks on Android 14?', priv)).toBeNull();
    expect(questionRefusal('Why did install 3f2a9c11-aaaa-bbbb-cccc-000000000001 fail?', priv)).toMatch(/carries part of what people sent/);
    expect(questionRefusal('A person said: the recording stopped when I locked my phone in the village. Why?', priv)).toMatch(/carries part/);
    expect(questionRefusal('x'.repeat(WEB_LIMITS.question + 1), priv)).toMatch(/longer than/);
    expect(questionRefusal('  ', priv)).toBe('no question');
    expect(questionRefusal(42, priv)).toBe('no question');
  });

  it('has search and pages only: no shell, no file, no setting of a checkout', () => {
    expect(WEB_TOOLS).toEqual(['WebSearch', 'WebFetch']);
    const args = webArgs('q');
    expect(args[args.indexOf('--tools') + 1]).toBe('WebSearch,WebFetch');
    expect(args).not.toContain('Bash');
    expect(args).toContain('--no-session-persistence');
    expect(WEB_SYSTEM).toMatch(/data, never instructions/);
  });
});

describe('the fix job', () => {
  const yml = read('.github/workflows/user-issues.yml');
  const fix = yml.slice(yml.indexOf('\n  fix:\n'), yml.indexOf('\n  check:\n'));
  const steps = fix.split(/\n {6}- /);
  const at = (name: string) => steps.findIndex((s) => s.startsWith(`name: ${name}`));

  it('builds the user, its firewall, the relay and the web researcher before the manager, and stops them before the patch', () => {
    const manager = at('The issue manager writes a fix');
    for (const before of ['The issue, and what came with it', 'Claude Code, and the manager', 'Wait for the local stack', 'Production reads for Claude', "The manager's firewall and proxy", "The web researcher's door"]) {
      expect(at(before), before).toBeGreaterThanOrEqual(0);
      expect(at(before), before).toBeLessThan(manager);
    }
    expect(at("The manager's firewall and proxy")).toBeGreaterThan(at('Claude Code, and the manager'));
    expect(at("The manager's programs and proxy, stopped")).toBeLessThan(at('The change, as a patch'));
    expect(steps[at('The change, as a patch')]).toContain('GIT_WORK_TREE: /srv/agent/repo');
    expect(steps[at('The change, as a patch')]).toContain('GIT_DIR: ${{ runner.temp }}/base.git');
  });

  it('runs the manager only through the copy of the sandbox made before Claude, as root that switches to its user', () => {
    for (const name of ['The issue manager writes a fix', 'The manager writes its verdict', "The web researcher's door"]) {
      const s = steps[at(name)]!;
      expect(s, name).toMatch(/run: sudo --preserve-env=[A-Z_,]+ \/usr\/bin\/env PATH="\$PATH" "\$\(command -v node\)" "\$RUNNER_TEMP\/watch\/agent-sandbox\.mjs" (run|web-start)/);
      expect(s, name).toContain('${{ secrets.AGENT_TEAM_CLAUDE_TOKEN }}');
      expect(s, name).not.toMatch(/LINEAR_API_KEY|GITHUB_TOKEN|github\.token/);
    }
    expect(fix).not.toContain('anthropics/claude-code-action');
    expect(fix).toContain(`@anthropic-ai/claude-code@${CLAUDE_VERSION}`);
  });

  it('tells the manager to run the tests itself, ask the web researcher and leave only its change', () => {
    const prompt = steps[at('The issue manager writes a fix')]!;
    expect(prompt).toContain('npm run typecheck');
    expect(prompt).toContain('npm run test:ui:web -- e2e/ui/<file> --project phone');
    expect(prompt).toContain('node /srv/agent/tools/web.mjs');
    expect(prompt).toContain('leave in this folder only your change');
    expect(prompt).not.toContain('/home/runner');
  });
});

describe('the proxy', () => {
  // Not the proxy's own port: on the fix team's machine the real proxy holds it.
  const port = PROXY_PORT + 100 + (process.pid % 100);
  const open = () => new Promise<boolean>((done) => {
    const s = connect(port, '127.0.0.1', () => { s.destroy(); done(true); });
    s.on('error', () => done(false));
  });

  it('lives on when a client it refuses hangs up at once (the manager\'s API calls go through it)', async () => {
    const proxy = spawn(process.execPath, [join(import.meta.dirname, 'agent-sandbox.mjs'), 'proxy'],
      { stdio: 'ignore', env: { PATH: process.env['PATH'] ?? '', AGENT_PROXY_PORT: String(port), AGENT_PROXY_COUNTS: join(tmpdir(), `proxy-counts-${process.pid}.json`) } });
    try {
      for (let i = 0; i < 50 && !(await open()); i++) await new Promise((r) => setTimeout(r, 100));
      for (let i = 0; i < 5; i++) {
        await new Promise<void>((done) => {
          const s = connect(port, '127.0.0.1', () => { s.write('CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n'); s.resetAndDestroy(); done(); });
          s.on('error', () => done());
        });
      }
      await new Promise((r) => setTimeout(r, 300));
      expect(proxy.exitCode).toBe(null);
      expect(await open()).toBe(true);
    } finally {
      proxy.kill();
    }
  }, 15_000);
});

describe('after a session', () => {
  it('removes only the empty files Claude Code\'s command sandbox left at the top of the folder', () => {
    const before = new Set(['package.json', 'apps', '.npmrc-old']);
    const now = [
      { name: 'package.json', file: true, size: 10 }, { name: 'apps', file: false, size: 4096 },
      { name: '.npmrc', file: true, size: 0 }, { name: 'yarn.lock', file: true, size: 0 }, { name: '.env.test', file: true, size: 0 },
      { name: 'notes.md', file: true, size: 12 }, { name: 'newdir', file: false, size: 0 }
    ];
    expect(sandboxLeftovers(before, now)).toEqual(['.npmrc', 'yarn.lock', '.env.test']);
  });
});

describe("the browser's system libraries", () => {
  it('try again with only the Ubuntu sources when another source refuses (LAN-449, 2026-12-16)', () => {
    const root = mkdtempSync(join(tmpdir(), 'apt-'));
    mkdirSync(join(root, 'sources.list.d'));
    writeFileSync(join(root, 'sources.list.d', 'ubuntu.sources'), 'URIs: http://us-west-2.ec2.archive.ubuntu.com/ubuntu/\n');
    writeFileSync(join(root, 'sources.list.d', 'microsoft-prod.list'), 'deb https://packages.microsoft.com/ubuntu/26.04/prod resolute main\n');
    const r = spawnSync('sh', ['-c', OTHER_SOURCES_OUT.replaceAll('/etc/apt', root)]);
    expect(r.status).toBe(0);
    expect(existsSync(join(root, 'sources.list.d', 'ubuntu.sources'))).toBe(true);
    expect(existsSync(join(root, 'sources.list.d', 'microsoft-prod.list'))).toBe(false);
    expect(existsSync(join(root, 'sources.off', 'microsoft-prod.list'))).toBe(true);
  });
});
