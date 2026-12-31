import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import {
  API, AUDIENCE, branchComment, checkDecisions, checkFix, checkResults, EVIDENCE_PHONES, evidencePlan, factsOf, fetchEvidence, FIX_LIMITS, FIX_MAX,
  fixBody, fixBranch, fixComment, fixRefusal, grewComment, issueDescription, keysIn, leaks, linearKept, LIMITS, lookedOf, mergesOf,
  linearAsked, linearChanges, statusFor, withoutLinearClaims, noFixComment, retryComment, noteAnswer, noteIdsOf, filmsToTake, notesToTake, raiseForTeams, oldPathsOf, pathsOf, phoneFacts, privateOf, redact, statesToSend, updateComment, when, withEvidence,
  repairOf, repairsOf, planRecord, planReads, READ_ROWS, dueToTake, fixRecord, orderToTake, whyInOrder, prioritiesToSend, OPEN_AGAIN, refusedWhy,
  backComment, kindLogs, LOGS_KINDS, logsPlan, logsSearchOf, MOMENT_READS, savedRead, saveLogs,
  buildReads, closedWithNotes, noteReopenComment, openState, quotedBySomeone, cardOf, cardText, cardInLinear, WATCH_SAW, onMainNow, newFixCommit,
  lessonOf, choicesOf, CHOICES, notMerging, dropMergeClaims, groupFor, watchIssues
} from './user-issues.mjs';
import { againComment, closedSaid, leftOutSaid, linkedPulls, LOST_NOFIX, NO_START_NOFIX, NO_START_SAID, noStartAgainOf, provedRecord, lostAgainOf, lostSaid, partsLeftOut, refusalSaid, refusedAgainOf } from './user-issues-fix.mjs';
import { fixTryOf } from './agent-team.mjs';
import { agentFamily, agentIssueLooked, agentIssuesToAdd, AGENT_ISSUES_MAX, failedTwice, nightlyNoResult } from './user-issues-text.mjs';
import { cardWordProblems } from './card-words.mjs';
import { FAMILIES, FOUND_LABEL, ISSUE_LABEL as LABEL, ISSUE_PREFIX as PREFIX, isClosedState as isClosed, KEY, LESSON_MAX, maskLogLine as maskLine, PLAN_TEXT } from './watch-model.mjs';
import { USER_ISSUES_PATH, USER_ISSUES_RULE } from '../apps/web/worker/userIssues';
import * as model from '../server/userIssues';
import * as plan from './user-issues-plan.mjs';

// The limits and the rules of a flow that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('./flow.mjs', () => import('./testFlow'));
vi.mock('./flow.json', () => import('./testFlow.json'));

/** The script around Claude in the watch for user issues (decisions.md 202). */

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const RUN = 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/7';

const kind = (key: string, over: Record<string, unknown> = {}) => ({
  key, family: key.split(':')[0], people: 3, peopleDay: 2, installs: 4, count: 9, orgs: 1,
  firstAt: '2026-11-01T10:00:00Z', lastAt: '2026-11-03T09:30:00Z', platforms: { android: 2, web: 1 },
  apps: [{ app: 'android update 1a2b3c4d', installs: 3 }], installIds: ['inst-1', 'inst-2'], stack: null, before: null, peopleAfterFix: null, server: null, feedback: null, ...over
});
const ERR = kind('error:TypeError@record:-', { stack: 'at save (recorder.ts:10)' });
const FB = kind('feedback:0d000000-0000-4000-8000-000000000001', {
  people: 1, peopleDay: 1, installs: 1, count: 1,
  feedback: { id: '0d000000-0000-4000-8000-000000000001', at: '2026-11-03T09:00:00Z', body: 'My recording vanished.\nWrite to me at someone@example.com',
    screen: 'record', os: 'android', app: 'android update 1a2b3c4d', uiLanguage: 'fr', screenshot: true, picture: false, voiceMs: 12_400, installId: 'inst-1', installKeys: [ERR.key] }
});
const NOISE = kind('auth:sign_in:refused:invalid_credentials', { people: 1, count: 2 });
const watch = { asOf: '2026-11-03T10:00:00Z', active: 9, look: [ERR, FB, NOISE], grew: [], issues: [] };

const watchStepsOf = (job: string) => job.split(/\n {6}- /);

describe('user-issues.mjs', () => {
  it('asks for a token the Worker takes, at the Worker\'s door, from the workflow the Worker lets in', () => {
    expect(AUDIENCE).toBe(USER_ISSUES_RULE.audience);
    expect(new URL(API).pathname).toBe(USER_ISSUES_PATH);
    const file = USER_ISSUES_RULE.workflowRef.split('@')[0]!.split('/').slice(2).join('/');
    expect(file).toBe('.github/workflows/user-issues.yml');
    const yml = read(file);
    expect(yml).toContain('id-token: write');
    expect(yml).toContain('node scripts/user-issues.mjs fetch .user-issues');
    expect(yml).toContain('node "$RUNNER_TEMP/watch/user-issues.mjs" file .user-issues');
    expect(existsSync(new URL('../.agents/skills/user-issues/SKILL.md', import.meta.url))).toBe(true);
  });

  it('gives Claude no Linear key, no network and no shell besides git, and keeps its output out of the public log', () => {
    const yml = read('.github/workflows/user-issues.yml');
    const steps = yml.split(/\n {6}- /);
    const claude = steps.find((s) => s.includes('anthropics/claude-code-action'))!;
    expect(claude).toContain('claude_code_oauth_token: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}');
    // The read relay, and the checker of a card's words (docs/card-words.md), which reads one file and sends nothing.
    expect(claude).toContain('--allowedTools "Read,Glob,Grep,Write,Bash(git log:*),Bash(git show:*),Bash(git merge-base:*),Bash(node /home/runner/work/_temp/watch/prod-read.mjs:*),Bash(node /home/runner/work/_temp/watch/card-words.mjs:*)"');
    expect(claude).toContain('card-words.mjs .user-issues/decisions.json');
    expect(claude).not.toContain('LINEAR_API_KEY');
    expect(claude).not.toMatch(/show_full_output|display_report/);
    // Scheduled runs start as the merge queue, which the action refuses otherwise.
    expect(claude).toContain('allowed_bots: github-merge-queue');
    // The issues left Linear (docs/issues-plan.md): no step holds its key, and only the issues reads, as root, keep the
    // job's OIDC token request, which the manager's and the twins team's users never see (scripts/agent-linear.mjs).
    expect(yml).not.toContain('LINEAR_API_KEY');
    expect(steps.filter((s) => s.includes('ACTIONS_ID_TOKEN_REQUEST_TOKEN')).map((s) => /run: (.+)/.exec(s)?.[1])).toEqual([
      'sudo --preserve-env=ACTIONS_ID_TOKEN_REQUEST_URL,ACTIONS_ID_TOKEN_REQUEST_TOKEN,RUNNER_TEMP /usr/bin/env PATH="$PATH" "$(command -v node)" "$RUNNER_TEMP/watch/agent-linear.mjs" start',
      'sudo --preserve-env=ACTIONS_ID_TOKEN_REQUEST_URL,ACTIONS_ID_TOKEN_REQUEST_TOKEN,RUNNER_TEMP /usr/bin/env PATH="$PATH" "$(command -v node)" "$RUNNER_TEMP/watch/agent-linear.mjs" start'
    ]);
  });

  it('writes a draft fix in jobs that trust each other less: Claude with no key, the checks with none, the push running nothing of it', () => {
    const yml = read('.github/workflows/user-issues.yml');
    const jobs = Object.fromEntries(yml.slice(yml.search(/^jobs:$/m)).split(/^ {2}(?=[\w-]+:$)/m).slice(1).map((b) => [b.match(/^([\w-]+):/)![1], b]));
    expect(Object.keys(jobs)).toEqual(['plan', 'watch', 'fix', 'check', 'picture', 'vet', 'open', 'card-again', 'follow', 'research']);
    // The card of an earlier proof, with no Claude: reads that run's artifacts, pushes nothing (2026-12-17).
    expect(jobs['card-again']).not.toMatch(/claude|PR_TOKEN|contents: write/i);
    expect(jobs['card-again']).toContain('run-id: ${{ matrix.item.run }}');
    const perms = (job: string) => /^ {4}permissions:\n((?: {6}.+\n)+)/m.exec(jobs[job]!)?.[1]?.trim().split(/\n\s*/);
    expect(yml).toMatch(/^permissions:\n {2}contents: read\n\n/m);
    // pull-requests: read for the file step, which counts the fix team's open pull requests (no new fix above 10).
    expect(perms('watch')).toEqual(['contents: read', 'id-token: write', 'pull-requests: read']);
    // The OpenID Connect token fetches what came with the issue, in the step before Claude, as in the watch job.
    // actions: write only for the phone helper, which holds the token as root (scripts/agent-phones.mjs).
    // pull-requests: read for the step before Claude that lists the open pull requests (othersWork).
    expect(perms('fix')).toEqual(['contents: read', 'id-token: write', 'actions: write', 'pull-requests: read']);
    expect(perms('check')).toEqual(['contents: read']);
    // The push job also tells the Worker Claude's answer to an admin's instruction, by the same door as the watch job.
    expect(perms('open')).toEqual(['contents: write', 'pull-requests: write', 'id-token: write']);
    // No checkout before Claude or the patch's code keeps a token on disk.
    for (const job of ['watch', 'fix', 'check', 'picture', 'vet']) expect(jobs[job]!.match(/actions\/checkout@/g)?.length, job).toBe(jobs[job]!.match(/persist-credentials: false/g)?.length);
    const fix = jobs['fix']!.split(/\n {6}- /);
    // The issue manager works as a coding thread does, as a user of its own with no key, no sudo and no Docker
    // (scripts/agent-sandbox.mjs, docs/decisions/2026-12-14-the-fix-team-works-like-a-coding-thread.md). Its
    // helpers have its tools. It checks its card's words itself.
    expect(jobs['fix']).not.toContain('anthropics/claude-code-action');
    const claude = fix.find((s) => s.startsWith('name: The issue manager writes a fix'))!;
    expect(claude).toContain('"$RUNNER_TEMP/watch/agent-sandbox.mjs" run >> "$GITHUB_OUTPUT"');
    expect(claude).toContain('AGENT_CLAUDE_TOKEN: ${{ secrets.AGENT_TEAM_CLAUDE_TOKEN }}');
    expect(claude).toContain('card-words.mjs .user-issues/fix.json');
    // The user, its firewall and its proxy come before Claude; the user's programs stop before the patch is read.
    const at = (name: string) => fix.findIndex((s) => s.startsWith(`name: ${name}`));
    expect(at('Claude Code, and the manager')).toBeLessThan(at('The issue manager writes a fix'));
    expect(at("The manager's firewall and proxy")).toBeLessThan(at('The issue manager writes a fix'));
    expect(at("The manager's programs and proxy, stopped")).toBeLessThan(at('The change, as a patch'));
    expect(fix[at("The manager's programs and proxy, stopped")]).toContain('find /srv/agent/repo/.user-issues -type l -delete');
    expect(claude).not.toMatch(/LINEAR_API_KEY|show_full_output|display_report/);
    // The issue is read before Claude; the patch is taken with the scripts and repository copied before it.
    expect(fix.findIndex((s) => s.includes('fix-context .user-issues'))).toBeLessThan(fix.indexOf(claude));
    expect(fix.findIndex((s) => s.includes('cp -a .git "$RUNNER_TEMP/base.git"'))).toBeLessThan(fix.indexOf(claude));
    expect(jobs['fix']).toContain('GIT_DIR: ${{ runner.temp }}/base.git');
    // What was sent is kept outside the checkout before Claude, and the patch step keeps it out of the change.
    const context = fix.find((s) => s.includes('fix-context'))!;
    expect(fix.indexOf(context)).toBeLessThan(fix.indexOf(claude));
    expect(context).toContain('FIX_PRIVATE: ${{ runner.temp }}/private.json');
    expect(fix.find((s) => s.includes('fix-patch'))).toContain('FIX_PRIVATE: ${{ runner.temp }}/private.json');
    // An admin's instructions: their ids are kept outside the checkout too, and Claude is told where the rules for them are.
    expect(context).toContain('FIX_NOTES: ${{ runner.temp }}/notes.json');
    expect(fix.find((s) => s.includes('fix-patch'))).toContain('FIX_NOTES: ${{ runner.temp }}/notes.json');
    expect(claude).toContain('When an admin sent an instruction');
    expect(read('.agents/skills/user-issues/SKILL.md')).toContain('### When an admin sent an instruction');
    // The research: one time each week in place of the watch, in a line of its own. Its teams have no key and no
    // shell; the report is checked with the scripts and the repository copied before them.
    const research = jobs['research']!.split(/\n {6}- /);
    const lead = research.find((s) => s.includes('research-run.mjs" twins'))!;
    expect(perms('research')).toEqual(['contents: read', 'id-token: write']);
    expect(yml).toContain("- cron: '23 13 * * 0'");
    // `follow` runs after `plan`, also when it failed: without its answer the plan counts as having room.
    expect(jobs['follow']).toContain('needs: plan');
    expect(jobs['follow']).toContain("if: ${{ !cancelled() && github.event.schedule != '23 13 * * 0' && !inputs.research && !inputs.card_again }}");
    // The watch runs after `follow`, also when it failed, so a pull request it hands back reaches the fix jobs.
    expect(jobs['watch']).toContain('needs: [plan, follow]');
    expect(jobs['watch']).toContain("if: ${{ !cancelled() && github.event.schedule != '23 13 * * 0' && !inputs.research && !inputs.card_again }}");
    expect(jobs['research']).toContain("if: ${{ github.event.schedule == '23 13 * * 0' || inputs.research }}");
    expect(yml).toContain("group: user-issues${{ (github.event.schedule == '23 13 * * 0' || inputs.research) && '-research' || '' }}");
    // The agent team signs in with its own token, billed to the organization; without it, it does nothing.
    expect(jobs['fix']).toContain('AGENT_CLAUDE_TOKEN: ${{ secrets.AGENT_TEAM_CLAUDE_TOKEN }}');
    expect(jobs['vet']).toContain('claude_code_oauth_token: ${{ secrets.AGENT_TEAM_CLAUDE_TOKEN }}');
    for (const job of ['fix', 'vet']) {
      expect(jobs[job], job).not.toContain('secrets.CLAUDE_CODE_OAUTH_TOKEN');
    }
    expect(jobs['research']).not.toContain('secrets.CLAUDE_CODE_OAUTH_TOKEN');
    expect(jobs['research']).not.toContain('anthropics/claude-code-action');
    expect(jobs['watch']).toContain("HAS_TEAM_TOKEN: ${{ secrets.AGENT_TEAM_CLAUDE_TOKEN != '' }}");
    expect(jobs['research']).toContain("HAS_TEAM_TOKEN: ${{ secrets.AGENT_TEAM_CLAUDE_TOKEN != '' }}");
    // Nor while the team's Claude plan is full: nothing is handed to the fix jobs, so no instruction is taken.
    expect(read('scripts/user-issues.mjs')).toContain("const off = !TEAM_WORKS || noToken || planFull;");
    expect(read('scripts/agent-research.mjs')).toContain("process.env.HAS_TEAM_TOKEN !== 'true'");
    // The twins team: its own sessions, run and waited on by the script, as the agents' user, with no web.
    expect(lead).toContain('CLAUDE_CODE_OAUTH_TOKEN: ${{ secrets.AGENT_TEAM_CLAUDE_TOKEN }}');
    expect(lead).toContain('RESEARCH_USER: researcher');
    expect(lead).toContain('RESEARCH_OUT: /srv/research/twins');
    expect(lead).toContain('continue-on-error: true');
    expect(lead).not.toMatch(/LINEAR_API_KEY|GITHUB_TOKEN/);
    // It has no web, so it reads production and Linear through the relay and the Linear read, as the fix team does,
    // and both stop before the topic teams with the web start (Caleb Koster, 2026-12-15).
    expect(lead).toContain('PROD_READ_RELAY: http://127.0.0.1:47615');
    expect(read('scripts/research-twins.mjs')).toContain("export const TWINS_TOOLS = ['Read', 'Glob', 'Grep', 'Write', ...READ_TOOLS];");
    const reads = research.find((s) => s.startsWith('name: Production and issues reads for the twins team'))!;
    expect(reads).toContain('prod-read-relay.mjs" start');
    const linear = research.find((s) => s.startsWith('name: The issues read for the twins team'))!;
    expect(linear).toContain('agent-linear.mjs" start');
    expect(research.indexOf(reads)).toBeLessThan(research.indexOf(lead));
    expect(research.indexOf(linear)).toBeLessThan(research.indexOf(lead));
    const stop = research.find((s) => s.includes('Stop what the twins team left'))!;
    expect(stop).toContain('prod-read-relay.mjs" stop');
    expect(stop).toContain('agent-linear.pid');
    expect(research.find((s) => s.includes('Stop what the twins team left'))).toContain('sudo rm -rf /srv/research/twins');
    expect(read('scripts/research-twins.mjs')).toContain('"The research team"');
    expect(read('.agents/skills/user-issues/SKILL.md')).toContain('## The research team');
    // The topic teams that look ahead read the web, so they get no shell at all: the job's environment holds the
    // token that asks GitHub for the Worker's door. A script runs each session as its own user, in a copy of the
    // repository, and waits for it; the facts come from code before it (docs/research-team.md).
    const user = research.find((s) => s.includes('useradd'))!;
    expect(user).toContain('sudo useradd --create-home --shell /bin/bash researcher');
    expect(user).toContain('chmod 750 "$HOME" "$RUNNER_TEMP"');
    expect(user).toContain('sudo rm -rf /srv/research/repo/.research');
    expect(user).toMatch(/@anthropic-ai\/claude-code@\d+\.\d+\.\d+/);
    const team = research.find((s) => s.includes('research-run.mjs" team'))!;
    expect(team).toContain('CLAUDE_CODE_OAUTH_TOKEN: ${{ secrets.AGENT_TEAM_CLAUDE_TOKEN }}');
    expect(team).toContain('RESEARCH_USER: researcher');
    expect(team).not.toMatch(/LINEAR_API_KEY|GITHUB_TOKEN|PROD_READ/);
    expect(team).toContain('continue-on-error: true');
    expect(research.indexOf(user)).toBeLessThan(research.indexOf(lead));
    expect(research.indexOf(lead)).toBeLessThan(research.indexOf(team));
    expect(research.findIndex((s) => s.includes('Stop what the twins team left'))).toBeLessThan(research.indexOf(team));
    expect(user).toContain("if: steps.facts.outputs.work == '1' || steps.facts.outputs.team == '1'");
    expect(jobs['research']!.match(/prod-read-relay\.mjs" start/g)).toHaveLength(1);
    expect(read('scripts/research-run.mjs')).toContain("export const TOOLS = ['Read', 'Glob', 'Grep', 'Write', 'WebFetch', 'WebSearch'];");
    expect(read('.agents/skills/research-team/SKILL.md')).toContain('# The research team looks ahead');
    expect(research.findIndex((s) => s.includes('cp -a .git "$RUNNER_TEMP/base.git"'))).toBeLessThan(research.indexOf(lead));
    expect(research.find((s) => s.includes('agent-research.mjs" report'))).toContain('GIT_DIR: ${{ runner.temp }}/base.git');
    expect(jobs['research']!.match(/actions\/checkout@/g)?.length).toBe(jobs['research']!.match(/persist-credentials: false/g)?.length);
    // The file step runs for a research issue alone, so it reaches the fix jobs.
    expect(watchStepsOf(jobs['watch']!).find((s) => s.includes('file .user-issues'))).toContain("steps.watch.outputs.research != '0'");
    // The file step runs for an instruction alone, so its issue reaches the fix jobs.
    expect(watchStepsOf(jobs['watch']!).find((s) => s.includes('file .user-issues'))).toContain("steps.watch.outputs.notes != '0'");
    // The file step runs for a pull request `follow` hands back alone, and Claude is told where the rules for it are.
    const fileStep = watchStepsOf(jobs['watch']!).find((s) => s.includes('file .user-issues'))!;
    expect(fileStep).toContain("(needs.follow.outputs.repairs != '' && needs.follow.outputs.repairs != '[]')");
    expect(fileStep).toContain('REPAIRS: ${{ needs.follow.outputs.repairs }}');
    expect(context).toContain('FIX_REPAIR: ${{ runner.temp }}/repairs');
    expect(claude).toContain('When a fix did not get into main');
    expect(read('.agents/skills/user-issues/SKILL.md')).toContain('### When a fix did not get into main');
    expect(claude).toContain('.user-issues/evidence');
    expect(watchStepsOf(jobs['watch']!).find((s) => s.includes('anthropics/claude-code-action'))).toContain('.user-issues/evidence');
    // Nothing that came with a problem leaves the runner: only the patch step's own output is uploaded.
    const uploads = yml.split(/\n {6}- /).filter((s) => s.includes('actions/upload-artifact')).map((s) => /path: (.+)/.exec(s)?.[1]);
    // `follow` uploads the failed jobs' logs of the team's own pull requests: public already, nothing a person sent.
    expect(uploads).toEqual(['${{ runner.temp }}/fix-out/', '${{ runner.temp }}/check/', '${{ runner.temp }}/picture/*.jpg', '${{ runner.temp }}/vet-out/', '${{ runner.temp }}/repairs/']);
    const watchSteps = jobs['watch']!.split(/\n {6}- /);
    const look = watchSteps.findIndex((s) => s.includes('anthropics/claude-code-action'));
    expect(watchSteps.findIndex((s) => s.includes('cp -a .git "$RUNNER_TEMP/base.git"'))).toBeLessThan(look);
    expect(watchSteps.find((s) => s.includes('file .user-issues'))).toContain('GIT_DIR: ${{ runner.temp }}/base.git');
    expect(jobs['fix']).toContain('node "$RUNNER_TEMP/watch/user-issues.mjs" fix-patch .user-issues');
    // Each manager has a machine of its own and a coding thread's time, so the issues of a run go side by side.
    // How many and how long: from the approved flow, through the step `file`.
    expect(jobs['fix']).toContain('max-parallel: ${{ fromJSON(needs.watch.outputs.parallel) }}');
    expect(jobs['fix']).toContain('AGENT_MINUTES: ${{ needs.watch.outputs.minutes }}');
    for (const out of ['parallel', 'minutes', 'jobMinutes', 'relayMinutes']) expect(jobs['watch']).toContain(`${out}: \${{ steps.file.outputs.${out} }}`);
    // The checks hold no secret and share no cache that the patch could write to; setup-node caches on
    // its own when package.json names a packageManager, so the job turns that off (decisions.md 247).
    // The paths are refused before anything of the patch runs.
    expect(jobs['check']).not.toMatch(/secrets\.|(?<!package-manager-)cache:/);
    expect(jobs['check']).toContain('package-manager-cache: false');
    expect(jobs['check']!.indexOf('fix-paths')).toBeLessThan(jobs['check']!.indexOf('npm ci'));
    // The push runs nothing of the patch.
    expect(jobs['open']).not.toMatch(/\bnpm\b|\bnpx\b|vitest|claude-code-action/);
    expect(jobs['open']).not.toContain('CLAUDE_CODE_OAUTH_TOKEN');
    // The pictures of a display fix: the patch's code runs there too, so no secret, no cache it could write, a token that reads only,
    // and the paths refused before anything of the patch is installed or run.
    expect(perms('picture')).toEqual(['contents: read']);
    expect(jobs['picture']).not.toMatch(/secrets\.|(?<!package-manager-)cache:|actions\/cache|claude-code-action/);
    expect(jobs['picture']).toContain('package-manager-cache: false');
    expect(jobs['picture']!.indexOf('fix-paths')).toBeLessThan(jobs['picture']!.indexOf('npm ci'));
    // An issue with no change gets one picture, of main: nothing of a patch is checked or applied then.
    expect(jobs['picture']).toContain('if [ -f "$RUNNER_TEMP/fix/picture.spec.ts" ]; then echo "yes=true"');
    expect(jobs['picture']!.match(/if: steps\.spec\.outputs\.yes == 'true' && steps\.spec\.outputs\.patch == 'true'/g)).toHaveLength(2);
    // The first picture is of main as it is; the patch goes on only after it.
    expect(jobs['picture']!.indexOf('npm run test:ui:web')).toBeLessThan(jobs['picture']!.indexOf('git apply'));
    expect(jobs['picture']!.indexOf('git apply')).toBeLessThan(jobs['picture']!.lastIndexOf('npm run test:ui:web'));
    // The reviewer reads the change and writes one file: no key but Claude's, no shell, no way to change the patch.
    expect(perms('vet')).toEqual(['contents: read']);
    const reviewer = jobs['vet']!.split(/\n {6}- /).find((s) => s.includes('anthropics/claude-code-action'))!;
    expect(reviewer).toContain('--allowedTools "Read,Glob,Grep,Write"');
    expect(jobs['vet']).not.toMatch(/LINEAR_API_KEY|RELEASE_APP|id-token|\bnpm\b|\bnpx\b/);
    // Only the job that opens the pull request and the job that follows it hold LangQuest's GitHub App's token;
    // both run nothing of a change, and the gate runs in code.
    expect(Object.entries(jobs).filter(([, b]) => b.includes('RELEASE_APP_PRIVATE_KEY')).map(([n]) => n)).toEqual(['open', 'follow']);
    // The job that follows the team's pull requests runs failed jobs again, merges main, makes one a draft and
    // tells the Worker; it runs nothing of a change and holds no key but the App's.
    expect(perms('follow')).toEqual(['contents: read', 'pull-requests: write', 'checks: read', 'actions: write', 'id-token: write']);
    expect(jobs['follow']).not.toMatch(/\bnpm\b|\bnpx\b|claude-code-action|LINEAR_API_KEY|CLAUDE_CODE_OAUTH_TOKEN|claude_code_oauth_token/);
    expect(jobs['follow']!.match(/secrets\.\w+/g)?.sort()).toEqual(['secrets.AGENT_TEAM_CLAUDE_TOKEN', 'secrets.RELEASE_APP_ID', 'secrets.RELEASE_APP_ID', 'secrets.RELEASE_APP_PRIVATE_KEY']);
    // The job that asks whether the team's Claude plan is full holds that token and nothing else, and reads only.
    expect(perms('plan')).toEqual(['contents: read']);
    expect(jobs['plan']!.match(/secrets\.\w+/g)?.sort()).toEqual(['secrets.AGENT_TEAM_CLAUDE_TOKEN', 'secrets.AGENT_TEAM_CLAUDE_TOKEN']);
    expect(jobs['plan']).toContain('persist-credentials: false');
    expect(jobs['plan']).not.toMatch(/id-token|claude-code-action|LINEAR_API_KEY/);
  });

  it('lets Claude read production only through the copy of prod-read.mjs made before it, which Claude cannot change (docs/production-reads.md)', () => {
    const yml = read('.github/workflows/user-issues.yml');
    const jobs = Object.fromEntries(yml.slice(yml.search(/^jobs:$/m)).split(/^ {2}(?=[\w-]+:$)/m).slice(1).map((b) => [b.match(/^([\w-]+):/)![1], b]));
    for (const name of ['watch', 'fix']) {
      const steps = jobs[name]!.split(/\n {6}- /);
      const claude = steps.find((s) => s.includes('anthropics/claude-code-action') || s.startsWith('name: The issue manager writes a fix'))!;
      const copy = steps.findIndex((s) => /cp scripts\/.*scripts\/prod-read\.mjs scripts\/prod-read-relay\.mjs (scripts\/[\w.-]+ )*"\$RUNNER_TEMP\/watch\/"/.test(s));
      expect(copy, name).toBeGreaterThanOrEqual(0);
      expect(copy, name).toBeLessThan(steps.indexOf(claude));
      // The watch's Claude may run only the copy; the manager, as its own user, the copy put where it can read it.
      if (name === 'watch') expect(claude).toContain('Bash(node /home/runner/work/_temp/watch/prod-read.mjs:*)');
      else {
        expect(claude).toContain('node /srv/agent/tools/prod-read.mjs "select ..."');
        expect(jobs[name]).toContain('sudo install -m 644 "$RUNNER_TEMP/watch/prod-read.mjs" "$RUNNER_TEMP/watch/card-words.mjs" /srv/agent/tools/');
      }
      expect(claude).not.toContain('Bash(node scripts/');
      expect(claude).toMatch(/Never copy a row of (its|an) answer into what you write\./);
      expect(claude).toContain('prod-read.mjs --logs <source>');
      // Claude is told it can read now, and never to hand a read to a person.
      expect(claude).toContain('You can read production and the logs yourself, now, in this run');
      expect(claude).toContain('never ask a person to run a read');
      expect(jobs[name]).toContain('id-token: write');
    }
    // The fix job: the reads the plan named also run in the step before Claude (fix-context, from the checkout
    // before Claude), and Claude reads their answers.
    const fixSteps = jobs['fix']!.split(/\n {6}- /);
    const manager = fixSteps.find((s) => s.startsWith('name: The issue manager writes a fix'))!;
    const context = fixSteps.findIndex((s) => s.includes('node scripts/user-issues.mjs fix-context'));
    expect(context).toBeGreaterThanOrEqual(0);
    expect(context).toBeLessThan(fixSteps.indexOf(manager));
    expect(manager).toContain('.user-issues/reads.json holds the answers to the reads your last plan named');
    expect(jobs['fix']).toContain('id-token: write');
    // The gate lets in this workflow, from main, as agent_reader (apps/admin/src/read.ts).
    expect(read('apps/admin/src/read.ts')).toMatch(/READ_WORKFLOWS = \['user-issues\.yml'[,\]]/);
    expect(read('scripts/prod-read.mjs')).toContain("READ_AUDIENCE = 'https://app.langquest.org/ops/api/read'");
  });

  it('names kinds as the Worker and the database do', () => {
    // One copy: the Worker takes them from the file the watch's scripts read (scripts/watch-model.mjs).
    expect(model.FAMILIES).toBe(FAMILIES);
    expect(model.KEY).toBe(KEY);
    expect(model.ISSUE_LABEL).toBe(LABEL);
    expect(model.ISSUE_PREFIX).toBe(PREFIX);
    expect(model.LESSON_MAX).toBe(LESSON_MAX);
    expect(model.PLAN_TEXT).toBe(PLAN_TEXT);
    expect(model.maskLogLine).toBe(maskLine);
    // The table's check, as the newest migration that sets it: emails to the contact address joined on 2026-12-21.
    const sql = read('supabase/migrations/20261221170000_report_marks.sql');
    // Postgres allows no repetition count over 255, so the table says the length on its own.
    expect(sql).toContain(`check (length(key) <= 300 and key ~ '^(${FAMILIES.join('|')}):[A-Za-z0-9 _.:()/#@-]+$')`);
    // A tag a record left out is a dash, which a key may hold; never a question mark.
    expect(read('supabase/migrations/20261103180000_user_issues.sql')).not.toMatch(/coalesce\([rn]\.t->>'\w+', '\?'\)/);
  });
});

describe('an email to the contact address (migration 20261221170000_report_marks.sql)', () => {
  it('is a kind of its own, and its issue says what it says, never who sent it', () => {
    expect(KEY.test('email:12')).toBe(true);
    const kind = { key: 'email:12', family: 'email', people: 1, peopleDay: 1, installs: 0, count: 1, orgs: 0, firstAt: '2026-12-21T16:00:00Z', lastAt: '2026-12-21T16:00:00Z',
      platforms: {}, apps: [], installIds: [], stack: null, before: null, peopleAfterFix: null, server: null, feedback: null,
      email: { id: 12, at: '2026-12-21T16:00:00Z', subject: 'The app crashes', body: 'It closes when I tap Record.\nMail me@example.org', cut: true, files: 1 } };
    const facts = factsOf(kind);
    expect(facts).toContain('**Sent to the contact address**');
    expect(facts).toContain('subject “The app crashes”');
    expect(facts).toContain('> It closes when I tap Record.');
    expect(facts).toContain('With 1 attached file');
    expect(facts).not.toContain('me@example.org');
  });
});

describe('an issue in Linear', () => {
  const entry = { keys: [ERR.key, FB.key], title: 'Recordings vanish on Android', priority: 1, summary: 'Recordings disappear after saving. Mail x@y.org', cause: 'recorder.ts save() swallows the error.' };
  const description = issueDescription(entry, [ERR, FB], RUN);

  it('says what the watch saw, with the person\'s words, and never an address', () => {
    expect(description).toContain('Recordings disappear after saving.');
    expect(description).toContain('> My recording vanished.');
    expect(description).toContain('from the screen `record` · android update 1a2b3c4d · app language fr');
    expect(description).toContain('With a screenshot and a voice note (12 s)');
    expect(description).toContain('3 people in 7 days (2 in the last day) · 4 installs · 9 times');
    expect(description).toContain('android 2, web 1 · builds android update 1a2b3c4d (3)');
    expect(description).not.toMatch(/@example\.com|x@y\.org/);
    expect(redact('a b@c.de, e')).toBe('a [address], e');
  });

  it('says times in Pacific, as the team reads them', () => {
    expect(when('2026-11-03T09:30:00Z')).toBe('Nov 3, 1:30 AM PT');
    expect(description).toContain('from the screen `record`');
    expect(description).toContain('first Nov 1, 2:00 AM PT, last Nov 3, 1:30 AM PT');
    expect(when(null)).toBe('?');
  });

  it('keeps the kinds, phones, stack and cause in its agent notes, where a later run finds the kinds', () => {
    expect(description).toMatch(/\+\+\+ Agent notes[\s\S]*- `error:TypeError@record:-`\n- `feedback:0d000000-0000-4000-8000-000000000001`[\s\S]*- inst-1\n- inst-2[\s\S]*at save \(recorder\.ts:10\)[\s\S]*swallows the error[\s\S]*actions\/runs\/7[\s\S]*\+\+\+$/);
    expect(keysIn(description)).toEqual([ERR.key, FB.key]);
    expect(keysIn('- `not a key`\n- `job:projection:failing`')).toEqual(['job:projection:failing']);
  });

  it('says a server job in trouble and the Worker\'s errors in words', () => {
    const job = kind('job:projection:failing', { server: { job: 'projection', every: '00:05:00', streak: 4, lastAt: '2026-11-03T09:55:00Z', lastOutcome: 'error', lastErrorClass: '57014', lastOkAt: '2026-11-03T09:30:00Z', runsOn: 'Edge Function' } });
    expect(factsOf(job)).toContain('**The server job `projection` failed 4 times running** · runs every 00:05:00, on Edge Function');
    expect(factsOf(job)).toContain('(error, 57014)');
    expect(factsOf(kind('job:tutorial_review:stopped', { server: { job: 'tutorial_review', streak: 0 } }))).toContain('stopped running');
    expect(factsOf(kind('worker:blobs:5xx', { count: 7, server: { route: 'blobs', answers5xxLastDay: 7 } }))).toContain('answered 7 times with a server error');
    // A line of the ops dashboard: what it says, where, and its page; the key goes in the agent notes.
    const line = factsOf(kind('ops:r2-missing', { server: { line: { level: 'urgent', text: 'The R2 reconciliation found 7 recordings the log names but R2 does not have.', title: 'Recordings missing from R2', part: 'storage', link: null } } }));
    expect(line).toContain('**The ops dashboard shows: Recordings missing from R2** · Act now · in storage');
    expect(line).toContain('> The R2 reconciliation found 7 recordings');
  });

  it('says how many more people hit a filed problem, and that it was closed', () => {
    const g = { key: ERR.key, issue: 'LAN-220', issueUrl: 'u', people: 8, peopleBefore: 3, installs: 9, count: 30, platforms: { ios: 8 }, lastAt: '2026-11-03T09:00:00Z' };
    const text = grewComment([g], { name: 'Live', type: 'completed' }, RUN);
    expect(text).toContain('More people are hitting this although it is Live.');
    expect(text).toContain('8 people in 7 days (3 when last counted)');
    expect(grewComment([g], { name: 'Todo', type: 'unstarted' }, RUN)).toContain('**More people are hitting this.**');
  });

  it('says when people hit a fixed problem again after the fix, and that the builds shown are theirs', () => {
    const again = kind(ERR.key, {
      peopleAfterFix: 2, apps: [{ app: 'web 4df4afdeaf0f', installs: 2 }],
      before: { verdict: 'fixed', issue: 'LAN-220', issueUrl: 'u', people: 0, lookedAt: '2026-11-03T21:00:00Z', fixedBy: 312, fixedAt: '2026-11-03T17:09:42Z', closedAt: '2026-11-03T21:00:00Z', state: 'Live' }
    });
    const text = factsOf(again);
    expect(text).toContain('**Again after the fix** (PR 312, merged Nov 3, 9:09 AM PT): 2 people more than a day after it');
    expect(text).toContain('builds web 4df4afdeaf0f (2)');
    const closedOnly = kind(ERR.key, { peopleAfterFix: 3, before: { ...again.before, fixedBy: null, fixedAt: '2026-11-03T21:00:00Z' } });
    expect(factsOf(closedOnly)).toContain('**Again after the fix** (issue closed Nov 3, 1:00 PM PT): 3 people');
    expect(factsOf(ERR)).not.toContain('Again after the fix');
  });
});

describe("Claude's decisions", () => {
  const linear = { issues: [{ identifier: 'LAN-90', keys: ['sync:refused'] }] };

  it('takes one verdict per kind it was handed, and says what it left', () => {
    const plan = checkDecisions({
      file: [{ keys: [ERR.key, FB.key], title: 'User issue: Recordings\nvanish', priority: 1, summary: 's', cause: 'c', context: 'A person saves a recording.\nOn Android.', problem: `Ask x@y.org. ${'It is gone. '.repeat(40)}` }],
      noise: [{ key: NOISE.key, note: 'A wrong password, once.' }]
    }, watch, linear);
    // The three lines of its card: one line each, cut to their limit, an address out; null where Claude wrote none.
    expect(plan.file).toEqual([{ keys: [ERR.key, FB.key], title: 'Recordings vanish', priority: 1, summary: 's', cause: 'c',
      context: 'A person saves a recording. On Android.', problem: expect.stringMatching(/^Ask \[address\]\. It is gone\. .*It is gone\.$/), known: null, solution: null, steps: null, manager: { model: 'opus', effort: 'high' } }]);
    expect(plan.file[0]!.problem!.length).toBeLessThanOrEqual(LIMITS.line);
    expect(plan.noise).toEqual([{ key: NOISE.key, note: 'A wrong password, once.' }]);
    expect(plan.dropped).toEqual([]);
    expect(plan.undecided).toEqual([]);
  });

  it('drops a kind it was not handed, one named twice, a bad issue id or a missing title, and leaves those kinds for next run', () => {
    const plan = checkDecisions({
      file: [{ keys: ['error:Made@up:-'], title: 't', summary: 's' }, { keys: [ERR.key], title: '', summary: 's' }],
      known: [{ keys: [ERR.key], issue: 'LAN-12' }, { keys: [ERR.key], issue: 'LAN-13' }, { keys: [FB.key], issue: 'OTHER-1' }],
      noise: ['x']
    }, watch, linear);
    expect(plan.known).toEqual([{ keys: [ERR.key], issue: 'LAN-12', comment: '', context: null, problem: null, known: null, solution: null }]);
    expect(plan.dropped).toHaveLength(5);
    expect(plan.undecided).toEqual([FB.key, NOISE.key]);
    expect(checkDecisions(null, watch, linear).undecided).toHaveLength(3);
  });

  it('comments on the issue a kind is already on, in place of filing it twice', () => {
    const w = { ...watch, look: [kind('sync:refused')] };
    const plan = checkDecisions({ file: [{ keys: ['sync:refused'], title: 't', summary: 'seen again' }] }, w, linear);
    expect(plan.file).toEqual([]);
    expect(plan.known).toEqual([{ keys: ['sync:refused'], issue: 'LAN-90', comment: 'seen again', context: null, problem: null, known: null, solution: null }]);
  });

  it('takes a known issue\'s card words again, for a problem that shows again after its close with a new cause', () => {
    const plan = checkDecisions({ known: [{ keys: [ERR.key], issue: 'LAN-12', comment: 'The build failed again for a new cause.',
      problem: 'The web build fails. Its build token belongs to a person who left. a@b.org', solution: 'Set a new build token in Cloudflare, then retry the build.' }] }, watch, linear);
    expect(plan.known[0]).toMatchObject({ issue: 'LAN-12', problem: 'The web build fails. Its build token belongs to a person who left. [address]', known: null,
      solution: 'Set a new build token in Cloudflare, then retry the build.' });
  });

  it('cuts what Claude wrote to size, priority Medium unless it says', () => {
    const plan = checkDecisions({ file: [{ keys: [ERR.key], title: 'x'.repeat(300), summary: 's', priority: 9 }], noise: [{ key: NOISE.key, note: 'y'.repeat(900) }] }, watch, linear);
    expect(plan.file[0]?.title).toHaveLength(LIMITS.title);
    expect(plan.file[0]?.priority).toBe(3);
    expect(plan.noise[0]?.note).toHaveLength(LIMITS.note);
  });

  it('takes what a merged pull request already fixed, by its number, and drops one without a number', () => {
    const plan = checkDecisions({
      fixed: [{ keys: [ERR.key, FB.key], pr: 295, title: 'User issue: Play all stops', note: 'Before PR 295.' }, { keys: [NOISE.key], pr: 'latest' }]
    }, watch, linear);
    expect(plan.fixed).toEqual([{ keys: [ERR.key, FB.key], pr: 295, title: 'Play all stops', note: 'Before PR 295.' }]);
    expect(plan.dropped).toEqual(['fixed[1]: needs keys and pr, the number of the pull request on main that fixed it']);
    expect(plan.undecided).toEqual([NOISE.key]);
  });

  it('tells the Worker the counts each kind was judged at', () => {
    expect(lookedOf(ERR, 'filed', { identifier: 'LAN-220', url: 'https://linear.app/x/issue/LAN-220' }, null, { title: 'Recordings vanish', context: 'c', problem: 'p' })).toEqual({
      key: ERR.key, verdict: 'filed', issue: 'LAN-220', issueUrl: 'https://linear.app/x/issue/LAN-220', people: 3, count: 9, note: null,
      title: 'Recordings vanish', context: 'c', problem: 'p', known: null, solution: null, fixedBy: null, fixedAt: null
    });
    // Found fixed: counted from the fix, so it comes back only when people hit it after the fix.
    expect(lookedOf(ERR, 'fixed', null, 'n', { fixedBy: 312, fixedAt: '2026-11-03T17:09:42.000Z' })).toMatchObject({ people: 0, fixedBy: 312, issue: null });
    expect(lookedOf({ ...ERR, peopleAfterFix: 2 }, 'fixed', { identifier: 'LAN-220', url: 'https://linear.app/x/issue/LAN-220' }, null, { fixedBy: 312, fixedAt: '2026-11-03T17:09:42.000Z' }))
      .toMatchObject({ people: 2, issue: 'LAN-220' });
    expect(() => model.parseLooked({ sha: 'a'.repeat(40), runUrl: RUN, looked: [lookedOf(NOISE, 'noise', null, 'n'), lookedOf(FB, 'known', { identifier: 'LAN-35', url: 'https://linear.app/x/issue/LAN-35' })] })).not.toThrow();
  });
});

describe('closed in Linear, and the pull requests on main', () => {
  const log = [
    '2026-11-03T18:55:28+00:00\x1fMerge pull request #314 from genesis-ai-dev/a\x1fWatch for user issues\n\x1e',
    '2026-11-03T17:09:42+00:00\x1fMerge pull request #312 from genesis-ai-dev/b\x1fBrowsers keep reference audio (LAN-213)\n\x1e',
    '2026-11-03T16:38:05+00:00\x1fMerge main (PR 312)\x1f\x1e',
    '2026-10-30T22:50:22+00:00\x1fMerge pull request #295 from genesis-ai-dev/c\x1fPlay all on phone browsers (LAN-2130)\n\x1e'
  ].join('\n');
  const merges = mergesOf(log);
  const live = { name: 'Live', type: 'completed' };

  it('reads each pull request merged into main, when it merged, and the issue each names', () => {
    expect(merges.at(312)).toBe('2026-11-03T17:09:42.000Z');
    expect(merges.at(295)).toBe('2026-10-30T22:50:22.000Z');
    expect(merges.at(1)).toBeNull();
    expect(merges.naming('LAN-213')).toBe(312);
    expect(merges.naming('LAN-21')).toBeNull();
    expect(mergesOf('').at(312)).toBeNull();
  });

  it('closes on done, canceled or duplicate, but not Outage (a deploy that failed)', () => {
    expect(isClosed(live)).toBe(true);
    expect(isClosed({ name: 'Canceled', type: 'canceled' })).toBe(true);
    expect(isClosed({ name: 'Duplicate', type: 'duplicate' })).toBe(true);
    expect(isClosed({ name: 'Outage', type: 'canceled' })).toBe(false);
    expect(isClosed({ name: 'Deploying', type: 'started' })).toBe(false);
  });

  it('sends what changed: closed with the pull request Linear links, or the merge naming it, and open again', () => {
    const known = [
      { issue: 'LAN-220', state: 'Backlog', closed: false }, { issue: 'LAN-213', state: 'In Progress', closed: false },
      { issue: 'LAN-221', state: 'Live', closed: true }, { issue: 'LAN-222', state: 'Backlog', closed: false },
      { issue: 'LAN-223', state: 'Todo', closed: false }, { issue: 'LAN-404', state: 'Todo', closed: false }
    ];
    const pr = (n: number) => ({ url: `https://github.com/genesis-ai-dev/langquest-next/pull/${n}` });
    const issues = [
      { identifier: 'LAN-220', title: 'User issue: Play all stops, mail a@b.org', state: live, completedAt: '2026-11-03T21:00:00.000Z', canceledAt: null, attachments: [pr(295), pr(312), { url: 'https://github.com/other/repo/pull/999' }] },
      { identifier: 'LAN-213', state: live, completedAt: '2026-11-03T21:00:00.000Z', canceledAt: null, attachments: [] },
      { identifier: 'LAN-221', state: { name: 'Todo', type: 'unstarted' }, completedAt: null, canceledAt: null, attachments: [] },
      { identifier: 'LAN-222', state: { name: 'In Progress', type: 'started' }, completedAt: null, canceledAt: null, attachments: [] },
      { identifier: 'LAN-223', state: { name: 'Todo', type: 'unstarted' }, completedAt: null, canceledAt: null, attachments: [] }
    ];
    const states = statesToSend(known, issues, merges);
    expect(states).toEqual([
      { issue: 'LAN-220', state: 'Live', closed: true, closedAt: '2026-11-03T21:00:00.000Z', fixedBy: 312, fixedAt: '2026-11-03T17:09:42.000Z', title: 'Play all stops, mail [address]' },
      { issue: 'LAN-213', state: 'Live', closed: true, closedAt: '2026-11-03T21:00:00.000Z', fixedBy: 312, fixedAt: '2026-11-03T17:09:42.000Z', title: null },
      { issue: 'LAN-221', state: 'Todo', closed: false, closedAt: null, fixedBy: null, fixedAt: null, title: null },
      { issue: 'LAN-222', state: 'In Progress', closed: false, closedAt: null, fixedBy: null, fixedAt: null, title: null }
    ]);
    // Closed with no pull request named anywhere: from when it closed.
    expect(statesToSend([{ issue: 'LAN-9', state: 'Todo', closed: false }], [{ identifier: 'LAN-9', state: { name: 'Canceled', type: 'canceled' }, completedAt: null, canceledAt: '2026-11-02T00:00:00.000Z', attachments: [] }], merges))
      .toEqual([{ issue: 'LAN-9', state: 'Canceled', closed: true, closedAt: '2026-11-02T00:00:00.000Z', fixedBy: null, fixedAt: '2026-11-02T00:00:00.000Z', title: null }]);
    expect(() => model.parseLooked({ sha: 'a'.repeat(40), runUrl: RUN, states })).not.toThrow();
  });
});

describe('the issues, through the door for the jobs (scripts/issues-door.mjs)', () => {
  /** A fake door: answers by op, and keeps each call. */
  function fake(answers: Partial<Record<'get' | 'list' | 'update' | 'comment' | 'relate' | 'link' | 'create', (...a: unknown[]) => unknown>> = {}) {
    const calls: [string, ...unknown[]][] = [];
    const op = (name: keyof typeof answers, fallback: unknown) => async (...a: unknown[]) => { calls.push([name, ...a]); return answers[name] ? answers[name]!(...a) : fallback; };
    const door = { get: op('get', null), list: op('list', []), update: op('update', null), comment: op('comment', null), relate: op('relate', null), link: op('link', null), create: op('create', null) };
    return { api: watchIssues(door as never), calls };
  }

  it('lists open and recent issues with the kinds each names, and links each to its page on the dashboard', async () => {
    const { api, calls } = fake({ list: () => [{ issue: 'LAN-1', title: 't', createdAt: 'c', state: 'Todo', stateType: 'unstarted', labels: ['User issue'], description: 'x\n- `job:projection:failing`' }] });
    const issues = await api.issues('2026-08-05T00:00:00Z');
    expect(calls[0]).toEqual(['list', { openOrSince: '2026-08-05T00:00:00Z', full: true, limit: 300 }]);
    expect(issues.map((i) => [i.identifier, i.keys, i.labels, i.url])).toEqual([['LAN-1', ['job:projection:failing'], ['User issue'], 'https://app.langquest.org/ops-dashboard#g/issues/LAN-1']]);
  });

  it("reads the watch's issues by number with their links, and reopens one as Todo", async () => {
    const { api, calls } = fake({
      list: () => [{ issue: 'LAN-220', title: 't', priority: 2, state: 'Live', stateType: 'completed', closedAt: 'c', links: ['p'] }],
      update: () => ({ issue: 'LAN-220' })
    });
    expect(await api.states(['LAN-220', 'LAN-221', 'not-an-issue'])).toEqual([{ identifier: 'LAN-220', title: 't', priority: 2, state: { name: 'Live', type: 'completed' }, completedAt: 'c', canceledAt: null, attachments: [{ url: 'p' }] }]);
    expect(calls[0]).toEqual(['list', { issues: ['LAN-220', 'LAN-221'], links: true, limit: 2 }]);
    expect(await api.states([])).toEqual([]);
    expect(await api.reopen('LAN-220')).toBe('Todo');
    expect(calls.at(-1)).toEqual(['update', 'LAN-220', { state: 'Todo' }]);
  });

  it('moves an issue to the state of that name, or to the first state of the kind a word means', async () => {
    const { api, calls } = fake({ update: () => ({ issue: 'LAN-5' }) });
    expect(await api.setState('LAN-5', "won't fix")).toBe('Canceled');
    expect(await api.setState('LAN-5', 'done')).toBe('Live');
    expect(calls.map((c) => c[2])).toEqual([{ state: 'Canceled' }, { state: 'Live' }]);
    await expect(api.setState('LAN-5', 'Deploying')).resolves.toBe('Deploying');
    await expect(api.setState('LAN-5', 'nonsense')).rejects.toThrow('no state named nonsense');
  });

  it('answers null for an issue there is not, and fails a change or comment on one', async () => {
    const { api } = fake();
    expect(await api.issue('LAN-404')).toBeNull();
    expect(await api.full('LAN-404')).toBeNull();
    await expect(api.comment('LAN-404', 'x')).rejects.toThrow('no issue LAN-404');
    await expect(api.update('LAN-404', { priority: 1 })).rejects.toThrow('no issue LAN-404');
    await expect(api.duplicate('LAN-5', 'LAN-404')).rejects.toThrow('no issue LAN-404');
  });
});

describe('when the cause is not proven yet', () => {
  it('runs the reads the plan named before Claude, and gives Claude the answers or the error, never a write', async () => {
    const asked: string[] = [];
    const asker = async (sql: string) => {
      asked.push(sql);
      if (sql.includes('nope')) return { status: 400, ok: false, body: { error: 'column "nope" does not exist' } };
      if (sql.includes('boom')) throw new Error('No CLAUDE_READ_TOKEN');
      return { status: 200, ok: true, body: { login: 'agent_reader', columns: ['n'], rows: Array.from({ length: READ_ROWS + 5 }, (_, i) => [i === 0 ? 'x'.repeat(900) : i]), truncated: false } };
    };
    const out = await planReads(['select n from t', 'select nope from t', 'select boom', 'delete from t'], asker);
    expect(asked).toEqual(['select n from t', 'select nope from t', 'select boom']);
    expect(out[0]).toMatchObject({ sql: 'select n from t', columns: ['n'], cut: true, login: 'agent_reader' });
    expect(out[0]!.rows).toHaveLength(READ_ROWS);
    expect(String(out[0]!.rows![0]![0])).toHaveLength(501);
    expect(out[1]).toEqual({ sql: 'select nope from t', error: 'column "nope" does not exist' });
    expect(out[2]).toEqual({ sql: 'select boom', error: 'No CLAUDE_READ_TOKEN' });
    // A log: its newest lines, cut as rows are.
    const logs = await planReads(['--logs worker-logs worker=langquest-next minutes=120'], async () => ({ status: 200, ok: true, body: { login: 'agent_reader', lines: Array.from({ length: READ_ROWS + 3 }, (_, i) => `line ${i}`), truncated: false } }));
    expect(logs[0]).toMatchObject({ sql: '--logs worker-logs worker=langquest-next minutes=120', cut: true, login: 'agent_reader' });
    expect(logs[0]!.lines).toHaveLength(READ_ROWS);
    expect(logs[0]!.lines!.at(-1)).toBe(`line ${READ_ROWS + 2}`);
  });

  it('sends what Claude does next with each record, or removes the plan', () => {
    const fix = checkFix({ verdict: 'unconfirmed', noFix: 'No timing of each phase.', next: { do: 'Run a probe of the sync. Ask a@b.org', steps: '1. Probe. 2. Fix.', inHours: 0.25, probeAt: 'packages/sync/test' } });
    expect(planRecord('LAN-9', fix, 'took 4100 ms a@b.org\n')).toEqual({ issue: 'LAN-9', next: 'Run a probe of the sync. Ask [address]', steps: '1. Probe. 2. Fix.', inHours: 0.25, probe: 'took 4100 ms [address]', reads: null });
    // The reads the plan names go with it: only select or with, at most 6, no second statement.
    const reading = checkFix({ verdict: 'unconfirmed', noFix: 'x', next: { do: 'Read the syncs.', inHours: 0.25, reads: ['select 1;', 'delete from x', 'select 1; drop table x', ' with a as (select 1) select * from a', ...Array(8).fill('select 2')] } });
    expect(planRecord('LAN-9', reading).reads).toEqual(['select 1', 'with a as (select 1) select * from a', 'select 2', 'select 2', 'select 2', 'select 2']);
    expect(planRecord('LAN-9', fix, 'x'.repeat(PLAN_TEXT.probe + 50)).probe).toHaveLength(PLAN_TEXT.probe);
    // A manager that wrote no plan, or whose job failed, still has a next step: it tries again.
    expect(planRecord('LAN-9', checkFix({ verdict: 'unconfirmed', noFix: 'Unclear.' }))).toMatchObject({ next: expect.stringMatching(/^Claude tries again/), inHours: 1, probe: null });
    expect(planRecord('LAN-9', checkFix({}), '', 'unconfirmed')).toMatchObject({ next: expect.stringMatching(/^Claude tries again/) });
    // A fix, or a decision, removes the plan.
    // A run that ended with no fix.json is run again soon, never left at "not proven".
    expect(checkFix({ noFix: 'Claude wrote no fix.json.', ended: true }).ended).toBe(true);
    expect(checkFix({ verdict: 'fix', summary: 'S' }).ended).toBe(false);
    expect(planRecord('LAN-9', checkFix({ ended: true }), '', 'unconfirmed')).toMatchObject({ next: expect.stringMatching(/^Claude runs the manager again/), inHours: 0.25 });
    expect(fixRecord('LAN-9', { decision: 'none', reason: 'unconfirmed', why: 'x' }, checkFix({ ended: true })).verdict).toBeNull();
    expect(planRecord('LAN-9', checkFix({ verdict: 'fix', summary: 'S' }))).toEqual({ issue: 'LAN-9', next: null });
    expect(planRecord('LAN-9', checkFix({ verdict: 'decision', noFix: 'A choice.' }), '', 'decision')).toEqual({ issue: 'LAN-9', next: null });
  });

  it('starts no new fix but what a person sent and what can hurt the teams while more than 10 fix pull requests wait', async () => {
    const { FIX_PULLS_MAX, fixPullsWaiting, orderWhilePullsWait } = await import('./user-issues-fix.mjs');
    const pull = (ref: string, state = 'open') => ({ state, head: { ref } });
    const pulls = [...Array.from({ length: 11 }, (_, i) => pull(`user-issue/lan-${500 + i}`)), pull('claude/project-thread-x'), pull('user-issue/lan-9', 'closed'), pull('user-issue/lan-9-x'), null];
    expect(fixPullsWaiting(pulls)).toHaveLength(11);
    // A pull request whose issue is closed waits for no one.
    expect(fixPullsWaiting(pulls, ['LAN-500', 'LAN-510'])).toEqual(Array.from({ length: 9 }, (_, i) => `LAN-${501 + i}`));
    expect(fixPullsWaiting(null)).toEqual([]);
    const order = [{ issue: 'LAN-1', from: 'untried', sent: true }, { issue: 'LAN-2', from: 'back', sent: false }, { issue: 'LAN-3', from: 'research', priority: 3 }, { issue: 'LAN-4', from: 'research', priority: 2 }, { issue: 'LAN-5', from: 'untried', priority: 0 }];
    expect(orderWhilePullsWait(order, FIX_PULLS_MAX)).toBe(order);
    expect(orderWhilePullsWait(order, FIX_PULLS_MAX + 1).map((o) => o.issue)).toEqual(['LAN-1', 'LAN-4']);
    expect(orderWhilePullsWait(null, 99)).toEqual([]);
  });

  it('takes the most important issues in the order after the instructions, and says why', () => {
    const order = [
      { issue: 'LAN-3', from: 'untried', priority: 1, people: 1, kinds: 1, places: 0, times: 1 },
      { issue: 'LAN-1', from: 'research', priority: 0, people: 40, kinds: 2, places: 3, times: 90 },
      { issue: 'bad', from: 'untried' },
      { issue: 'LAN-2', from: 'plan', priority: 3, people: 0, kinds: 1, places: 0, times: 0 },
      { issue: 'LAN-4', from: 'untried', priority: 4, people: 99, kinds: 1, places: 0, times: 99 }
    ];
    expect(orderToTake(order, ['LAN-9'])).toEqual({ take: ['LAN-3', 'LAN-1'], handed: ['LAN-1'] });
    expect(orderToTake(order, ['LAN-3'])).toEqual({ take: ['LAN-1', 'LAN-2'], handed: ['LAN-1'] });
    expect(orderToTake(null, [])).toEqual({ take: [], handed: [] });
    // The strategist's plan: one issue of a group and one of an area in a run, and none of a group while another of it is in work.
    const planned = [
      { issue: 'LAN-5', from: 'untried', group: 0, lead: true, area: 'Sync', with: ['LAN-6'] },
      { issue: 'LAN-6', from: 'untried', group: 0, lead: false, area: 'Sync', with: ['LAN-5'] },
      { issue: 'LAN-7', from: 'untried', group: 1, lead: true, area: 'sync', with: [] },
      { issue: 'LAN-8', from: 'untried', group: 2, lead: false, area: 'review', with: ['LAN-20'], held: true },
      { issue: 'LAN-10', from: 'research', group: 3, lead: true, area: 'recording', with: [] },
      { issue: 'LAN-11', from: 'untried', group: null, lead: null, area: null, with: null }
    ];
    expect(orderToTake(planned, []).take).toEqual(['LAN-5', 'LAN-10', 'LAN-11']);
    // An issue this run takes already holds its group and its area.
    expect(orderToTake(planned, ['LAN-6']).take).toEqual(['LAN-10', 'LAN-11']);
    expect(FIX_MAX).toBe(3);
    expect(whyInOrder(order[1])).toBe('No priority · 40 people · 2 kinds · 3 places with the same mistake · 90 times');
    expect(whyInOrder(order[0])).toBe('Urgent · 1 person · 1 kind · 1 time');
    expect(whyInOrder({})).toBe('No priority');
    // A problem a person sent goes first (migration 20261124061500_user_reports.sql), and the why says so.
    expect(whyInOrder({ sent: true, priority: 4, people: 1 })).toBe('A person sent it · Low · 1 person');
  });

  it('sends the priority of each open issue the watch filed', () => {
    const open = { name: 'Todo', type: 'unstarted' };
    const read = [
      { identifier: 'LAN-1', priority: 2, state: open },
      { identifier: 'LAN-2', priority: 1, state: { name: 'Live', type: 'completed' } },
      { identifier: 'LAN-3', priority: 7, state: open },
      { identifier: 'LAN-4', priority: 0, state: open },
      { identifier: 'LAN-5', priority: 1, state: open }
    ];
    expect(prioritiesToSend([{ issue: 'LAN-1' }, { issue: 'LAN-2' }, { issue: 'LAN-3' }, { issue: 'LAN-4' }], read)).toEqual([{ issue: 'LAN-1', priority: 2 }, { issue: 'LAN-4', priority: 0 }]);
  });

  it('hands back the issues whose plan came due while there is room, and says the next step in Linear', () => {
    expect(dueToTake(['LAN-1', 'LAN-2', 'bad', 'LAN-3'], ['LAN-1'])).toEqual(['LAN-2', 'LAN-3']);
    expect(dueToTake(['LAN-4'], Array.from({ length: FIX_MAX }, (_, i) => `LAN-${10 + i}`))).toEqual([]);
    expect(dueToTake(null, [])).toEqual([]);
    const said = noFixComment('No timing of each phase.', 'https://run', { do: 'Run a probe of the sync.', steps: '1. Probe.', inHours: 2 }, Date.parse('2026-11-21T10:00:00Z'));
    expect(said).toContain('**The cause is not proven yet. Claude goes on.** No timing of each phase.');
    expect(said).toContain('**Next (at about 2026-11-21 12:00 UTC):** Run a probe of the sync.');
    expect(noFixComment('Why.', 'https://run')).toContain('**Claude looked for a fix and wrote none.** Why.');
  });

  it('writes a fix that did not pass again, as a plan with the reasons and what failed (retryOf)', () => {
    const again = { do: 'Claude writes the fix again (try 2 of 3): the last try did not merge, because a check failed.', steps: 'A test fails with the change.', inHours: 0.25, probeAt: null, reads: [] };
    const said = retryComment('A test fails with the change.', 'https://run', again, { typecheck: 'passed', tests: 'failed' }, Date.parse('2026-12-11T10:00:00Z'));
    expect(said).toContain('**Claude\'s fix did not pass its checks yet. Claude writes it again.** A test fails with the change.');
    expect(said).toContain('tests **failed**');
    expect(said).toContain('**Next (at about 2026-12-11 10:15 UTC):** Claude writes the fix again (try 2 of 3)');
    // The plan the Worker keeps: the manager's next try reads it, with the last lines of what failed.
    expect(planRecord('LAN-7', { verdict: 'fix', next: again }, 'FAIL apps/mobile/test/a.test.ts', 'checks'))
      .toEqual({ issue: 'LAN-7', next: again.do, steps: again.steps, inHours: 0.25, probe: 'FAIL apps/mobile/test/a.test.ts', reads: null });
  });
});

describe('a draft fix for each new issue', () => {
  // Without the GIT_* a git hook exports: in a worktree's pre-push hook GIT_DIR names the real repository,
  // and this fixture's commit landed on the branch being pushed, leaving only its two files (2026-11-05).
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', env });

  it('reads the paths git lists for a patch, both sides of a rename and binary files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fix-'));
    try {
      git(dir, 'init', '-q');
      writeFileSync(join(dir, 'a.ts'), 'export const a = 1;\n'.repeat(20));
      writeFileSync(join(dir, 'old name.ts'), 'export const b = 2;\n'.repeat(20));
      git(dir, 'add', '-A');
      git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'base');
      writeFileSync(join(dir, 'a.ts'), 'export const a = 3;\n'.repeat(20));
      git(dir, 'mv', 'old name.ts', 'new name.ts');
      writeFileSync(join(dir, 'pic.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]));
      git(dir, 'add', '-A');
      const patch = git(dir, 'diff', '--cached', '--binary', '-M');
      writeFileSync(join(dir, 'fix.patch'), patch);
      expect(pathsOf(git(dir, 'apply', '--numstat', '-z', 'fix.patch')).sort()).toEqual(['a.ts', 'new name.ts', 'pic.png']);
      // git lists only where a rename goes; where it came from is read from the patch.
      expect(oldPathsOf(patch).sort()).toEqual(['a.ts', 'old name.ts']);
      expect(oldPathsOf('diff --git a/x b/x\n--- "a/.github/\\tx"\n+++ b/x\n')).toEqual(['"a/.github/\\tx"']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a change to how the repository builds and deploys, its packages, secrets, agents or the watch, and one too big to review', () => {
    expect(fixRefusal(['apps/mobile/src/recording/recorder.ts', 'apps/mobile/test/recorder.test.ts'], 4000)).toBeNull();
    for (const p of ['.github/workflows/guardrails.yml', '.githooks/pre-commit', 'package.json', 'apps/mobile/package.json', 'package-lock.json', '.env.production',
      'apps/mobile/.env.production', '.npmrc', '.agents/skills/user-issues/SKILL.md', '.claude/settings.json', 'AGENTS.md', 'CLAUDE.md', 'scripts/user-issues.mjs',
      'scripts/linear-sync.mjs', 'scripts/research-team.mjs', '.agents/skills/research-team/SKILL.md', '.git/config', 'apps/.git/hooks/pre-commit', '../outside.ts', '/etc/passwd', '.user-issues/issue.json', '"a/.github/\\tx"',
      'apps/mobile/test/shot.jpg', 'apps/mobile/assets/x.PNG', 'apps/mobile/test/voice.m4a']) {
      expect(fixRefusal(['apps/mobile/src/a.ts', p], 100), p).toMatch(/which a draft fix may not$/);
    }
    // Every script the workflow copies before Claude runs is the watch's own: a fix may not change it.
    const copied = [...read('.github/workflows/user-issues.yml').matchAll(/cp ((?:scripts\/[\w.-]+ )+)"\$RUNNER_TEMP/g)].flatMap((m) => m[1]!.trim().split(' '));
    expect(copied.length).toBeGreaterThan(20);
    for (const p of [...copied, 'scripts/watch-model.d.mts', 'scripts/user-issues-fix.mjs']) expect(fixRefusal([p], 100), p).toMatch(/which a draft fix may not$/);
    expect(fixRefusal(['scripts/release-branches.mjs'], 100)).toBeNull();
    expect(fixRefusal([], 0)).toBe('it changes nothing');
    expect(fixRefusal(Array.from({ length: FIX_LIMITS.files + 1 }, (_, i) => `apps/mobile/src/f${i}.ts`), 100)).toMatch(/more than 30$/);
    expect(fixRefusal(['apps/mobile/src/a.ts'], FIX_LIMITS.bytes + 1)).toMatch(/more than 300$/);
  });

  it('takes Claude\'s summary or its reason for none, cut and without addresses, and only fixed words from the checks', () => {
    expect(checkFix({ summary: 'Saves the part before closing. Ask a@b.org', tests: 'recorder.test.ts' })).toEqual({ summary: 'Saves the part before closing. Ask [address]', tests: 'recorder.test.ts', noFix: '', answer: '', linear: [], verdict: 'review', cause: '', proof: '', why: '', twins: '', display: false, askFirst: false, next: null, card: null, lesson: null, offer: null, closeDraft: false, ended: false });
    expect(checkFix({ summary: 'S', askFirst: true }).askFirst).toBe(true);
    // The manager's card (2026-12-04, LAN-381): a title and the four lines, addresses out; none without what is wrong and the fix.
    const card = { title: 'Swahili Bibles missing from More Bibles', context: 'The Kabwa team opens More Bibles. Ask a@b.org', problem: 'The list shows only English Bibles.', known: 'The list reads only the main reference language.', solution: 'Show the Bibles of each team language.' };
    expect(checkFix({ summary: 'S', card }).card).toEqual({ ...card, context: 'The Kabwa team opens More Bibles. Ask [address]' });
    expect(cardOf({ ...card, solution: '' })).toBeNull();
    expect(cardOf('a card')).toBeNull();
    // How Claude knows the fix works (2026-12-15, LAN-378): kept, and in Linear under its own name.
    expect(cardOf({ ...card, proven: 'A new test taps Start twice.' })).toMatchObject({ proven: 'A new test taps Start twice.' });
    expect(cardText({ ...card, proven: 'A new test taps Start twice.' })).toContain('**How Claude knows the fix works:** A new test taps Start twice.');
    // How Claude proved the cause (2026-12-15, LAN-322): kept, and Linear says whether the cause is proven.
    expect(cardOf({ ...card, causeProof: 'All 12 lists left out Swahili. Ask a@b.org' })).toMatchObject({ causeProof: 'All 12 lists left out Swahili. Ask [address]' });
    expect(cardText({ ...card, causeProof: 'All 12 lists left out Swahili.' })).toContain('**The cause (proven):** The list reads only the main reference language.\n\n**How Claude proved the cause:** All 12 lists left out Swahili.');
    expect(cardText(card)).toContain('**The cause (not proven yet):** The list reads only the main reference language.');
    expect(cardText(card)).not.toContain('How Claude proved the cause');
    expect(cardOf({ ...card, title: '', known: 'x'.repeat(400) })).toMatchObject({ title: null, known: expect.stringMatching(new RegExp(`^x{1,${LIMITS.line}}…?$`)) });
    expect(fixRecord('LAN-9', { decision: 'waits', reason: 'review', pr: 7 }, checkFix({ summary: 'S', card })).card).toMatchObject({ problem: card.problem });
    expect(fixRecord('LAN-9', { decision: 'none', reason: 'unconfirmed' }, { ...checkFix({ summary: 'S', card }), ended: true })).not.toHaveProperty('card');
    expect(fixRecord('LAN-9', { decision: 'waits', reason: 'review', pr: 7 }, checkFix({ summary: 'S' }))).not.toHaveProperty('card');
    // An answer that proved the cause or the fix and changed nothing reaches the card too (2026-12-16, LAN-414).
    const provedCard = { ...card, causeProof: 'A test fails one save, as the phone did.', proven: 'The test passes with the fix.' };
    expect(provedRecord('LAN-9', { merged: 1101 }, { ...checkFix({ summary: 'S', card: provedCard }), verdict: 'fix' })).toMatchObject({ decision: 'merge', pr: 1101, card: { causeProof: provedCard.causeProof, proven: provedCard.proven } });
    expect(provedRecord('LAN-9', { open: 1090 }, { ...checkFix({ summary: 'S', card: provedCard }), verdict: 'fix' })).toMatchObject({ decision: 'waits', reason: 'review', pr: 1090 });
    expect(provedRecord('LAN-9', { open: 1100 }, { ...checkFix({ summary: 'S', card: provedCard }), verdict: 'decision' })).toMatchObject({ decision: 'waits', reason: 'decision', pr: 1100 });
    expect(provedRecord('LAN-9', { merged: 1101 }, checkFix({ summary: 'S', card }))).toBeNull();
    expect(provedRecord('LAN-9', { merged: 1101 }, { ...checkFix({ summary: 'S', card: provedCard }), ended: true })).toBeNull();
    expect(provedRecord('LAN-9', {}, checkFix({ summary: 'S', card: provedCard }))).toBeNull();
    // Another pull request fixed it while the draft fix was closed (2026-12-17, LAN-387): the issue's links name it.
    expect(linkedPulls(['https://github.com/genesis-ai-dev/langquest-next/pull/942', 'https://github.com/genesis-ai-dev/langquest-next/pull/975', 'https://github.com/genesis-ai-dev/langquest-next/pull/975/files', 'https://github.com/other/repo/pull/2000', 'https://linear.app/x', null], 942)).toEqual([975]);
    expect(linkedPulls(['https://github.com/genesis-ai-dev/langquest-next/pull/12', 'https://github.com/genesis-ai-dev/langquest-next/pull/30'])).toEqual([30, 12]);
    expect(linkedPulls(undefined)).toEqual([]);
    expect(checkFix({ summary: 'S', answer: ' I moved the wait.  \r\n\n\n\n1. Ask a@b.org ' }).answer).toBe('I moved the wait.\n\n1. Ask [address]');
    expect(checkFix({ summary: 'S', answer: 'x'.repeat(2000) }).answer).toHaveLength(FIX_LIMITS.answer);
    expect(checkFix({ noFix: 'Needs a store build.' }).noFix).toBe('Needs a store build.');
    expect(checkFix({}).noFix).toBe('Claude wrote no summary of a change.');
    expect(checkFix(null).noFix).toBe('Claude wrote no summary of a change.');
    expect(checkFix({ summary: 'x'.repeat(5000) }).summary).toHaveLength(FIX_LIMITS.summary);
    expect(checkResults({ typecheck: 'passed', tests: 'none' })).toEqual({ typecheck: 'passed', tests: 'none' });
    expect(checkResults({ typecheck: 'passed **really**', tests: 1 })).toEqual({ typecheck: 'not run', tests: 'not run' });
    expect(FIX_MAX).toBe(3);
    expect(fixBranch('LAN-230')).toBe('user-issue/lan-230');
  });

  it('puts the manager\'s card on an issue the watch filed: the title, and the card in place of the watch\'s summary', () => {
    const card = checkFix({ summary: 'S', card: { title: 'Swahili Bibles missing from More Bibles', context: 'The Kabwa team opens More Bibles.', problem: 'The list shows only English Bibles.', known: 'The list reads only the main reference language.', solution: 'Show the Bibles of each team language.' } }).card;
    const description = issueDescription({ summary: 'A first guess.' }, [], RUN);
    const issue = { id: 'x', identifier: 'LAN-381', title: `${PREFIX}Swahili Bible missing`, description };
    const out = cardInLinear(issue, card);
    expect(out?.title).toBe(`${PREFIX}Swahili Bibles missing from More Bibles`);
    expect(out?.description).toMatch(/^\*\*Who and where:\*\* The Kabwa team opens More Bibles\.\n\n\*\*What is wrong:\*\* The list shows only English Bibles\.\n\n\*\*The cause \(not proven yet\):\*\* .+\n\n\*\*The fix:\*\* Show the Bibles of each team language\.\n\n/);
    expect(out?.description).not.toContain('A first guess.');
    expect(out?.description.slice(out.description.indexOf(WATCH_SAW))).toBe(description.slice(description.indexOf(WATCH_SAW)));
    // The same card again changes nothing; an issue a person filed keeps the person's words; no card, no change.
    expect(cardInLinear({ ...issue, ...out }, card)).toBeNull();
    expect(cardInLinear({ ...issue, title: 'Bibles are missing' }, card)).toBeNull();
    expect(cardInLinear({ ...issue, description: 'A person wrote this.' }, card)).toBeNull();
    expect(cardInLinear(issue, null)).toBeNull();
  });

  it('opens a pull request that links the issue, says what ran and that its checks wait for a person, and tells the issue', () => {
    const issue = { identifier: 'LAN-230', url: 'https://linear.app/frontierrandd/issue/LAN-230' };
    const body = fixBody(issue, { summary: 'Saves the part before closing.', tests: 'recorder.test.ts', noFix: '' }, { typecheck: 'passed', tests: 'failed' }, RUN);
    expect(body).toContain('A draft fix for [LAN-230](https://linear.app/frontierrandd/issue/LAN-230)');
    expect(body).toContain('Saves the part before closing.\n\n**Tests:** recorder.test.ts');
    expect(body).toContain(`**In the workflow:** typecheck passed; tests **failed** ([run](${RUN})).`);
    expect(body).toContain('CI runs when a person marks this pull request Ready for review.');
    expect(fixComment({ number: 330, url: 'https://github.com/genesis-ai-dev/langquest-next/pull/330' }, { typecheck: 'passed', tests: 'none' }))
      .toBe('**Claude wrote a draft fix:** [PR 330](https://github.com/genesis-ai-dev/langquest-next/pull/330).\n\nTypecheck passed; no tests near the change.\n\nReview it, then mark it Ready for review on GitHub to run CI and merge it.');
    expect(noFixComment('Needs a store build.', RUN)).toBe(`**Claude looked for a fix and wrote none.** Needs a store build.\n\nThe watch for user issues: ${RUN}`);
    expect(branchComment('user-issue/lan-230', RUN)).toContain('[Open it](https://github.com/genesis-ai-dev/langquest-next/compare/main...user-issue/lan-230?expand=1)');
  });

  it('records a fix whose pull request GitHub refused, with a try again, so the card never stops at "started a try"', () => {
    const fix = checkFix({ summary: 'Sends diagnostics after a failed sync.', tests: 't', verdict: 'review', cause: 'The catch never called onSettled, so no delivery.', proof: 'Two tests fail on main.' });
    const why = refusedWhy('user-issue/lan-315', 403, 'GitHub Actions is not permitted to create or approve pull requests.');
    expect(why).toBe('Claude wrote a fix, on the branch user-issue/lan-315. GitHub did not let the workflow open its pull request (403: GitHub Actions is not permitted to create or approve pull requests.). Claude tries again in 6 hours.');
    const record = fixRecord('LAN-315', { decision: 'none', reason: 'app', why }, fix);
    expect(record).toMatchObject({ decision: 'none', reason: 'app', pr: null, verdict: 'review' });
    const plan = planRecord('LAN-315', { ...fix, next: OPEN_AGAIN }, '', 'app');
    expect(plan).toMatchObject({ issue: 'LAN-315', next: OPEN_AGAIN.do, inHours: 6 });
    expect(() => model.parseLooked({ sha: 'a'.repeat(40), runUrl: RUN, fixes: [record], plans: [plan] })).not.toThrow();
    // A step that failed before the Worker heard of the try: no verdict, and Claude runs again soon (ENDED).
    const ended = fixRecord('LAN-315', { decision: 'none', reason: 'unconfirmed', why: "The step that saves the try's result failed: x" }, { ...fix, ended: true });
    expect(ended.verdict).toBeNull();
    expect(planRecord('LAN-315', { ...fix, ended: true }, '', 'unconfirmed').inHours).toBe(0.25);
  });

  it('opens a new try\'s fix on a branch an earlier try left with no pull request, and never stops there', () => {
    const src = read('scripts/user-issues.mjs');
    expect(src).not.toContain('is there already; nothing done');
    expect(src).toContain("`${replace ? '+' : ''}${newFixCommit(message)}:refs/heads/${branch}`");
  });
});

describe("an admin's instructions from the ops dashboard", () => {
  const A = '0d000000-0000-4000-8000-0000000000a1';
  const B = '0d000000-0000-4000-8000-0000000000a2';
  const C = '0d000000-0000-4000-8000-0000000000a3';

  it('hands their issues to the fix jobs after the new issues, while there is room, and takes only those', () => {
    expect(notesToTake([{ issue: 'LAN-284', ids: [A, B] }, { issue: 'LAN-292', ids: [C] }], ['LAN-300'])).toEqual({ fixes: ['LAN-300', 'LAN-284', 'LAN-292'], taken: [A, B, C] });
    // Three new issues fill the run: the instructions wait for the next one.
    expect(notesToTake([{ issue: 'LAN-284', ids: [A] }], ['LAN-300', 'LAN-301', 'LAN-302'])).toEqual({ fixes: ['LAN-300', 'LAN-301', 'LAN-302'], taken: [] });
    expect(notesToTake([{ issue: 'LAN-284', ids: [A] }, { issue: 'LAN-292', ids: [B] }], ['LAN-300', 'LAN-301'])).toEqual({ fixes: ['LAN-300', 'LAN-301', 'LAN-284'], taken: [A] });
    // Before the Worker sends any, and for what is not an issue or an id.
    expect(notesToTake(undefined, ['LAN-300'])).toEqual({ fixes: ['LAN-300'], taken: [] });
    // A fault that a film check found comes after what people wrote and what can hurt the teams, one in a run, and none
    // while more than 10 fixes wait.
    const film = (issue: string, id: string) => ({ issue, ids: [id], claude: true });
    const found = [film('LAN-1', A), film('LAN-2', B), { issue: 'LAN-3', ids: [C], claude: false }];
    expect(notesToTake(found, [])).toEqual({ fixes: ['LAN-3'], taken: [C] });
    expect(filmsToTake(found, ['LAN-3'], 10)).toEqual({ fixes: ['LAN-3', 'LAN-1'], taken: [A] });
    expect(filmsToTake(found, ['LAN-3'], 11)).toEqual({ fixes: ['LAN-3'], taken: [] });
    expect(filmsToTake(found, ['LAN-3', 'LAN-4', 'LAN-5'], 0).taken).toEqual([]);
    expect(notesToTake([{ issue: 'x; rm', ids: [A] }, { issue: 'LAN-284', ids: ['x'] }, null, { issue: 'LAN-292' }], [])).toEqual({ fixes: [], taken: [] });
    expect(noteIdsOf({ ids: [A, A, 'LAN-9', 7, B] })).toEqual([A, B]);
    expect(noteIdsOf(null)).toEqual([]);
  });

  it('closes the draft fix only when an admin asked to take it back (LAN-539, 2026-12-22)', () => {
    expect(checkFix({ noFix: 'x', closeDraft: true }).closeDraft).toBe(true);
    expect(checkFix({ noFix: 'x', closeDraft: 'yes' }).closeDraft).toBe(false);
    expect(closedSaid(1342, true)).toBe('I closed the draft fix, pull request 1342. Nothing in the app changed.');
    expect(closedSaid(1342, false)).toContain('still open');
    expect(closedSaid(null, false)).toBe('There is no open draft fix to close.');
    for (const t of [closedSaid(1342, true), closedSaid(1342, false)]) expect(cardWordProblems(t)).toEqual([]);
    const src = readFileSync(new URL('./user-issues.mjs', import.meta.url), 'utf8');
    const part = src.slice(src.indexOf('if (person && fix.closeDraft)'), src.indexOf('if (person && fix.closeDraft)') + 700);
    // Only a draft: a pull request that a person marked ready stays open.
    expect(part).toContain('pull?.draft === true');
  });

  it('says in a person\'s words that a fix Claude wrote was not kept, why, and what to do', () => {
    expect(refusalSaid('refused the draft fix: it changes .env.development, which a draft fix may not')).toBe(
      'Claude wrote a fix, but no pull request was made. The fix also changed a settings file of the app. Claude may not change such a file, so the system did not keep any part of the fix. Send a new message on this card to make Claude write the fix again.');
    expect(refusalSaid('refused the draft fix: it changes 31 files, more than 30')).toContain('too many files for one fix (31 files, more than 30)');
    expect(refusalSaid('refused the draft fix: it is 300 KB, more than 200')).toContain('too big for one fix (300 KB, more than 200)');
    for (const r of ['refused the draft fix: it changes .github/x.yml, which a draft fix may not', 'refused the draft fix: it changes scripts/user-issues.mjs, which a draft fix may not', 'refused the draft fix: it changes nothing', 'refused the draft fix: it is 300 KB, more than 200']) {
      expect(refusalSaid(r)).not.toContain('refused the draft fix');
      expect(cardWordProblems(refusalSaid(r))).toEqual([]);
      expect(cardWordProblems(refusalSaid(r, true))).toEqual([]);
    }
    expect(refusalSaid('refused the draft fix: it changes nothing', true)).toContain('Claude now writes the fix again by itself');
  });

  it('leaves out the sandbox\'s empty files and the paths a fix may not change, and keeps the rest of the fix', () => {
    const { stubs, refused } = partsLeftOut([
      { path: '.env.development', status: 'A', size: 0 },
      { path: 'apps/mobile/.npmrc', status: 'A', size: 0 },
      { path: 'packages/sync/yarn.lock', status: 'A', size: 0 },
      { path: '.env.test', status: 'A', size: 12 },
      { path: '.github/workflows/x.yml', status: 'M', size: 40 },
      { path: 'package-lock.json', status: 'M', size: 400 },
      { path: 'packages/sync/src/syncClient.ts', status: 'M', size: 900 },
      { path: 'packages/sync/test/keptSweep.test.ts', status: 'A', size: 0 },
      { path: '../outside', status: 'A', size: 0 }
    ]);
    // An empty new file of a sandbox name, in any folder, goes with no word; a .env file with text is a change a fix may not make.
    expect(stubs).toEqual(['.env.development', 'apps/mobile/.npmrc', 'packages/sync/yarn.lock']);
    expect(refused).toEqual(['.env.test', '.github/workflows/x.yml', 'package-lock.json']);
    expect(leftOutSaid([])).toBe('');
    const said = leftOutSaid(refused);
    expect(said).toBe('The system kept Claude\'s fix but left out some changes. Claude changed a settings file of the app. Claude changed a file of the automatic jobs on GitHub. Claude changed the list of packages that the app uses. Claude may not change such files.');
    expect(leftOutSaid(['.github/x.yml'])).toContain('left out one change.');
    expect(cardWordProblems(said)).toEqual([]);
  });

  it('says plainly that the workflow lost a fix, and gives it back to Claude, up to 3 tries in all', () => {
    // LAN-385, 2026-12-14: lost three times; the card said "a person must decide" and "Claude wrote no answer".
    for (const again of [true, false]) expect(cardWordProblems(lostSaid(again))).toEqual([]);
    expect(lostSaid(true)).toContain('Claude did nothing wrong. Claude now writes the fix again by itself');
    const one = lostAgainOf(1);
    expect(fixTryOf({ next: one?.do })).toBe(2);
    expect(lostAgainOf(3)).toBeNull();
    const said = againComment(lostSaid(true), RUN, one, Date.parse('2026-12-15T00:00:00Z'));
    expect(said).toContain("**Claude's fix was not kept. Claude writes it again.**");
    expect(said).not.toContain('The cause is not proven');
    expect(againComment('x', RUN, null)).toContain("**Claude's fix was not kept.** x");
  });

  it('hands the job open a result when the fix job stopped before it saved the change', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'fix-lost-'));
    const out = join(tmp, 'out'), notes = join(tmp, 'notes.json');
    const id = '0d000000-0000-4000-8000-0000000000aa';
    writeFileSync(notes, JSON.stringify({ ids: [id], saysMerge: false, go: false }));
    const run = () => execFileSync('node', [new URL('./user-issues.mjs', import.meta.url).pathname, 'fix-lost', '.user-issues'], { env: { ...process.env, FIX_OUT: out, FIX_NOTES: notes, FIX_MODEL: 'opus', FIX_EFFORT: 'high' }, encoding: 'utf8' });
    run();
    const fix = JSON.parse(readFileSync(join(out, 'fix.json'), 'utf8'));
    expect(fix.noFix).toBe(LOST_NOFIX);
    expect(fix.ended).toBe(false);
    expect(JSON.parse(readFileSync(join(out, 'notes.json'), 'utf8')).ids).toEqual([id]);
    // A result the patch step saved stays as it is.
    writeFileSync(join(out, 'fix.json'), '{"summary":"kept"}');
    run();
    expect(readFileSync(join(out, 'fix.json'), 'utf8')).toBe('{"summary":"kept"}');
    rmSync(tmp, { recursive: true, force: true });
    const yml = read('.github/workflows/user-issues.yml');
    const fixJob = yml.slice(yml.indexOf('\n  fix:\n'), yml.indexOf('\n  check:\n'));
    const steps = fixJob.split(/\n {6}- /);
    const lost = steps.findIndex((x) => x.includes('user-issues.mjs" fix-lost .user-issues'));
    expect(steps[lost]).toContain('if: ${{ failure() }}');
    expect(lost).toBeGreaterThan(steps.findIndex((x) => x.includes('fix-patch .user-issues')));
    expect(steps[lost + 1]).toContain('name: user-issue-fix-${{ matrix.issue }}');
    expect(steps[lost + 1]).toContain('if: ${{ always() }}');
  });

  // docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md
  it('counts no try when the Claude plan refused the manager before it did any work', () => {
    expect(cardWordProblems(NO_START_SAID)).toEqual([]);
    // The same try again: the next run reads the number back from the plan.
    for (const n of [1, 2, 3]) expect(fixTryOf({ next: noStartAgainOf(n).do })).toBe(n);
    expect(noStartAgainOf(2).inHours).toBe(0.25);
    const tmp = mkdtempSync(join(tmpdir(), 'fix-nostart-'));
    const out = join(tmp, 'out'), notes = join(tmp, 'notes.json'), session = join(tmp, 'manager.json');
    const id = '0d000000-0000-4000-8000-0000000000ab';
    writeFileSync(notes, JSON.stringify({ ids: [id], saysMerge: false, go: false }));
    const refusal = { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'seven_day', resetsAt: Math.floor(Date.now() / 1000) + 86400 } };
    const run = (messages: unknown[]) => {
      rmSync(out, { recursive: true, force: true });
      writeFileSync(session, JSON.stringify(messages));
      execFileSync('node', [new URL('./user-issues.mjs', import.meta.url).pathname, 'fix-lost', '.user-issues'], { env: { ...process.env, FIX_OUT: out, FIX_NOTES: notes, FIX_EXECUTION: session, FIX_MODEL: 'opus', FIX_EFFORT: 'high' }, encoding: 'utf8' });
      return JSON.parse(readFileSync(join(out, 'fix.json'), 'utf8'));
    };
    const refused = run([refusal, { type: 'result', is_error: true, num_turns: 1 }]);
    expect(refused.noFix).toBe(NO_START_NOFIX);
    expect(JSON.parse(readFileSync(join(out, 'notes.json'), 'utf8')).ids).toEqual([id]);
    // A session that worked and then lost its change is a lost try, as before.
    const worked = run([{ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: {} }] } }, refusal, { type: 'result', is_error: true }]);
    expect(worked.noFix).toBe(LOST_NOFIX);
    rmSync(tmp, { recursive: true, force: true });
    // The job `open` answers no instruction then (no `result`), so the watch takes it again, and says nothing in Linear.
    const script = read('scripts/user-issues.mjs');
    const tell = script.slice(script.indexOf('const tellNoStart = async'), script.indexOf('const tellLost = async'));
    expect(tell).toContain('next: noStartAgainOf(await tryNow())');
    expect(tell).not.toMatch(/result:|api\.comment/);
    expect(script.indexOf('if (fix.noFix === NO_START_NOFIX) return tellNoStart();')).toBeLessThan(script.indexOf('if (fix.noFix === LOST_NOFIX) return tellLost();'));
    const yml = read('.github/workflows/user-issues.yml');
    expect(yml.match(/FIX_EXECUTION: \$\{\{ runner\.temp \}\}\/manager\.json/g)).toHaveLength(2);
  });

  it('starts no Claude while its plan is full: nothing is judged, handed out or handed back, and no try is counted', () => {
    const yml = read('.github/workflows/user-issues.yml');
    const jobs = Object.fromEntries(yml.slice(yml.search(/^jobs:$/m)).split(/^ {2}(?=[\w-]+:$)/m).slice(1).map((b) => [b.match(/^([\w-]+):/)![1], b]));
    const stepsOf = (job: string) => jobs[job].split(/\n {6}- /);
    const step = (job: string, name: string) => stepsOf(job).find((s) => s.startsWith(`name: ${name}`))!;
    // Each gate asks with the token of the Claude it guards, before that Claude, and a failed gate stops nothing.
    for (const job of ['plan', 'research']) {
      const gate = step(job, "Is the agent team's Claude plan full");
      expect(gate, job).toContain('CLAUDE_CODE_OAUTH_TOKEN: ${{ secrets.AGENT_TEAM_CLAUDE_TOKEN }}');
      expect(gate, job).toContain('continue-on-error: true');
      expect(gate, job).toContain('run: node scripts/claude-plan.mjs gate');
      expect(gate, job).toContain("if: env.HAS_TEAM_TOKEN == 'true'");
    }
    const look = step('watch', "Is the watch's Claude plan full");
    expect(look).toContain('CLAUDE_CODE_OAUTH_TOKEN: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}');
    expect(look).toContain('continue-on-error: true');
    expect(look).toContain("if: steps.watch.outputs.look != '0' && env.HAS_CLAUDE_TOKEN == 'true'");
    expect(jobs['watch'].indexOf("Is the watch's Claude plan full")).toBeLessThan(jobs['watch'].indexOf('name: Claude looks'));
    // The watch: no look, and the step after it knows why there is no verdict and hands the fix jobs nothing.
    expect(step('watch', 'Claude looks')).toContain("if: steps.watch.outputs.look != '0' && steps.lookplan.outputs.full != 'true'");
    expect(step('watch', 'Production reads for Claude')).toContain("steps.lookplan.outputs.full != 'true'");
    expect(jobs['watch']).toContain('LOOK_HELD: ${{ steps.lookplan.outputs.full }}');
    expect(jobs['watch']).toContain('CLAUDE_PLAN_FULL: ${{ needs.plan.outputs.full }}');
    expect(jobs['watch']).toContain("env.HAS_TEAM_TOKEN == 'true' && needs.plan.outputs.full != 'true'");
    expect(jobs['plan']).toContain('full: ${{ steps.plan.outputs.full }}');
    expect(step('follow', 'The pull requests that did not get into main')).toContain('CLAUDE_PLAN_FULL: ${{ needs.plan.outputs.full }}');
    expect(jobs['research']).toContain('CLAUDE_PLAN_FULL: ${{ steps.plan.outputs.full }}');
    const watch = read('scripts/user-issues.mjs');
    expect(watch).toContain("const lookHeld = process.env.LOOK_HELD === 'true' && !existsSync(path);");
    expect(watch).toContain("const planFull = process.env.CLAUDE_PLAN_FULL === 'true';");
    // A pull request that needs a change waits for the plan: it is not handed back, and it does not become a draft.
    const team = read('scripts/agent-team.mjs');
    const held = team.indexOf("if (step.act === 'fix' && planFull) {");
    expect(held).toBeGreaterThan(0);
    expect(held).toBeLessThan(team.indexOf("if (step.act === 'fix' && repairs.length >= REPAIR_MAX) {"));
    expect(team).toContain("const team = TEAM_WORKS && process.env.HAS_TEAM_TOKEN === 'true';");
    expect(read('scripts/agent-research.mjs')).toContain("process.env.CLAUDE_PLAN_FULL === 'true'");
  });

  it('gives a fix the workflow did not keep back to Claude, up to 3 tries in all', () => {
    const one = refusedAgainOf('refused the draft fix: it is 300 KB, more than 200', 1);
    expect(one?.do).toBe('Claude writes the fix again (try 2 of 3): the workflow did not keep the last fix, because it is 300 KB, more than 200.');
    expect(one?.inHours).toBe(0.25);
    // The next run reads the try from the plan, as for a fix a check stopped.
    expect(fixTryOf({ next: one?.do })).toBe(2);
    expect(refusedAgainOf('x', 2)?.do).toContain('try 3 of 3');
    expect(refusedAgainOf('x', 3)).toBeNull();
  });

  it("answers with Claude's words, or fixed ones, then what the workflow adds, and never an address", () => {
    const fix = (answer = '') => ({ summary: 'S', tests: '', noFix: '', answer });
    expect(noteAnswer(fix('I moved the wait.'), 'changed')).toBe('I moved the wait.');
    expect(noteAnswer(fix(), 'changed')).toBe('Claude changed the draft fix.');
    expect(noteAnswer(fix(), 'answered', 'The pull request of the draft fix is not open, so the draft fix did not change.'))
      .toBe('Claude changed nothing.\n\nThe pull request of the draft fix is not open, so the draft fix did not change.');
    expect(noteAnswer(fix(), 'none', 'refused the draft fix: it changes .github/x.yml, which a draft fix may not')).toBe('refused the draft fix: it changes .github/x.yml, which a draft fix may not');
    expect(noteAnswer(fix(), 'none')).toBe('');
    expect(noteAnswer(fix('Ask a@b.org.'), 'answered')).toBe('Ask [address].');
    // What only the Worker reads as an address goes too, so the answer is never refused.
    const odd = noteAnswer(fix('See "x"@y.zz in the code.'), 'answered');
    expect(odd).not.toContain('@');
    expect(model.EMAIL.test(odd)).toBe(false);
    expect(noteAnswer(fix('x'.repeat(990)), 'answered', 'y'.repeat(50))).toHaveLength(FIX_LIMITS.answer);
    expect(FIX_LIMITS.answer).toBe(model.ANSWER_MAX);
  });

  it('tells the issue when the draft fix changed', () => {
    expect(updateComment({ number: 330, url: 'https://github.com/genesis-ai-dev/langquest-next/pull/330' }, { typecheck: 'passed', tests: 'passed' }))
      .toBe('**Claude changed the draft fix** ([PR 330](https://github.com/genesis-ai-dev/langquest-next/pull/330)) after an instruction from the ops dashboard.\n\nTypecheck passed; tests passed.\n\nReview it, then mark it Ready for review on GitHub to run CI and merge it.');
  });

  it('tells the issue when a new try changed the draft fix', () => {
    expect(updateComment({ number: 330, url: 'https://github.com/genesis-ai-dev/langquest-next/pull/330' }, { typecheck: 'passed', tests: 'passed' }, false))
      .toContain('([PR 330](https://github.com/genesis-ai-dev/langquest-next/pull/330)) in a new try.');
  });
});

describe('what Claude looks at besides the counts', () => {
  const at = '2026-11-04T04:29:00Z';
  const rec = (minsBefore: number, kind: string, n: Record<string, number>, t: Record<string, string> = {}) => ({
    at: new Date(Date.parse(at) - minsBefore * 60_000).toISOString(), receivedAt: at, kind, n, t
  });
  const phone = {
    installId: 'inst-1', build: 'android update 01a1a398', phone: { os: 'android', osVersion: '11', model: 'moto e' },
    firstSeen: '2026-10-20T00:00:00Z', lastSeen: at, from: '2026-11-01T04:29:00Z', to: '2026-11-04T05:29:00Z',
    records: [
      rec(2, 'transfer', { count: 3, bytes: 3_145_728, ms: 36_000, maxMs: 21_000 }, { dir: 'down', src: 'lang' }),
      rec(5, 'transfer', { count: 2, bytes: 0, ms: 9000, maxMs: 6000, failOffline: 1, failOther: 1 }, { dir: 'down', src: 'source' }),
      rec(6, 'audio', { plays: 4, playFail: 1, waits: 3, waitMs: 21_000, maxWaitMs: 14_000 }),
      rec(8, 'open', { ms: 14_000 }, { cold: 'no' }),
      rec(9, 'device', { freeDiskMb: 820, totalDiskMb: 16_000, blobsWanted: 12, dbMb: 40 }),
      rec(45, 'transfer', { count: 50, ms: 1000 }, { dir: 'down', src: 'lang' })
    ]
  };

  it('asks for each problem\'s pictures and phone first, then a few phones of every other kind, at most twelve', () => {
    const many = kind('transfer:down:lang:failOther', { installIds: Array.from({ length: 30 }, (_, i) => `inst-${i}`) });
    const plan = evidencePlan([ERR, many, FB, kind('feedback:0d000000-0000-4000-8000-000000000002', { feedback: { ...FB.feedback!, id: 'not-an-id', screenshot: true, installId: '../x' } })]);
    expect(plan.media).toEqual(['0d000000-0000-4000-8000-000000000001']);
    expect(plan.phones[0]).toEqual({ installId: 'inst-1', at: '2026-11-03T09:00:00Z' });
    expect(plan.phones.map((p) => p.installId)).toEqual(['inst-1', 'inst-2', 'inst-0']);
    const lots = evidencePlan(Array.from({ length: 10 }, (_, i) => kind(`error:E${i}@x:-`, { installIds: [`a-${i}`, `b-${i}`, `c-${i}`] })));
    expect(lots.phones).toHaveLength(EVIDENCE_PHONES);
    expect(lots.media).toEqual([]);
  });

  it('keeps the pictures as JPEG files and the records as JSON on the runner, and goes on without what it could not have', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'evidence-'));
    try {
      const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64');
      const asked: string[] = [];
      const got = await fetchEvidence(dir, { media: ['0d000000-0000-4000-8000-000000000001', '0d000000-0000-4000-8000-000000000002'], phones: [{ installId: 'inst-1', at }, { installId: 'gone', at: null }] }, async (q: string) => {
        asked.push(q);
        if (q.includes('000000000002')) throw new Error('GET: HTTP 500');
        if (q.startsWith('?media=')) return { screenshot: jpeg, picture: Buffer.from('<svg>').toString('base64') };
        return q.includes('inst-1') ? phone : null;
      });
      expect(asked).toEqual(['?media=0d000000-0000-4000-8000-000000000001', '?media=0d000000-0000-4000-8000-000000000002', `?phone=inst-1&at=${encodeURIComponent(at)}`, '?phone=gone']);
      const shot = got.media['0d000000-0000-4000-8000-000000000001']!;
      expect(readFileSync(shot.screenshot!)).toEqual(Buffer.from(jpeg, 'base64'));
      expect(shot.picture).toBeNull();
      expect(got.media['0d000000-0000-4000-8000-000000000002']).toEqual({ screenshot: null, picture: null });
      expect(JSON.parse(readFileSync(got.phones['inst-1']!.path, 'utf8'))).toEqual(phone);
      expect(got.phones['gone']).toBeUndefined();
      expect(shot.screenshot!.startsWith(join(dir, 'evidence'))).toBe(true);

      const [err, fb] = withEvidence([ERR, FB], got);
      expect(fb!.evidence).toEqual({ screenshot: shot.screenshot, picture: null, phones: [got.phones['inst-1']!.path] });
      expect(fb!.phoneFacts).toEqual(phoneFacts(phone, FB.feedback!.at));
      expect(err!.evidence).toEqual({ screenshot: null, picture: null, phones: [got.phones['inst-1']!.path] });
      expect(err).not.toHaveProperty('phoneFacts');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('says what the phone did in the half hour before, from the records alone', () => {
    expect(phoneFacts(phone, at)).toEqual([
      'moto e, android 11 · android update 01a1a398',
      'Downloads (lang): 3 files, 3.0 MB, 12 s each on average, slowest 21 s',
      'Downloads (source): 2 files, 4.5 s each on average, slowest 6.0 s, 2 failed (failOffline 1, failOther 1)',
      'Audio: plays 4, playFail 1',
      'Plays waited for sound: 7.0 s on average, longest 14 s (3 plays)',
      'Open: 1 time, slowest 14 s',
      `Disk, ${when(phone.records[4]!.at)}: 820 MB free of 16000 MB, 12 files wanted, database 40 MB`
    ]);
    expect(phoneFacts({ ...phone, phone: {}, records: [] }, at)).toEqual(['phone ? · android update 01a1a398', 'No downloads, plays, opens, syncs or errors recorded in the half hour before it.']);
  });

  it('puts the phone\'s numbers under a problem sent from help mode', () => {
    const facts = factsOf({ ...FB, phoneFacts: phoneFacts(phone, at) });
    expect(facts).toContain('**That phone in the half hour before**');
    expect(facts).toContain('- Downloads (lang): 3 files, 3.0 MB, 12 s each on average, slowest 21 s');
    expect(factsOf(FB)).not.toContain('That phone');
  });

  it('knows the ids and words of what was sent, as Linear gives the issue back, and keeps them out of a public change', () => {
    const description = [
      'Playback is slow.', '', '**Sent from help mode** on Nov 3', '', '> Playback is super slow on this lower end phone. Just tried to play audio now.', '> ok', '',
      '+++ Agent notes', '', 'Kinds (the watch matches later records to this issue by these lines; keep them):', '',
      '* `feedback:a316558c-474c-46f1-8f48-672fc38ea87d`', '- `audio:playFail`', '',
      'Phones that hit it, for `npm run diag -- --hosted timeline <installId> --days 3`:', '', '* eae9b9ed-7c59-41c5-9dc4-173b84a3860d', '- inst-0001', '',
      'Not investigated in code.', '- not-a-phone-0001', '+++'
    ].join('\n');
    const priv = privateOf(description);
    expect(priv.feedback).toEqual(['a316558c-474c-46f1-8f48-672fc38ea87d']);
    expect(priv.installs).toEqual(['eae9b9ed-7c59-41c5-9dc4-173b84a3860d', 'inst-0001']);
    expect(priv.words).toEqual(['Playback is super slow on this lower end phone. Just tried to play audio now.']);
    expect(keysIn(description)).toEqual(['feedback:a316558c-474c-46f1-8f48-672fc38ea87d', 'audio:playFail']);
    // An ops line's own words are the dashboard's, not what a person sent: an answer that names the same build is kept (LAN-312, 2026-11-22).
    const line = factsOf(kind('ops:worker-build-failed:langquest-next', { server: { line: { level: 'problem', title: 'A Workers Build failed', part: 'cloudflare', text: 'The latest Workers Build of langquest-next failed (commit 602041db), so main is not deployed there.' } } }));
    const both = privateOf(`${description}\n\n${line}`);
    expect(both.words).toEqual(priv.words);
    expect(leaks('The latest Workers Build of langquest-next failed because its build token is no longer valid.', privateOf(line))).toBe(false);
    expect(quotedBySomeone('**The ops dashboard shows: x** · Fix soon\n\n> the dashboard\'s words\n\n**Sent from help mode** on Nov 3\n\n> a person\'s words\n>\n> more')).toEqual(["a person's words", 'more']);
    expect(quotedBySomeone('**The ops dashboard shows: x**\n\n> line one\n>\n> line two')).toEqual([]);

    expect(leaks('+ // Seen on eae9b9ed-7c59-41c5-9dc4-173b84a3860d', priv)).toBe(true);
    expect(leaks('const report = "a316558c-474c-46f1-8f48-672fC38EA87D";', priv)).toBe(true);
    expect(leaks("it('plays when playback is super slow on this lower end phone', ...)", priv)).toBe(true);
    expect(leaks("it('starts playing before the whole file is read')", priv)).toBe(false);
    expect(leaks('Playback on slow phones starts at once.', priv)).toBe(false);
    // A change in Linear with the person's words or an id in its title or comment is dropped; the rest stay.
    expect(linearKept([
      { status: 'Canceled' },
      { comment: 'Seen on eae9b9ed-7c59-41c5-9dc4-173b84a3860d.' },
      { title: 'Playback is super slow on this lower end phone' },
      { title: 'Slow playback on older phones', comment: 'Playback on slow phones starts at once.' }
    ], priv)).toEqual([{ status: 'Canceled' }, { title: 'Slow playback on older phones', comment: 'Playback on slow phones starts at once.' }]);
  });
});

describe('a pull request of the team that did not get into main', () => {
  it('goes back to the fix team by its issue id only, at most 2 a run', () => {
    expect(repairsOf('["LAN-1","LAN-2","LAN-3"]')).toEqual(['LAN-1', 'LAN-2']);
    expect(repairsOf('["LAN-1","LAN-1","x; rm -rf /",7]')).toEqual(['LAN-1']);
    for (const odd of ['', '{', 'null', '{"a":1}', undefined]) expect(repairsOf(odd), String(odd)).toEqual([]);
  });

  it('comes with its pull request, why, and the failed jobs, cut to size; none for another issue', () => {
    const raw = { issue: 'LAN-5', pr: 612, why: 'Its checks failed (gate: failure).', failures: [{ job: 'unit', steps: ['Test'], log: 'x'.repeat(20_000) }, 'odd'] };
    const got = repairOf(raw, 'LAN-5')!;
    expect(got.pr).toBe(612);
    expect(got.failures).toHaveLength(1);
    expect(got.failures[0]!.log.length).toBeLessThanOrEqual(12_000);
    expect(repairOf(raw, 'LAN-6')).toBeNull();
    expect(repairOf({ ...raw, pr: '612' }, 'LAN-5')).toBeNull();
  });
});

describe('Claude changes an issue from an admin\'s instruction (docs/decisions/2026-11-24-a-message-to-claude-starts-its-run-at-once.md)', () => {
  it('keeps only the kinds of change it may make, never a deploy\'s status, at most five', () => {
    expect(linearChanges([{ status: 'Canceled' }, { priority: 2 }, { title: 'Sync stops a@b.org' }, { comment: 'Closed: a new organization works.' }, { duplicateOf: 'LAN-12' }])).toEqual([
      { status: 'Canceled' }, { priority: 2 }, { title: 'Sync stops [address]' }, { comment: 'Closed: a new organization works.' }, { duplicateOf: 'LAN-12' }
    ]);
    expect(linearChanges([{ status: 'Deploying' }, { status: 'outage' }, { priority: 7 }, { duplicateOf: 'XYZ-1' }, { delete: true }, 'x', { status: ' ' }])).toEqual([]);
    expect(linearChanges(Array(9).fill({ priority: 1 }))).toHaveLength(5);
    expect(linearChanges(undefined)).toEqual([]);
    expect(checkFix({ noFix: 'x', linear: [{ status: 'Done' }] }).linear).toEqual([{ status: 'Done' }]);
  });

  it('makes each change on this issue, says what Linear did first, and says what it refused', async () => {
    const issue = { id: 'uuid-1', identifier: 'LAN-256' };
    const done: string[] = [];
    const api = {
      setState: async (id: string, name: string) => { done.push(`${id} status ${name}`); },
      update: async (id: string, input: object) => { done.push(`${id} ${JSON.stringify(input)}`); },
      comment: async (id: string, body: string) => { done.push(`${id} comment ${body}`); },
      duplicate: async () => { throw new Error('Linear: no issue LAN-12'); }
    };
    const answer = await linearAsked(api, issue, [{ status: 'Canceled' }, { priority: 4 }, { comment: 'Why.' }, { duplicateOf: 'LAN-12' }], 'The user can make a new organization.');
    expect(answer).toBe('I set LAN-256 to Canceled. I set the priority of LAN-256 to Low. I added a comment to LAN-256. I could not mark LAN-256 a duplicate of LAN-12. Do it yourself on the Issues page of the ops dashboard.\n\nThe user can make a new organization.');
    expect(done).toEqual(['uuid-1 status Canceled', 'uuid-1 {"priority":4}', 'uuid-1 comment Why.']);
    expect(await linearAsked(api, issue, [], 'Only words.')).toBe('Only words.');
  });

  it('says the status Linear set, and drops what the answer says it did in Linear (LAN-327)', async () => {
    const issue = { id: 'uuid-1', identifier: 'LAN-327' };
    const live = { setState: async () => 'Live', update: async () => {}, comment: async () => {}, duplicate: async () => {} };
    const words = 'I closed the issue as Done in Linear, and I changed no code.\n\nThe draft fix stays open. A developer can merge it.';
    expect(await linearAsked(live, issue, [{ status: 'Done' }], words)).toBe('I set LAN-327 to Live.\n\nThe draft fix stays open. A developer can merge it.');
    const refused = { ...live, setState: async () => { throw new Error('Linear: no status named Done in LAN'); } };
    expect(await linearAsked(refused, issue, [{ status: 'Done' }], words))
      .toBe('I could not set LAN-327 to Done. Do it yourself on the Issues page of the ops dashboard.\n\nThe draft fix stays open. A developer can merge it.');
    expect(withoutLinearClaims('The errors stopped. I set it to Canceled in Linear. Linear has the logs.')).toBe('The errors stopped. Linear has the logs.');
    // Without the word Linear too: the issues live on the dashboard now.
    expect(withoutLinearClaims('The errors stopped. I set LAN-256 to Canceled. I closed the issue. I changed the issue\'s priority to High. I added a test.'))
      .toBe('The errors stopped. I added a test.');
  });

  it('finds the team\'s status for a word it has no status of: Done is Live, Won\'t fix is Canceled, never Outage', () => {
    const states = [{ id: 'o', name: 'Outage', type: 'canceled', position: 0 }, { id: 'c', name: 'Canceled', type: 'canceled', position: 5 },
      { id: 'l', name: 'Live', type: 'completed', position: 4 }, { id: 't', name: 'Todo', type: 'unstarted', position: 1 }, { id: 'd', name: 'Deploying', type: 'started', position: 2 }];
    expect(statusFor(states, 'Done')?.name).toBe('Live');
    expect(statusFor(states, 'closed')?.name).toBe('Live');
    expect(statusFor(states, "Won't fix")?.name).toBe('Canceled');
    expect(statusFor(states, 'canceled')?.name).toBe('Canceled');
    expect(statusFor(states, 'todo')?.name).toBe('Todo');
    expect(statusFor(states, 'Shipped')).toBeNull();
  });
});

// 2026-12-04: the LAN-220 fix's last commit was built on the main its job checked out, older than the main a person had
// merged into its branch, and its merge took PR 923 out of main. A fix's commit holds the change on main as it is now.
describe('a new commit on a fix\'s branch', () => {
  const sh = (cwd: string) => (args: string[], input?: string) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], { cwd, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] });
  const world = () => {
    const root = mkdtempSync(join(tmpdir(), 'fix-branch-'));
    const origin = join(root, 'origin.git'), person = join(root, 'person'), job = join(root, 'job');
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
    execFileSync('git', ['clone', '-q', origin, person], { stdio: 'pipe' });
    writeFileSync(join(person, 'a.txt'), 'one\ntwo\n');
    sh(person)(['add', '.']); sh(person)(['commit', '-q', '-m', 'main 1']); sh(person)(['push', '-q', 'origin', 'HEAD:main']);
    // The job checks out main, then main moves on: another pull request merges.
    execFileSync('git', ['clone', '-q', origin, job], { stdio: 'pipe' });
    writeFileSync(join(person, 'b.txt'), 'pull request 923\n');
    sh(person)(['add', '.']); sh(person)(['commit', '-q', '-m', 'main 2']); sh(person)(['push', '-q', 'origin', 'HEAD:main']);
    return { root, person, job };
  };

  it('holds main as it is now and the change, with main as it is now for a parent', () => {
    const { root, person, job } = world();
    writeFileSync(join(job, 'c.txt'), 'the fix\n');
    sh(job)(['add', '.']);
    const now = onMainNow(sh(job));
    expect(now.main).toBe(sh(person)(['rev-parse', 'HEAD']).trim());
    expect(sh(job)(['ls-tree', '--name-only', now.tree]).trim().split('\n').sort()).toEqual(['a.txt', 'b.txt', 'c.txt']);
    rmSync(root, { recursive: true, force: true });
  });

  it('pushes nothing when the change does not merge with main as it is now', () => {
    const { root, person, job } = world();
    writeFileSync(join(person, 'a.txt'), 'one\nTWO on main\n');
    sh(person)(['commit', '-qam', 'main 3']); sh(person)(['push', '-q', 'origin', 'HEAD:main']);
    writeFileSync(join(job, 'a.txt'), 'one\nTWO in the fix\n');
    sh(job)(['add', '.']);
    expect(() => onMainNow(sh(job))).toThrow(/does not merge with main as it is now/);
    rmSync(root, { recursive: true, force: true });
  });

  // 2026-12-15: a new fix's branch on the job's hour-old main "changed" the workflow files main had changed since,
  // and GitHub refused the workflow's push. A new fix's commit has main as it is now for its only parent.
  it('puts a new fix on main as it is now, so its branch changes only what the fix changes', () => {
    const { root, person, job } = world();
    writeFileSync(join(job, 'c.txt'), 'the fix\n');
    sh(job)(['add', '.']);
    const commit = newFixCommit('The fix', sh(job));
    const main = sh(person)(['rev-parse', 'HEAD']).trim();
    expect(sh(job)(['rev-list', '--parents', '-n', '1', commit]).trim().split(' ').slice(1)).toEqual([main]);
    expect(sh(job)(['diff', '--name-only', main, commit]).trim()).toBe('c.txt');
    expect(sh(job)(['log', '-1', '--format=%s', commit]).trim()).toBe('The fix');
    rmSync(root, { recursive: true, force: true });
  });

  it('puts a new fix on the job\'s checkout when it does not merge with main as it is now', () => {
    const { root, person, job } = world();
    writeFileSync(join(person, 'a.txt'), 'one\nTWO on main\n');
    sh(person)(['commit', '-qam', 'main 3']); sh(person)(['push', '-q', 'origin', 'HEAD:main']);
    const base = sh(job)(['rev-parse', 'HEAD']).trim();
    writeFileSync(join(job, 'a.txt'), 'one\nTWO in the fix\n');
    sh(job)(['add', '.']);
    const commit = newFixCommit('The fix', sh(job));
    expect(sh(job)(['rev-list', '--parents', '-n', '1', commit]).trim().split(' ').slice(1)).toEqual([base]);
    expect(sh(job)(['rev-parse', 'HEAD']).trim()).toBe(commit);
    rmSync(root, { recursive: true, force: true });
  });
});

describe('the logs of the moment', () => {
  const line = { level: 'error', text: 'The v2 import failed for a project', title: 'The v2 import failed', part: 'v2' };

  it('saves the logs of the failures that came back first, then of the kinds Claude looks at now', () => {
    const watch = {
      back: [{ key: 'ops:v2-failed', issue: 'LAN-12', server: { line } }, { key: 'not a key', issue: 'LAN-1', server: null }],
      look: [kind('job:projection:failing', { server: { job: 'projection', streak: 4 } }), kind('error:TypeError@sign in:-'), kind('ops:v2-failed')]
    };
    expect(logsPlan(watch).map((p) => [p.key, p.why, p.issue])).toEqual([
      ['ops:v2-failed', 'back', 'LAN-12'], ['job:projection:failing', 'new', null], ['error:TypeError@sign in:-', 'new', null]
    ]);
    const many = { look: Array.from({ length: 30 }, (_, i) => kind(`error:E${i}@x:-`)) };
    expect(logsPlan(many)).toHaveLength(LOGS_KINDS);
    expect(logsPlan({})).toEqual([]);
  });

  it('saves a line handed again after its issue closed as a failure that came back, so the fix team takes it first once it is open again', () => {
    const closed = { verdict: 'fixed', issue: 'LAN-312', issueUrl: 'https://linear.app/x/issue/LAN-312', closedAt: '2026-11-24T03:10:53Z', state: 'Live', fixedBy: null, fixedAt: '2026-11-24T03:10:53Z', people: 0, lookedAt: '2026-11-20T00:12:57Z' };
    const watch = { look: [kind('ops:worker-build-failed:langquest-next', { before: closed }), kind('ops:v2-failed', { before: { ...closed, closedAt: null, verdict: 'noise', issue: null } })] };
    expect(logsPlan(watch).map((p) => [p.key, p.why, p.issue])).toEqual([['ops:worker-build-failed:langquest-next', 'back', 'LAN-312'], ['ops:v2-failed', 'new', null]]);
  });

  it('reads a failed Workers Build\'s own log, where the reason is, and only for that line', async () => {
    const header = 'worker\tcreated\toutcome\tbranch\tcommit\tbuild\tcommit message';
    const asked: Record<string, unknown>[] = [];
    const ask = async (read: Record<string, unknown>) => {
      asked.push(read);
      const lines = read.source === 'worker-builds'
        ? [header, 'langquest-next\t2026-11-26T15:47:51Z\tfail\tmain\tade2f0dff870\te34e1f8b-8411-4771-93e5-5d54876b8be3\tMerge pull request #716', 'langquest-next\t2026-11-25T23:18:07Z\tsuccess\tmain\t84fa151b1ca5\t6b644589-937c-46dc-a4de-fd66078ff2ca\tMerge pull request #723']
        : ['Build failed: Your build is configured with a build token that belongs to a user who has left your organization.'];
      return { source: String(read.source), ask: String(read.source), note: null, lines };
    };
    const got = await buildReads('ops:worker-build-failed:langquest-next', ask);
    expect(asked).toEqual([{ source: 'worker-builds', worker: 'langquest-next', limit: 5 }, { source: 'worker-build-log', build: 'e34e1f8b-8411-4771-93e5-5d54876b8be3' }]);
    expect(got[1]!.lines[0]).toContain('build token that belongs to a user who has left');
    // The newest build passed (the line is about to go): the list only.
    asked.length = 0;
    const passed = async (read: Record<string, unknown>) => { asked.push(read); return { source: 'worker-builds', ask: '', note: null, lines: [header, 'langquest-next\tx\tsuccess\tmain\tc\t6b644589-937c-46dc-a4de-fd66078ff2ca\tm'] }; };
    expect(await buildReads('ops:worker-build-failed:langquest-next', passed)).toHaveLength(1);
    expect(await buildReads('ops:v2-failed', ask)).toEqual([]);
    expect(await buildReads('ops:worker-build-failed:bad name!', ask)).toEqual([]);
  });

  it('searches a day of the Worker logs for a job\'s name or a route, and nothing else', () => {
    expect(logsSearchOf('job:projection:failing')).toBe('projection');
    expect(logsSearchOf('worker:blobs:5xx')).toBe('blobs');
    expect(logsSearchOf('ops:v2-failed')).toBeNull();
    expect(logsSearchOf('error:TypeError@sign in:-')).toBeNull();
  });

  it('takes personal data out of each line, and keeps ids and codes', () => {
    expect(maskLine('a@b.org 10.1.2.3 2001:db8:0:0:1:0:0:1 +44 20 7946 0958 Bearer abc eyJh.eyJi.sig')).toBe('[email] [ip] [ip] [number] Bearer [hidden] [jwt]');
    // Wider than the log gate's: an address with a letter outside ASCII before the @ goes too.
    expect(maskLine('from josé@exämple.org now')).toBe('from [email] now');
    expect(maskLine('E-7K2Q01 0d000000-0000-4000-8000-000000000001')).toBe('E-7K2Q01 0d000000-0000-4000-8000-000000000001');
  });

  it('says why a read has no lines, and never fails the run for it', () => {
    expect(savedRead({ source: 'worker-logs', level: 'error' }, { ok: false, status: 503, body: { error: 'The admin Worker has no key' } }))
      .toEqual({ source: 'worker-logs', ask: 'worker-logs level=error', note: 'No lines: The admin Worker has no key', lines: [] });
    expect(savedRead({ source: 'supabase-logs', query: 'postgres-errors' }, { ok: true, status: 200, body: { lines: ['x a@b.org'], truncated: true, note: 'The last 120 minutes.' } }))
      .toEqual({ source: 'supabase-logs', ask: 'supabase-logs query=postgres-errors', note: 'The last 120 minutes. the newest only', lines: ['x [email]'] });
  });

  it('keeps the error text the watch saw (a job\'s run, an ops line\'s words) with the shared reads', () => {
    const shared = [{ source: 'worker-logs', ask: 'worker-logs', note: null, lines: ['a'] }];
    const got = kindLogs({ key: 'ops:v2-failed', why: 'back', server: { line } }, shared, null);
    expect(got.logs[0]!.source).toBe('watch');
    expect(got.logs[0]!.lines.join('\n')).toContain('The v2 import failed for a project');
    expect(got.logs.slice(1)).toEqual(shared);
  });

  it('reads the moment once, a day for each job, hands the Worker the logs in parts, and points Claude to them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'logs-'));
    try {
      const asked: Record<string, unknown>[] = [];
      const sent: { key: string }[][] = [];
      const watch = {
        asOf: '2026-11-25T17:00:00Z',
        back: [{ key: 'ops:v2-failed', issue: 'LAN-12', server: { line } }],
        look: [kind('job:projection:failing', { server: { job: 'projection' } }), ...Array.from({ length: 9 }, (_, i) => kind(`error:E${i}@x:-`))]
      };
      const got = await saveLogs(dir, watch, {
        gate: async (_url: string, read: Record<string, unknown>) => { asked.push(read); return { ok: true, status: 200, body: { lines: [`${read.source} line`] } }; },
        send: async (logs: { key: string }[]) => { sent.push(logs); return { saved: logs.length }; },
        now: () => new Date('2026-11-25T17:00:00Z')
      });
      expect(asked.slice(0, MOMENT_READS.length)).toEqual(MOMENT_READS);
      expect(asked.slice(MOMENT_READS.length)).toEqual([{ source: 'worker-logs', search: 'projection', minutes: 1440, limit: 100 }]);
      expect(sent.map((b) => b.length)).toEqual([8, 3]);
      expect(sent[0]![0]).not.toHaveProperty('path');
      expect(got.saved).toBe(11);
      expect(got.back).toBe(1);
      expect(got.watch.logsBack).toBe(1);
      const job = got.watch.look[0] as { evidence: { logs: string } };
      const file = JSON.parse(readFileSync(job.evidence.logs, 'utf8'));
      expect(file.key).toBe('job:projection:failing');
      expect(file.logs.map((r: { source: string }) => r.source)).toEqual(['watch', 'worker-logs', 'worker-logs', 'supabase-logs', 'supabase-logs', 'worker-logs']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('goes on when the Worker cannot keep them, and says nothing came back then', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'logs-'));
    try {
      const got = await saveLogs(dir, { look: [], back: [{ key: 'ops:v2-failed', issue: 'LAN-12', server: null }] }, {
        gate: async () => { throw new Error('offline'); },
        send: async () => { throw new Error('HTTP 500'); }
      });
      expect(got.saved).toBe(0);
      expect(got.watch.logsBack).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('tells the issue the failure came back, with no log line in it', () => {
    const c = backComment(['ops:v2-failed'], '2026-11-22T10:00:00Z', RUN);
    expect(c).toContain('The failure came back');
    expect(c).toContain('`ops:v2-failed`');
    expect(c).toContain(RUN);
  });

  it('opens a closed issue again when an admin\'s instruction waits on it, once, and says so in Linear without the words', () => {
    const watch = { issues: [{ issue: 'LAN-312', state: 'Live', closed: true }, { issue: 'LAN-12', state: 'Todo', closed: false }],
      notes: [{ issue: 'LAN-312', ids: ['a'] }, { issue: 'LAN-12', ids: ['b'] }, { issue: 'LAN-312', ids: ['c'] }, { issue: 'bad', ids: [] }] };
    expect(closedWithNotes(watch)).toEqual(['LAN-312']);
    expect(closedWithNotes(watch, [openState('LAN-312', 'Todo')])).toEqual([]);
    expect(closedWithNotes({})).toEqual([]);
    expect(openState('LAN-312', 'Todo')).toEqual({ issue: 'LAN-312', state: 'Todo', closed: false, closedAt: null, fixedBy: null, fixedAt: null, title: null });
    expect(openState('LAN-312', '<b>')).toMatchObject({ state: 'Todo' });
    // The Worker takes it as it takes a state the watch read in Linear.
    expect(model.parseLooked({ sha: 'a'.repeat(40), runUrl: RUN, looked: [], grew: [], states: [openState('LAN-312', 'Todo')] }).states[0]).toMatchObject({ issue: 'LAN-312', closed: false });
    const c = noteReopenComment(RUN);
    expect(c).toContain('Open again');
    expect(c).toContain(RUN);
  });

  it('says a failure that came back is why an issue goes first', () => {
    expect(whyInOrder({ back: true, priority: 4 })).toBe('The failure came back · Low');
  });
});

describe('the team learns from the admins\' answers', () => {
  it('keeps one line of the rule, addresses out, cut to its limit', () => {
    expect(lessonOf('  A Bible list shows every\n language of the team. ')).toBe('A Bible list shows every language of the team.');
    expect(lessonOf('Ask someone@example.org first.')).not.toContain('@example.org');
    expect(lessonOf('x'.repeat(400))!.length).toBeLessThanOrEqual(LESSON_MAX);
    expect(lessonOf('')).toBeNull();
    expect(checkFix({ summary: 'A change.', lesson: 'Show the screen before and after.' }).lesson).toBe('Show the screen before and after.');
    expect(checkFix({ summary: 'A change.' }).lesson).toBeNull();
  });

  it('hands the manager the rules, the answers and the issues the admins closed', () => {
    const c = choicesOf({
      lessons: [{ text: 'Keep the 11-19 rule: a screen change waits for a developer.', issue: 'LAN-381' }, { text: '' }, 'no'],
      answers: [{ issue: 'LAN-381', at: '2026-12-04T16:48:00Z', text: 'Keep the 11-19 rule. Mail me at a@b.org', answer: 'I kept it.' }],
      handled: [{ issue: 'LAN-12', at: '2026-12-03T10:00:00Z', closed: 'state:Canceled', decision: 'waits', reason: 'unconfirmed', verdict: 'unconfirmed' }, { issue: 'nope' }]
    });
    expect(c!.lessons).toEqual([{ rule: 'Keep the 11-19 rule: a screen change waits for a developer.', issue: 'LAN-381' }]);
    expect(c!.answers[0]).toMatchObject({ issue: 'LAN-381', claude: 'I kept it.' });
    expect(c!.answers[0]!.admin).not.toContain('a@b.org');
    expect(c!.handled).toEqual([{ issue: 'LAN-12', at: '2026-12-03T10:00:00Z', closedAs: 'Canceled', teamSaid: 'unconfirmed, unconfirmed' }]);
    expect(choicesOf({ lessons: Array.from({ length: 60 }, (_, i) => ({ text: `Rule ${i}.` })) })!.lessons).toHaveLength(CHOICES.lessons);
    expect(choicesOf(null)).toBeNull();
    expect(choicesOf({ lessons: [], answers: [], handled: [] })).toBeNull();
  });
});

describe('"merge it" on a fix that does not merge (LAN-220)', () => {
  it('says why on the card, and drops Claude\'s words that say it merges', () => {
    expect(notMerging({ saysMerge: true, approved: false, claimed: true })).toMatch(/claimed this issue.*Merge it on GitHub/);
    expect(notMerging({ saysMerge: true, approved: false })).toMatch(/did not merge/);
    expect(notMerging({ saysMerge: true, approved: true })).toBe('');
    expect(notMerging({ saysMerge: false, claimed: true })).toBe('');
    const answer = 'I merge the draft fix as it is on its branch.\n\nI changed nothing. The checkout matches the branch.\n\nThe draft fix merges when its checks pass.';
    expect(dropMergeClaims(answer)).toBe('I changed nothing. The checkout matches the branch.');
    expect(dropMergeClaims('It does not merge by itself. I changed nothing.')).toBe('It does not merge by itself. I changed nothing.');
  });
});

describe('issues other agents found (docs/agent-team.md "Issues other agents found")', () => {
  const issue = (identifier, title, extra = {}) => ({ identifier, title, url: `https://linear.app/x/issue/${identifier}`, createdAt: '2026-12-10T00:00:00Z', state: 'Backlog', stateType: 'backlog', ...extra });
  const flow = issue('LAN-434', 'Nightly: SETUP-075 A ready language\'s Review flow: its checks, the others, and the organization\'s [phone]');

  it('takes each open failure of one flow that no kind names yet, the oldest first', () => {
    const older = issue('LAN-372', 'Nightly: P0 Sign out with work waiting hands it over [iPhone simulator]', { createdAt: '2026-12-01T00:00:00Z' });
    expect(agentIssuesToAdd([flow, older], []).map((i) => i.identifier)).toEqual(['LAN-372', 'LAN-434']);
    expect(agentIssuesToAdd([flow, older], [{ issue: 'LAN-434', state: 'Backlog', closed: false }]).map((i) => i.identifier)).toEqual(['LAN-372']);
  });

  it('waits for the next night: takes a failure only when it is older than a night and did not pass since', () => {
    const now = Date.parse('2026-12-17T12:00:00Z');
    const fresh = issue('LAN-800', 'Nightly: F-1 a flow [phone]', { createdAt: '2026-12-17T09:00:00Z' });
    const again = issue('LAN-801', 'Nightly: F-2 a flow [phone]', { createdAt: '2026-12-16T09:00:00Z', comments: [] });
    const passed = issue('LAN-802', 'Nightly: F-3 a flow [phone]', { createdAt: '2026-12-16T09:00:00Z', comments: ['Nightly passed · abc1234 · https://github.com/x/actions/runs/1'] });
    const back = issue('LAN-803', 'Nightly: F-4 a flow [phone]', { createdAt: '2026-12-14T09:00:00Z',
      comments: ['Nightly passed · abc1234 · https://github.com/x/actions/runs/1', 'Nightly failed · def5678 · https://github.com/x/actions/runs/2'] });
    expect([fresh, again, passed, back].map((i) => failedTwice(i, now))).toEqual([false, true, false, true]);
    expect(agentIssuesToAdd([fresh, again, passed, back], [], now).map((i) => i.identifier)).toEqual(['LAN-803', 'LAN-801']);
    // An issue Claude found elsewhere does not wait.
    expect(agentIssuesToAdd([issue('LAN-804', 'A bug', { createdAt: '2026-12-17T11:00:00Z', labels: [FOUND_LABEL] })], [], now)).toHaveLength(1);
  });

  it('leaves out a whole run, a tutorial film job, a closed issue and one a developer works on', () => {
    const left = [
      issue('LAN-424', 'Nightly: the iPhone simulator phone tests'),
      issue('LAN-305', 'Nightly: the tutorials-en job'),
      issue('LAN-500', 'Nightly: X-1 a flow [phone]', { state: 'Live', stateType: 'completed' }),
      issue('LAN-501', 'Nightly: X-2 a flow [phone]', { state: 'In Progress', stateType: 'started' }),
      issue('LAN-502', 'Nightly: X-3 a flow [phone]', { state: 'In Review', stateType: 'started' }),
      issue('LAN-503', 'User issue: X-4 [phone]')
    ];
    expect(agentIssuesToAdd(left, [])).toEqual([]);
  });

  it('adds at most AGENT_ISSUES_MAX a run', () => {
    const many = Array.from({ length: AGENT_ISSUES_MAX + 5 }, (_, n) => issue(`LAN-${600 + n}`, `Nightly: F-${n} a flow [phone]`));
    expect(agentIssuesToAdd(many, [])).toHaveLength(AGENT_ISSUES_MAX);
  });

  it('files each as a kind of its own under its issue, which the Worker and the table take', () => {
    const looked = agentIssueLooked(flow);
    expect(looked.key).toBe('nightly:LAN-434');
    expect(KEY.test(looked.key)).toBe(true);
    expect(looked).toMatchObject({ verdict: 'filed', issue: 'LAN-434', issueUrl: flow.url, people: 0, count: 1 });
    expect(looked.title).toMatch(/^The nightly test "SETUP-075 .*" fails on the phone$/);
    expect(() => model.parseLooked({ sha: 'a'.repeat(40), runUrl: 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/1', looked: [looked] })).not.toThrow();
  });

  it('leaves out a flow that has no result because the phone\'s test driver stopped', () => {
    expect(nightlyNoResult('Maestro\'s driver on the phone stopped, so this flow has no result: the failure says nothing about the app.')).toBe(true);
    expect(nightlyNoResult('**What went wrong:** the Review flow shows no checks.')).toBe(false);
  });

  it('takes an issue Claude found elsewhere by its label, as a kind of the family found', () => {
    const found = issue('LAN-700', 'Old recordings play no sound on the web', { labels: [FOUND_LABEL] });
    const other = issue('LAN-701', 'A developer\'s own issue', { labels: ['Bug'] });
    expect(agentFamily(found)).toBe('found');
    expect(agentFamily(flow)).toBe('nightly');
    expect(agentFamily(other)).toBeNull();
    expect(agentIssuesToAdd([found, other], []).map((i) => i.identifier)).toEqual(['LAN-700']);
    const looked = agentIssueLooked(found);
    expect(looked).toMatchObject({ key: 'found:LAN-700', verdict: 'filed', issue: 'LAN-700', title: 'Old recordings play no sound on the web' });
    expect(KEY.test(looked.key)).toBe(true);
    expect(() => model.parseLooked({ sha: 'a'.repeat(40), runUrl: 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/1', looked: [looked] })).not.toThrow();
  });

  it('runs the step that adds them, also when nothing else is new', () => {
    const wf = readFileSync('.github/workflows/user-issues.yml', 'utf8');
    expect(wf).toContain("(steps.watch.outputs.others != '' && steps.watch.outputs.others != '0')");
  });
});

describe('the strategist\'s plan (docs/agent-team.md "The strategist\'s plan")', () => {
  const order = [
    { issue: 'LAN-12', from: 'untried', priority: 2, people: 4, kinds: 2, times: 30, places: 0 },
    { issue: 'LAN-15', from: 'research', priority: 0, people: 0, kinds: 1, times: 0, places: 3 },
    { issue: 'LAN-20', from: 'untried', priority: 0, people: 1, kinds: 1, times: 2, places: 0 }
  ];
  const linear = [
    { identifier: 'LAN-12', title: 'Translators lose recordings after an update', description: 'A translator records offline. Mail a@b.org.\n>>> Agent notes\nsecret' },
    { identifier: 'LAN-15', title: 'The same save path in two screens', description: '' }
  ];
  const H = 3_600_000;

  it('asks for a plan only when issues wait that the plan does not have, at most every 2 hours, or when it is a day old', () => {
    const now = Date.parse('2026-12-16T12:00:00Z');
    expect(plan.needsPlan({ plan: null, order: order.slice(0, 1), now }).yes).toBe(false);
    expect(plan.needsPlan({ plan: null, order, now }).yes).toBe(true);
    const fresh = { at: new Date(now - H).toISOString(), groups: [{ issues: ['LAN-12', 'LAN-15'], lead: 'LAN-12' }] };
    expect(plan.needsPlan({ plan: fresh, order, now })).toEqual({ yes: false, why: '1 issue waits for the next plan' });
    expect(plan.needsPlan({ plan: { ...fresh, at: new Date(now - 3 * H).toISOString() }, order, now }).yes).toBe(true);
    expect(plan.needsPlan({ plan: { ...fresh, groups: [{ issues: ['LAN-12', 'LAN-15', 'LAN-20'], lead: 'LAN-12' }] }, order, now }).yes).toBe(false);
    expect(plan.needsPlan({ plan: { ...fresh, at: new Date(now - 25 * H).toISOString(), groups: [{ issues: ['LAN-12', 'LAN-15', 'LAN-20'], lead: 'LAN-12' }] }, order, now }).yes).toBe(true);
  });

  it('reads titles, the first lines of the cards and the order\'s facts, with no address and no part for agents', () => {
    const input = plan.planInput(order, linear);
    expect(input).toContain('LAN-12 · never tried · high · 4 people · 2 kinds of failure · 30 times');
    expect(input).toContain('title: Translators lose recordings after an update');
    expect(input).not.toContain('a@b.org');
    expect(input).not.toContain('secret');
    expect(plan.planPrompt(input)).toContain(`<issues>\n${input}\n</issues>`);
  });

  it('keeps only issues it read, each in one group, the lead first, and plain lines', () => {
    const answer = 'Here is the plan.\n{"headline": "One sync fix closes two issues.", "groups": [' +
      '{"issues": ["LAN-15", "LAN-12", "LAN-99"], "lead": "LAN-12", "area": "sync", "cause": "Two screens save a recording in two ways.", "why": "Translators lose recordings, and one fix closes 2 issues."},' +
      '{"issues": ["LAN-12"], "lead": "LAN-12", "area": "x", "cause": "The function save_twice() runs twice.", "why": null}]}';
    const got = plan.readPlan(answer, order)!;
    expect(got.groups[0]).toEqual({ issues: ['LAN-12', 'LAN-15'], lead: 'LAN-12', area: 'sync', cause: 'Two screens save a recording in two ways.', why: 'Translators lose recordings, and one fix closes 2 issues.' });
    // LAN-20 was left out: a group of its own at the end. The second group named only an issue of the first.
    expect(got.groups[1]).toEqual({ issues: ['LAN-20'], lead: 'LAN-20', area: null, cause: null, why: null });
    expect(got.groups).toHaveLength(2);
    expect(got.count).toBe(3);
    expect(got.teams).toEqual([]);
    expect(plan.readPlan('no plan', order)).toBeNull();
    const coded = plan.readPlan('{"groups": [{"issues": ["LAN-12"], "lead": "LAN-12", "cause": "The function save_twice() runs twice."}]}', order)!;
    expect(coded.groups[0]!.cause).toBeNull();
  });

  it('raises the priority of what can hurt the teams to High, one time for an issue', async () => {
    const answer = '{"teams": ["LAN-15", "lan-20", "LAN-99", "LAN-12"], "groups": [{"issues": ["LAN-12"], "lead": "LAN-12"}]}';
    expect(plan.planPrompt('x')).toContain('5. Teams.');
    const { teams } = plan.readPlan(answer, order)!;
    expect(teams).toEqual(['LAN-15', 'LAN-20', 'LAN-12']);
    const read = [{ identifier: 'LAN-12', priority: 2 }, { identifier: 'LAN-15', priority: 3 }, { identifier: 'LAN-20', priority: 0 }];
    expect(plan.toRaise(teams, read)).toEqual(['LAN-15', 'LAN-20']);
    expect(plan.toRaise(null, read)).toEqual([]);
    // A person set LAN-20 lower after Claude raised it: the person has the last word.
    const did: string[] = [];
    const api = {
      comments: async (id: string) => (id === 'LAN-20' ? [plan.raisedComment('https://run')] : ['A word.']),
      comment: async (id: string, body: string) => { did.push(`${id} ${body.includes(plan.RAISED_MARK)}`); },
      update: async (id: string, change: object) => { did.push(`${id} ${JSON.stringify(change)}`); }
    };
    expect(await raiseForTeams(api, ['LAN-15', 'LAN-20'], 'https://run')).toEqual(['LAN-15']);
    expect(did).toEqual(['LAN-15 true', 'LAN-15 {"priority":2}']);
  });

  it('hands the manager the open others of its group, with their titles, and nothing when Linear cannot be read', async () => {
    const group = { lead: 'LAN-12', others: ['LAN-15', 'LAN-20', 'not an id'], area: 'uploads', cause: 'The upload stops at 50 MB.', at: '2026-12-16T00:00:00Z' };
    const read = async (ids: string[]) => {
      expect(ids).toEqual(['LAN-15', 'LAN-20']);
      return [{ identifier: 'LAN-15', title: 'Upload stops for a@b.org', state: { name: 'Todo', type: 'unstarted' } }, { identifier: 'LAN-20', title: 'Done one', state: { name: 'Done', type: 'completed' } }];
    };
    expect(await groupFor(group, read)).toEqual({ lead: 'LAN-12', area: 'uploads', guess: 'The upload stops at 50 MB.', others: [{ identifier: 'LAN-15', title: 'Upload stops for [address]' }] });
    expect(await groupFor(group, async () => { throw new Error('down'); })).toBeNull();
    expect(await groupFor(null, read)).toBeNull();
    expect(await groupFor({ ...group, others: ['LAN-20'] }, async () => [{ identifier: 'LAN-20', title: 'x', state: { type: 'completed' } }])).toBeNull();
  });

  it('calls Claude with no tools, no settings and no MCP servers', () => {
    const args = plan.planArgs();
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args).toContain('--strict-mcp-config');
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('');
    expect(plan.planSummary(null)).toBe('No plan: the order of before.');
  });

  it('runs once the order is read, after the fix jobs are named, with the team\'s token', () => {
    const wf = readFileSync('.github/workflows/user-issues.yml', 'utf8');
    const step = wf.split('\n      - ').find((s) => s.startsWith('name: The strategist plans the issues that wait'))!;
    expect(step).toContain('user-issues.mjs" strategy .user-issues');
    expect(step).toContain('CLAUDE_CODE_OAUTH_TOKEN: ${{ secrets.AGENT_TEAM_CLAUDE_TOKEN }}');
    expect(step).toContain('continue-on-error: true');
    expect(step).not.toContain('LINEAR_API_KEY');
  });
});

describe('the watch uses only names it imports', () => {
  /**
   * `export { name } from './part.mjs'` passes a name on but does not bring it into the file. On 2026-12-21 the watch
   * used FIX_PULLS_MAX, fixPullsWaiting and orderWhilePullsWait that way: every run that took an admin's message
   * failed at "FIX_PULLS_MAX is not defined", and the message ("merge it") waited with no answer. TypeScript reads
   * each script of the folder and names every name it cannot find.
   */
  it('finds every name that each script in scripts/ uses', () => {
    const dir = new URL('./', import.meta.url).pathname;
    const files = readdirSync(dir).filter((f) => f.endsWith('.mjs')).map((f) => join(dir, f));
    const program = ts.createProgram(files, {
      allowJs: true, checkJs: true, noEmit: true, noResolve: true, skipLibCheck: true, types: ['node'],
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler
    });
    const missing = files.flatMap((f) => program.getSemanticDiagnostics(program.getSourceFile(f)).filter((d) => d.code === 2304)
      .map((d) => `${f.slice(dir.length)}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`));
    expect(missing).toEqual([]);
  }, 60_000);
});
