import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AGENT_NOTE, expandImports, repoRules, RULES_MAX } from './repo-rules.mjs';
import { withRules } from './research-run.mjs';

/**
 * A dashboard agent's session gets the repository's rules that a coding thread reads at start
 * (docs/decisions/2026-12-14-agents-read-the-repository-rules.md).
 */
describe('the repository\'s rules for an agent', () => {
  it('are this repository\'s CLAUDE.md with AGENTS.md in the place of its import', () => {
    const rules = repoRules(resolve(__dirname, '..'));
    expect(rules.startsWith(AGENT_NOTE)).toBe(true);
    expect(rules).toContain('# Agent instructions for langquest-next');
    expect(rules).toContain('## Ask the developer first');
    expect(rules).not.toMatch(/^@AGENTS\.md$/m);
  });

  it('read each import once, only inside the repository, and skip a missing file', () => {
    const root = mkdtempSync(join(tmpdir(), 'rules-'));
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, 'CLAUDE.md'), 'top\n@docs/a.md\n@missing.md\n@../outside.md\n');
    writeFileSync(join(root, 'docs', 'a.md'), 'a\n@b.md\n@../CLAUDE.md\n');
    writeFileSync(join(root, 'docs', 'b.md'), 'b');
    expect(expandImports(root, 'CLAUDE.md').split('\n').filter(Boolean)).toEqual(['top', 'a', 'b']);
  });

  it('use AGENTS.md when there is no CLAUDE.md, cut a very long file, and are empty with neither', () => {
    const root = mkdtempSync(join(tmpdir(), 'rules-'));
    expect(repoRules(root)).toBe('');
    writeFileSync(join(root, 'AGENTS.md'), 'x'.repeat(RULES_MAX + 10));
    const rules = repoRules(root);
    expect(rules).toContain('from AGENTS.md');
    expect(rules).toContain('[cut: read the rest in AGENTS.md]');
  });

  it('come before each research session\'s own system prompt', () => {
    const s = withRules('THE TOPIC', resolve(__dirname, '..'));
    expect(s.indexOf('# Agent instructions for langquest-next')).toBeLessThan(s.indexOf('THE TOPIC'));
    expect(withRules('THE TOPIC', mkdtempSync(join(tmpdir(), 'rules-')))).toBe('THE TOPIC');
  });
});
