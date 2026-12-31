import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANSWER_MAX, askedFor, AUDIENCE, cleanAnswer, EMAIL, fileFound, finalAnswers, finalVerdicts, FOUND, foundDescription, foundFor, linearFor, webAsks, WHY_MAX, wordsToMend } from './card-questions.mjs';
import { FOUND_LABEL } from './watch-model.mjs';
import { agentFamily } from './user-issues-text.mjs';
import { WHY_MAX as SERVER_WHY_MAX } from '../server/lineResolves';
import { QUESTION_MAX } from '../server/cardQuestions';
import { EMAIL as SERVER_EMAIL } from '../server/userIssues';
import { CARD_QUESTIONS_RULE } from '../apps/web/worker/cardQuestions';
import { READ_WORKFLOWS } from '../apps/admin/src/read';

/** The workflow that answers questions from the ops dashboard's cards (docs/decisions/2026-11-23-ask-claude-from-every-dashboard-card.md). */

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const A = '0e000000-0000-4000-8000-000000000001', B = '0e000000-0000-4000-8000-000000000002';
const questions = [
  { id: A, card: 'line:capacity-r2-class-a', page: 'storage', title: 'R2 class A', context: 'What people wrote can be here', text: 'What does it cost?', at: '', before: [] },
  { id: B, card: 'page:storage', page: 'storage', title: 'Storage and cost', context: '', text: 'Duplicates?', at: '', before: [] }
];

describe('the answers', () => {
  it('keep the Worker\'s limits', () => {
    expect(ANSWER_MAX).toBe(QUESTION_MAX.answer);
    expect(EMAIL.source).toBe(SERVER_EMAIL.source);
    expect(AUDIENCE).toBe(CARD_QUESTIONS_RULE.audience);
  });

  it('are cut to the limit, and dropped when they hold an address', () => {
    expect(cleanAnswer('  About $20.  ')).toBe('About $20.');
    expect(cleanAnswer('x'.repeat(ANSWER_MAX + 50))).toHaveLength(ANSWER_MAX);
    expect(cleanAnswer('Write to a@b.co')).toBeNull();
    expect(cleanAnswer('')).toBeNull();
    expect(cleanAnswer(7)).toBeNull();
  });

  it('give the web step the question and the draft, never the card\'s words', () => {
    const asks = webAsks(questions, [{ id: A, answer: 'Draft.', web: 'R2 prices today.' }, { id: B, answer: 'No.', web: null }]);
    expect(asks).toEqual([{ id: A, title: 'R2 class A', question: 'What does it cost?', lookUp: 'R2 prices today.', draft: 'Draft.' }]);
    expect(JSON.stringify(asks)).not.toContain('What people wrote');
    expect(webAsks(questions, null)).toEqual([]);
  });

  it('take the web step\'s answer first, else the first one, else none; and none at all when Claude wrote no file', () => {
    expect(finalAnswers(questions, [{ id: A, answer: 'Draft.' }], [{ id: A, answer: 'Whole answer.' }])).toEqual([
      { id: A, taken: false, result: 'answered', answer: 'Whole answer.' },
      { id: B, taken: false, result: 'none' }
    ]);
    expect(finalAnswers(questions, [{ id: A, answer: 'Draft.' }, { id: B, answer: 'Yes.' }], [{ id: A, answer: 'a@b.co' }])[0]).toEqual({ id: A, taken: false, result: 'answered', answer: 'Draft.' });
    expect(finalAnswers(questions, null, [])).toEqual([]);
  });
});

describe('the verdicts on resolved lines', () => {
  const resolves = [{ id: A }, { id: B }, { id: 'not-an-id' }];
  it('keep the Worker\'s limit', () => expect(WHY_MAX).toBe(SERVER_WHY_MAX));

  it('send Claude\'s verdict and reason, and none for a resolve without one, so it waits for the next check', () => {
    expect(finalVerdicts(resolves, [{ id: A, verdict: 'back', why: ' A new month. ' }])).toEqual([
      { id: A, verdict: 'back', why: 'A new month.' },
      { id: B, verdict: 'none' }
    ]);
    // No reason, an address, or a verdict off the list: none.
    expect(finalVerdicts(resolves, [{ id: A, verdict: 'same' }, { id: B, verdict: 'same', why: 'Ask a@b.co' }]).map((v) => v.verdict)).toEqual(['none', 'none']);
    expect(finalVerdicts(resolves, [{ id: A, verdict: 'maybe', why: 'x' }])[0]!.verdict).toBe('none');
    expect((finalVerdicts(resolves, [{ id: A, verdict: 'same', why: 'x'.repeat(WHY_MAX + 9) }])[0] as { why: string }).why).toHaveLength(WHY_MAX);
    // Claude wrote no file: each resolve waits.
    expect(finalVerdicts(resolves, null)).toEqual([{ id: A, verdict: 'none' }, { id: B, verdict: 'none' }]);
  });
});

describe('the workflow', () => {
  const yml = read('.github/workflows/card-questions.yml');

  it('is let in by the Worker\'s door and the read gate, from main', () => {
    expect(CARD_QUESTIONS_RULE.workflowRef).toBe('genesis-ai-dev/langquest-next/.github/workflows/card-questions.yml@refs/heads/main');
    expect(READ_WORKFLOWS).toContain('card-questions.yml');
    expect(yml).toContain('id-token: write');
  });

  it('copies its scripts before Claude, and runs them from the copy after', () => {
    const copy = yml.indexOf('cp scripts/card-questions.mjs scripts/card-questions-steps.mjs scripts/chosen-steps.mjs scripts/card-words.mjs scripts/watch-model.mjs scripts/prod-read.mjs scripts/prod-read-relay.mjs scripts/linear-sync.mjs scripts/linear-client.mjs scripts/gh.mjs scripts/issues-door.mjs scripts/claude-plan.mjs scripts/claude-usage.mjs "$RUNNER_TEMP/ask/"');
    expect(copy).toBeGreaterThan(0);
    expect(copy).toBeLessThan(yml.indexOf('anthropics/claude-code-action'));
    expect(yml).not.toMatch(/run: node scripts\//);
  });

  it('starts what sends Claude\'s steps to the page before Claude, and stops it after', () => {
    const at = (words: string) => yml.indexOf(words);
    expect(at('card-questions-steps.mjs" start .questions')).toBeGreaterThan(at('card-questions.mjs" fetch .questions'));
    expect(at('card-questions-steps.mjs" start .questions')).toBeLessThan(at('name: Claude answers'));
    expect(at('card-questions-steps.mjs" stop')).toBeGreaterThan(at('name: Claude answers'));
    expect(at('card-questions-steps.mjs" stop')).toBeLessThan(at('name: Claude looks them up'));
  });

  it('gives the first Claude a shell for git, the read gate and the word check only, and the second the web and no shell', () => {
    const steps = yml.split('\n      - ');
    const first = steps.find((s) => s.startsWith('name: Claude answers'))!;
    const second = steps.find((s) => s.startsWith('name: Claude looks them up'))!;
    expect(first).toContain('--allowedTools "Read,Glob,Grep,Write,Bash(git log:*),Bash(git show:*),Bash(node /home/runner/work/_temp/ask/prod-read.mjs:*),Bash(node /home/runner/work/_temp/ask/card-words.mjs:*)"');
    expect(first).toContain('card-words.mjs .questions/answers.json');
    expect(first).not.toMatch(/WebFetch|WebSearch/);
    expect(second).toContain('--allowedTools "Read,Write,WebFetch,WebSearch" --disallowedTools "Bash"');
    expect(second).toContain('.questions/web.json');
    expect(yml.match(/claude_code_oauth_token: \$\{\{ secrets\.AGENT_TEAM_CLAUDE_TOKEN \}\}/g)).toHaveLength(4);
    // The watch's own token is never here. The team's token also goes, as the environment name Claude Code reads,
    // to the two steps that ask whether the plan is full before they take anything (scripts/claude-plan.mjs).
    expect(yml).not.toContain('secrets.CLAUDE_CODE_OAUTH_TOKEN');
    expect(yml.match(/CLAUDE_CODE_OAUTH_TOKEN: \$\{\{ secrets\.AGENT_TEAM_CLAUDE_TOKEN \}\}/g)).toHaveLength(2);
    expect(yml.match(/CLAUDE_CODE_OAUTH_TOKEN/g)).toHaveLength(2);
  });

  it('takes no question and checks no resolved line while the Claude plan is full', () => {
    const steps = yml.split('\n      - ');
    const fetch = steps.find((s) => s.startsWith('name: The questions that wait'))!;
    const resolves = steps.find((s) => s.startsWith('name: The resolved lines to check'))!;
    expect(fetch).toContain('CLAUDE_CODE_OAUTH_TOKEN: ${{ secrets.AGENT_TEAM_CLAUDE_TOKEN }}');
    expect(resolves).toContain('CLAUDE_PLAN_FULL: ${{ steps.fetch.outputs.full }}');
    const script = readFileSync('scripts/card-questions.mjs', 'utf8');
    // The plan is asked before the questions are marked taken (which counts a try), and only when one waits.
    const asked = script.indexOf('const full = questions.length ? await planFull() : null;');
    expect(asked).toBeGreaterThan(0);
    expect(asked).toBeLessThan(script.indexOf("questions: questions.map((q) => ({ id: q.id, taken: true }))"));
    expect(script).toContain("output({ n: 0, full: 'true' });");
    expect(script).toContain('const full = resolves.length ? await planFull() : null;');
  });

  it('changes issues only in the step after both Claudes that sends the answers back, through the issues door', () => {
    const steps = yml.split('\n      - ');
    expect(yml).not.toContain('LINEAR_API_KEY');
    const keyed = steps.filter((s) => s.includes('card-questions.mjs" report'));
    expect(keyed).toHaveLength(1);
    expect(keyed[0]).toMatch(/^name: Make the changes to issues admins asked for, file what Claude found, and send the answers back/);
    expect(keyed[0]).toContain('card-questions.mjs" report');
    expect(keyed[0]).not.toContain('claude-code-action');
  });

  it('gives the Claude that checks resolved lines the same shell as the first, and no web', () => {
    const check = yml.split('\n      - ').find((s) => s.startsWith('name: Claude decides whether each problem came back'))!;
    expect(check).toContain('--allowedTools "Read,Glob,Grep,Write,Bash(git log:*),Bash(git show:*),Bash(node /home/runner/work/_temp/ask/prod-read.mjs:*)"');
    expect(check).not.toMatch(/WebFetch|WebSearch/);
    expect(check).toContain('.resolves/verdicts.json');
    expect(read('.agents/skills/card-questions/SKILL.md')).toContain('.resolves/verdicts.json');
  });

  it('mends the answers\' words before they go back, with a Claude that has only the word check', () => {
    const steps = yml.split('\n      - ');
    const at = (name: string) => steps.findIndex((s) => s.startsWith(`name: ${name}`));
    const mend = steps[at('Claude mends the answers\' words')];
    expect(steps[at('The words of the answers')]).toContain('card-questions.mjs" words .questions');
    expect(mend).toContain("steps.words.outputs.mend == '1'");
    expect(mend).toContain('--allowedTools "Read,Write,Bash(node /home/runner/work/_temp/ask/card-words.mjs:*)"');
    expect(mend).not.toMatch(/WebFetch|WebSearch|prod-read|LINEAR_API_KEY|PROD_READ_RELAY/);
    expect(at('Claude looks them up')).toBeLessThan(at('The words of the answers'));
    expect(at('Claude mends the answers\' words')).toBeLessThan(at('Make the changes to issues'));
  });

  it('has its skill', () => {
    expect(existsSync(new URL('../.agents/skills/card-questions/SKILL.md', import.meta.url))).toBe(true);
    expect(read('.agents/skills/card-questions/SKILL.md')).toContain('.questions/answers.json');
  });
});

// An admin asks for a change in Linear from a card ("LAN-158 is fixed now")
// (docs/decisions/2026-11-24-dashboard-claude-changes-linear-from-any-card.md).
describe('changes in Linear an admin asks for', () => {
  const C = '0e000000-0000-4000-8000-000000000003';
  const q = { id: C, card: 'page:tests', page: 'tests', title: 'Nightly tests', context: 'LAN-158 failed 3 nights', text: 'The iPhone one is fixed now.', at: '', before: [] };
  const fake = () => {
    const issue = { id: 'u', identifier: 'LAN-158', state: 'Todo', states: { Todo: 'a', Live: 'b' }, comments: [] as string[] };
    return { issue, api: { getIssue: async (id: string) => (id === 'LAN-158' ? issue : null), setState: async (i: typeof issue, to: string) => { i.state = to; }, update: async () => {}, comment: async (_: string, b: string) => { issue.comments.push(b); } } };
  };

  it('takes only issues the card or the question names', () => {
    expect(askedFor(q, { id: C, linear: [{ issue: 'LAN-158', status: 'Live' }, { issue: 'LAN-9', status: 'Canceled' }] })).toEqual({ changes: [{ issue: 'LAN-158', status: 'Live' }], refused: ['LAN-9'] });
    expect(askedFor({ ...q, context: '', text: 'Close LAN-9 too.' }, { id: C, linear: [{ issue: 'LAN-9', status: 'Canceled' }] }).changes).toHaveLength(1);
    expect(askedFor(q, { id: C, linear: [{ issue: 'LAN-158', comment: 'Ask a@b.org' }] }).changes).toEqual([]);
    expect(askedFor(q, { id: C, answer: 'x' })).toEqual({ changes: [], refused: [] });
  });

  it('makes them and puts what Linear did first in the answer', async () => {
    const { issue, api } = fake();
    const answers = [{ id: C, answer: 'The suite passed the last 2 nights.', web: null, linear: [{ issue: 'LAN-158', status: 'Live' }] }];
    const said = await linearFor([q], answers, api, 'https://run');
    expect(issue.state).toBe('Live');
    expect(finalAnswers([q], answers, [], said)[0]).toEqual({ id: C, taken: false, result: 'answered', answer: 'I set LAN-158 to Live.\n\nThe suite passed the last 2 nights.' });
  });

  it('changes nothing for an issue no one named, or with no Linear key', async () => {
    const { issue, api } = fake();
    expect((await linearFor([q], [{ id: C, answer: '', linear: [{ issue: 'LAN-9', status: 'Canceled' }] }], api)).get(C)).toBe('I did not change LAN-9: neither this card nor your question names it.');
    expect((await linearFor([q], [{ id: C, answer: '', linear: [{ issue: 'LAN-158', status: 'Live' }] }], null)).get(C)).toMatch(/cannot reach the issues/);
    expect(issue.state).toBe('Todo');
    expect(await linearFor([q], null, api)).toEqual(new Map());
  });
});

// What Claude finds while it answers goes to the fix team
// (docs/decisions/2026-12-15-ask-claude-sends-what-it-finds-to-the-fix-team.md).
describe('a problem Claude found, sent to the fix team', () => {
  const D = '0e000000-0000-4000-8000-000000000004';
  const q = { id: D, card: 'page:storage', page: 'storage', title: 'Storage and cost', context: 'What people wrote', text: 'Why does storage grow?', at: '', before: [] };
  const fix = {
    title: 'Translators upload each recording twice after a retry',
    problem: 'A translator records offline and syncs on a slow network. The app sends each recording again after a retry, so uploads take twice as long.',
    seen: 'The storage holds 412 pairs of the same file since 1 December.'
  };
  const fake = (open: { identifier: string; url: string } | null = null) => {
    const made: { title: string; labelIds: string[]; description: string }[] = [];
    return {
      made,
      api: {
        openByTitle: async () => open,
        teamLabel: async (name: string) => ({ teamId: 't', labelId: `label:${name}` }),
        create: async (input: { title: string; labelIds: string[]; description: string }) => { made.push(input); return { identifier: `LAN-${900 + made.length}`, url: '' }; }
      }
    };
  };

  it('takes a fix in card words that starts from the people, and nothing else', () => {
    expect(foundFor({ id: D, fix })).toEqual(fix);
    expect(foundFor({ id: D, answer: 'x' })).toBeNull();
    expect(foundFor({ id: D, fix: { ...fix, problem: 'The upload code sends twice.' } })).toBeNull();
    expect(foundFor({ id: D, fix: { ...fix, seen: 'Ask a@b.org' } })).toBeNull();
    expect(foundFor({ id: D, fix: { ...fix, title: 'Fix uploadBlob() in packages/sync/src/blobs.ts' } })).toBeNull();
  });

  it('files it with the label the watch takes, and says so first in the answer, never with the card\'s words', async () => {
    const { made, api } = fake();
    const answers = [{ id: D, answer: 'Storage grows because uploads repeat.', web: null, fix }];
    const said = await fileFound([q], answers, api, 'https://run');
    expect(made).toHaveLength(1);
    expect(made[0].labelIds).toEqual([`label:${FOUND_LABEL}`]);
    expect(made[0].description).toBe(foundDescription(fix, 'https://run'));
    expect(made[0].description).not.toContain('What people wrote');
    expect(said.get(D)).toBe(`I filed LAN-901 for the fix team: ${fix.title}`);
    expect(agentFamily({ title: fix.title, labels: [FOUND_LABEL] })).toBe('found');
  });

  it('names the open issue with the same title instead of a second one, and files nothing without a key', async () => {
    const { made, api } = fake({ identifier: 'LAN-77', url: '' });
    expect((await fileFound([q], [{ id: D, answer: 'a', fix }], api)).get(D)).toMatch(/^LAN-77 has this problem already/);
    expect(made).toHaveLength(0);
    expect((await fileFound([q], [{ id: D, answer: 'a', fix }], null)).get(D)).toMatch(/cannot reach the issues/);
  });

  it('files at most FOUND.max a run', async () => {
    const { made, api } = fake();
    const qs = Array.from({ length: FOUND.max + 2 }, (_, n) => ({ ...q, id: `0e000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}` }));
    const said = await fileFound(qs, qs.map((x) => ({ id: x.id, answer: 'a', fix })), api);
    expect(made).toHaveLength(FOUND.max);
    expect([...said.values()].filter((l) => l.startsWith('I filed nothing'))).toHaveLength(2);
  });

  it('lists the answers whose words break the standard, for the Claude that mends them', () => {
    const good = 'Storage grows because each upload repeats once.\n\nA translator who records 200 verses a day waits twice as long for each upload.';
    expect(wordsToMend([{ name: 'answers.json', value: [{ id: D, answer: good }] }])).toEqual([]);
    const bad = wordsToMend([{ name: 'web-answers.json', value: [{ id: D, answer: 'It grows.' }] }]);
    expect(bad.length).toBeGreaterThan(0);
    expect(bad[0]).toMatch(/^web-answers.json \[0\]\.answer: /);
    expect(wordsToMend([{ name: 'answers.json', value: null }])).toEqual([]);
  });
});
