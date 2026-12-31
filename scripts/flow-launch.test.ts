import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { answerOf, askOf, branchOf, claudeArgs, flowOf, inOrder, open, pullOf, sameFlow, writesCode } from './flow-launch.mjs';
import { codeNeeds } from './flow-code.mjs';
import { FLOW as SAMPLE } from './testFlow';

/** The GitHub machine's side of "Apply" on the ops dashboard's map (scripts/flow-launch.mjs): no Claude and no network here. */

type Any = Record<string, any>;
const ID = '11111111-1111-4111-8111-111111111111';
const today = SAMPLE as unknown as Any;
const draft = (to: (stage: (id: string) => Any) => void): Any => { const next = structuredClone(today); to((id) => next.stages.find((s: Any) => s.id === id)); return next; };
const question = { name: 'Draft 3', what: ['Claude tries 2 times, not 3 (LAN-12).'], issues: [{ issue: 'LAN-12', stage: 'fix', from: 'night', title: 'A name' }] };

describe('a draft as the approved flow', () => {
  it('is today\'s file with only the differences in it, and the id of its launch', () => {
    // The page gives the draft with its keys in another order, and the rules without their ids.
    const map = draft((s) => { s('fix').settings.tries = '2'; for (const g of s('who').rules) for (const r of g.any) delete r.is; });
    map.stages = map.stages.map((s: Any) => Object.fromEntries(Object.entries(s).reverse()));
    const flow = flowOf(today, { ...map, placedFrom: {}, hidden: ['x'] }, ID);
    const { launch, ...rest } = flow;
    expect(launch).toBe(ID);
    const lines = (v: unknown) => JSON.stringify(v, null, 2).split('\n');
    const was = lines(today), is = lines(rest);
    expect(is.filter((l, i) => l !== was[i])).toEqual([expect.stringContaining('"tries": "2"')]);
    expect(codeNeeds(today as never, flow)).toEqual([]);
    // The next draft starts from this file, and gets its own id.
    expect(flowOf(flow, flow, 'next').launch).toBe('next');
  });

  it('keeps the order of what is there, and puts what is new last', () => {
    expect(JSON.stringify(inOrder({ a: 1, b: { c: 1, d: 2 }, l: [{ id: 'x', n: 1 }] }, { new: 1, l: [{ n: 3, id: 'x' }], b: { d: 2, c: 1 }, a: 2 }))).toBe('{"a":2,"b":{"c":1,"d":2},"l":[{"id":"x","n":3}],"new":1}');
  });

  it('lets Claude say which rule new words mean, and nothing else', () => {
    const map = draft((s) => { s('may').rules[0].any[0].text = 'Other words'; });
    const flow = flowOf(today, map, ID);
    const named = structuredClone(flow);
    named.stages.find((s: Any) => s.id === 'may').rules[0].any[0].is = 'paths';
    expect(sameFlow(flow, named)).toBe(true);
    named.stages.find((s: Any) => s.id === 'fix').settings.tries = '9';
    expect(sameFlow(flow, named)).toBe(false);
  });
});

describe('Claude\'s check', () => {
  it('gives Claude the differences, the code that is necessary, the issues and the failed tests', () => {
    const ask = askOf({ question, needs: ['"X" is a new stage.'], failures: [{ job: 'unit', steps: ['Tests'], log: 'expected 3' }] });
    for (const words of ['1. Claude tries 2 times', '- "X" is a new stage.', '"issue":"LAN-12"', 'expected 3']) expect(ask).toContain(words);
    expect(askOf({ question: { ...question, issues: [] }, needs: [] })).toMatch(/None: the code reads[\s\S]*None\.$/);
  });

  it('takes a red or a green light with its reasons, or nothing', () => {
    expect(answerOf('{"light":"green","why":"Good","list":["a",2,""],"code":"","moves":[{"issue":"LAN-1"},5]}')).toEqual({ light: 'green', why: 'Good', list: ['a'], code: '', moves: [{ issue: 'LAN-1' }] });
    expect(answerOf('{"light":"red","why":"Bad","list":["a"],"moves":[]}')).toEqual({ light: 'red', why: 'Bad', list: ['a'] });
    for (const bad of ['', '{}', '{"light":"amber","why":"x"}', '{"light":"green"}', '{"light":"red","why":"x","list":[]}']) expect(answerOf(bad)).toBeNull();
  });

  it('lets Claude run the tests, but no other command, and sees when it writes code', () => {
    const args = claudeArgs();
    const may = args[args.indexOf('--allowedTools') + 1]!.split(',');
    expect(may).not.toContain('Bash');
    expect(may.join()).not.toMatch(/curl|gh |git push|git commit|WebFetch/);
    const uses = (name: string, file: string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input: { file_path: file } }] } });
    expect([uses('Edit', '/w/scripts/flow-code.mjs'), uses('Write', '/w/.flow/answer.json'), uses('Read', '/w/x')].map(writesCode)).toEqual([true, false, false]);
  });

  it('names no issue and no person in the public pull request', () => {
    const { title, body } = pullOf({ question, answer: { light: 'green', why: 'LAN-3 waits. Ask @someone.', list: ['lan-4 closes.'], code: '' }, needs: [], id: ID });
    expect(title).toBe('The approved flow: Draft 3');
    expect(body).not.toMatch(/LAN-\d|@someone|A name/i);
    expect(body).toContain(ID);
    expect(open('a\n# b')).toBe('a # b');
    expect(branchOf(ID)).toBe('flow/11111111');
  });
});

describe('flow.yml', () => {
  const yml = readFileSync(new URL('../.github/workflows/flow.yml', import.meta.url), 'utf8');
  const job = (name: string) => new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z]+:\\n|$)`).exec(yml)![1]!;

  it('gives the token that opens and merges pull requests only to jobs that run nothing of the change', () => {
    expect(job('check')).not.toMatch(/RELEASE_APP|contents: write/);
    for (const name of ['open', 'decide']) { expect(job(name)).toContain('RELEASE_APP'); expect(job(name)).not.toMatch(/npm |npx |CLAUDE/); }
  });
  it('loads its scripts before the patch is in the checkout', () => {
    const code = readFileSync(new URL('./flow-launch.mjs', import.meta.url), 'utf8');
    const opens = code.slice(code.indexOf('async function openPullRequest'), code.indexOf('async function approve'));
    expect(opens.lastIndexOf('import(')).toBeLessThan(opens.indexOf("'apply'"));
  });
});
