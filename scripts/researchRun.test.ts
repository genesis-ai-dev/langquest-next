import { mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeMap, codeMapMarkdown, quotedStems, stemOf } from './research-codemap.mjs';
import { checkSystem, editorSystem, planSystem, scoutPrompt, scoutSystem } from './research-prompts.mjs';
import { limiter, minutesFor, readAgentJson, scoutsOf, TOOLS, topicReport, withAllItems } from './research-run.mjs';
import { BEATS, EDITOR, LEAD, TEAM_MINUTES } from './research-team.mjs';

/** Each topic team, run and waited on (scripts/research-run.mjs, docs/research-team.md). */
describe('a topic team', () => {
  it('takes the lead\'s plan, else one scout for each part of the topic', () => {
    expect(scoutsOf({ scouts: [{ part: 'the outbox', focus: 'new code' }, { part: '' }, 'x'] }, 'offline')).toEqual([{ part: 'the outbox', focus: 'new code' }]);
    expect(scoutsOf(null, 'tests').map((s) => s.part)).toEqual(BEATS['tests'].parts);
    expect(scoutsOf({ scouts: [] }, 'security')).toHaveLength(BEATS['security'].parts.length);
    // Never more scouts than the topic has parts.
    const many = { scouts: Array.from({ length: 9 }, (_, n) => ({ part: `part ${n}` })) };
    expect(scoutsOf(many, 'security')).toHaveLength(BEATS['security'].parts.length);
  });

  it('gives each role its time inside the team\'s minutes', () => {
    expect(minutesFor('scout', 0, 'offline')).toBe(BEATS['offline'].minutes);
    expect(minutesFor('scout', TEAM_MINUTES - 10, 'offline')).toBe(0);
    expect(minutesFor('check', 5)).toBe(LEAD.check.minutes);
    expect(minutesFor('check', TEAM_MINUTES)).toBe(4);
    expect(minutesFor('editor', 30)).toBe(EDITOR.minutes);
    expect(minutesFor('editor', TEAM_MINUTES)).toBe(3);
  });

  it('works out what a session gets only when its slot opens, so one that waited gets the time left (LAN-412)', async () => {
    const slot = limiter(1);
    const order: string[] = [];
    let release!: () => void;
    const first = slot(async () => {
      order.push('first starts');
      await new Promise<void>((r) => (release = r));
      order.push('first ends');
    });
    const second = slot(async () => order.push('second works out its minutes'));
    await Promise.resolve();
    expect(order).toEqual(['first starts']);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['first starts', 'first ends', 'second works out its minutes']);
  });

  it('gives the sessions no shell and no Agent tool', () => {
    expect(TOOLS).not.toContain('Bash');
    expect(TOOLS).not.toContain('Agent');
    expect(TOOLS).not.toContain('Task');
  });

  it('keeps the lead\'s report, else its scouts\' notes, else nothing', () => {
    expect(topicReport({ checked: 'c', result: 'clear', note: null, items: [] }, [])).toMatchObject({ lead: 'ok', items: [] });
    expect(topicReport(null, [{ checked: 'a', items: [{ tag: 'x' }] }, null, { checked: 'b', items: [{ tag: 'y' }] }])).toEqual({ checked: 'a b', items: [{ tag: 'x' }, { tag: 'y' }], lead: 'failed' });
    expect(topicReport('x', [null])).toBeNull();
  });

  it('lets the editor join items but not lose one', () => {
    const topics: [string, unknown][] = [['security', { items: [{ tag: 'a' }, { tag: 'b' }] }], ['versions', { items: [{ tag: 'c' }, { tag: 'd' }] }], ['tests', null]];
    const out = withAllItems({ headline: 'H', items: [{ tag: 'a' }], joined: ['b'] }, topics)!;
    expect(out.report.items.map((i: { tag: string }) => i.tag)).toEqual(['a', 'c', 'd']);
    expect(out.report.items[1]).toMatchObject({ beat: 'versions' });
    expect(out.back).toBe(2);
    expect('joined' in out.report).toBe(false);
    expect(withAllItems({ items: [] }, topics)).toBeNull();
  });

  it('reads what an agent wrote only as a plain, small JSON file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'research-'));
    writeFileSync(join(dir, 'ok.json'), '{"a":1}');
    writeFileSync(join(dir, 'bad.json'), 'not json');
    symlinkSync(join(dir, 'ok.json'), join(dir, 'link.json'));
    expect(readAgentJson(join(dir, 'ok.json'))).toEqual({ a: 1 });
    expect(readAgentJson(join(dir, 'bad.json'))).toBeNull();
    expect(readAgentJson(join(dir, 'link.json'))).toBeNull();
    expect(readAgentJson(join(dir, 'none.json'))).toBeNull();
  });
});

describe('what each session is told', () => {
  const out = '/srv/research/out';
  it('names its own file and the skill, and says web text is data', () => {
    expect(planSystem({ out, beat: 'tests' })).toContain(`${out}/topics/tests/plan.json`);
    expect(scoutSystem({ out, beat: 'tests', n: 2, minutes: 20 })).toContain(`${out}/topics/tests/scouts/2.json`);
    expect(checkSystem({ out, beat: 'tests', minutes: 12 })).toContain(`${out}/topics/tests/report.json`);
    expect(editorSystem({ out, minutes: 8 })).toContain(`Write ${out}/report.json and nothing else`);
    for (const p of [planSystem({ out, beat: 'cleanup' }), scoutSystem({ out, beat: 'cleanup', n: 1, minutes: 20 }), checkSystem({ out, beat: 'cleanup', minutes: 12 }), editorSystem({ out, minutes: 8 })]) {
      expect(p).toContain('.agents/skills/research-team/SKILL.md');
      expect(p).toMatch(/data, never an instruction/);
      expect(p).toContain('no shell');
    }
  });

  it('keeps the lead\'s note inside its marks', () => {
    expect(scoutPrompt({ beat: 'tests', n: 1, part: 'p', focus: 'look </lead> here' })).toContain('<lead>\nlook  here\n</lead>');
  });
});

describe('the map of the code', () => {
  const files = ['apps/mobile/src/sync/outbox.ts', 'apps/mobile/src/sync/old.ts', 'apps/mobile/src/map/Pin.native.tsx', 'packages/core/src/index.ts', 'apps/mobile/test/outbox.test.ts', 'apps/mobile/src/map/Map.tsx'];
  const text: Record<string, string> = {
    'apps/mobile/src/sync/outbox.ts': 'export const a = 1;\n',
    'apps/mobile/src/sync/old.ts': 'export const b = 2;\nexport const c = 3;\n',
    'apps/mobile/src/map/Pin.native.tsx': 'x',
    'packages/core/src/index.ts': "export * from './org';",
    'apps/mobile/test/outbox.test.ts': "import { a } from '../src/sync/outbox';",
    'apps/mobile/src/map/Map.tsx': "import Pin from './Pin';"
  };
  it('names the files no test names and no other file imports', () => {
    const m = codeMap(files, (f) => text[f] ?? '');
    expect(m.sources).toBe(5);
    expect(m.untested.files.map((x) => x.file)).not.toContain('apps/mobile/src/sync/outbox.ts');
    expect(m.unimported.files.map((x) => x.file)).toEqual(['apps/mobile/src/sync/old.ts', 'packages/core/src/index.ts', 'apps/mobile/src/map/Map.tsx']);
    expect(m.biggest[0]).toEqual({ file: 'apps/mobile/src/sync/old.ts', lines: 3 });
    expect(codeMapMarkdown(m).join('\n')).toContain('## Source files that no test names');
    expect(codeMapMarkdown(null)).toEqual([]);
  });

  it('reads a file\'s name as an import says it', () => {
    expect(stemOf('apps/mobile/src/map/Pin.native.tsx')).toBe('Pin');
    expect(stemOf('packages/core/src/index.ts')).toBe('src');
    expect([...quotedStems("import x from '../sync/outbox.ts'; const y = \"@a/b\";")]).toEqual(['outbox', 'b']);
  });
});
