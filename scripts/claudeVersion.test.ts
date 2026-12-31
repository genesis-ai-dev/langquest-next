import { readdirSync, readFileSync } from 'node:fs';
import { CLAUDE_VERSION } from './agent-sandbox.mjs';

// Every agent asks for "opus" or "sonnet", and the version of Claude Code it runs says which model that is: on
// 2026-12-22 all of them still ran the 5.5 models, a day after 5.6, because each workflow pinned an older version
// (three different ones) and claude-code-action brought a fourth. One version moves them all.
const dir = new URL('../.github/workflows/', import.meta.url);
const workflows = readdirSync(dir).filter((f) => f.endsWith('.yml')).map((f) => ({ f, text: readFileSync(new URL(f, dir), 'utf8') }));

describe('the Claude Code the agents run', () => {
  it('is one version in every workflow', () => {
    const pins = workflows.flatMap(({ f, text }) => [...text.matchAll(/(?:@anthropic-ai\/claude-code@?|claude\.ai\/install\.sh \| bash(?: -s -- )?)([\w.-]*)/g)].map((m) => `${f} ${m[1]}`));
    expect(pins.length).toBeGreaterThan(10);
    expect(pins.filter((p) => !p.endsWith(` ${CLAUDE_VERSION}`))).toEqual([]);
  });

  it('is that one in every script that starts Claude itself', () => {
    const scripts = new URL('./', import.meta.url);
    const pins = readdirSync(scripts).filter((f) => f.endsWith('.mjs'))
      .flatMap((f) => [...readFileSync(new URL(f, scripts), 'utf8').matchAll(/@anthropic-ai\/claude-code@([\w.-]+)/g)].map((m) => `${f} ${m[1]}`));
    expect(pins).toContain(`claude-plan.mjs ${CLAUDE_VERSION}`);
    expect(pins.filter((p) => !p.endsWith(` ${CLAUDE_VERSION}`))).toEqual([]);
  });

  it('is that one, not the action\'s own, in each step that runs claude-code-action, which names its model', () => {
    let seen = 0;
    for (const { f, text } of workflows) {
      for (const job of text.split(/\n(?= {2}[\w-]+:\n)/)) {
        const steps = job.split(/\n {6}- /);
        steps.forEach((s, i) => {
          if (!s.includes('uses: anthropics/claude-code-action')) return;
          seen++;
          const where = `${f}: ${s.split('\n')[0]}`;
          const id = /path_to_claude_code_executable: \$\{\{ steps\.(\w+)\.outputs\.path \}\}/.exec(s)?.[1];
          expect(id, where).toBeTruthy();
          const install = steps.slice(0, i).find((x) => x.includes(`\n        id: ${id}\n`));
          expect(install, where).toContain(`https://claude.ai/install.sh | bash -s -- ${CLAUDE_VERSION}\n`);
          expect(s, where).toMatch(/claude_args: --model (opus|sonnet) /);
        });
      }
    }
    expect(seen).toBeGreaterThan(10);
  });
});
