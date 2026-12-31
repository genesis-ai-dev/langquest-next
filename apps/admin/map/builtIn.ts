/**
 * Suggestions that come from the numbers alone, without Claude (docs/stage-map.md): each has a condition on what the
 * stages have now, and disappears when the condition is no longer true or the map already has the change.
 */
import { issueCount, type Live } from './checks';
import { likeOf, numberIn, type StageMap } from './model';
import { applySteps, difference, type Step } from './steps';

export interface Idea { title: string; why: string; effect: string; steps: Step[] }

/** Claude's share of all tokens at one stage, from which a look by code first is worth it. */
const DEAR = 0.15;
const MANY_WAIT = 10;

export function builtInIdeas(map: StageMap, live: Live): Idea[] {
  const all = [closeFixes(live), remind(map, live), canClaudeDoIt(live), codeFirst(live)].filter((i): i is Idea => !!i);
  // One that the map cannot take, or already has, is not a suggestion.
  return all.filter((idea) => {
    const applied = applySteps(map, idea.steps);
    return applied.refused === undefined && difference(map, applied.map).text.length > 0;
  });
}

function closeFixes(live: Live): Idea | null {
  const n = live.doneFixes?.length ?? 0;
  if (!n) return null;
  const waits = issueCount(live, 'yes');
  return {
    title: 'Close the fixes that nobody needs',
    why: `${waits} issues have a fix that waits for a yes. ${n} more ${n === 1 ? 'fix is' : 'fixes are'} open for issues that are already Live, and Claude starts almost no new fix while more than 10 wait.`,
    effect: 'The line gets shorter with no work for a person, so Claude can start new fixes sooner.',
    steps: [
      {
        op: 'add_stage', id: 'still', kind: 'check', name: 'Is the issue still open?', line: 'code looks every hour', before: 'yes',
        settings: { question: 'Does the team still need this fix?', by: 'Code' },
        exits: [{ id: 'open', label: 'yes', to: 'yes' }, { id: 'shut', label: 'no: close the fix', to: 'closed' }],
        rules: [{ to: 'shut', any: ['The issue is already Live', 'The issue is Canceled'] }], otherwise: 'open'
      },
      { op: 'connect', stage: 'may', exit: 'person', to: 'still' },
      { op: 'connect', stage: 'tests', exit: 'stop', to: 'still' }
    ]
  };
}

function remind(map: StageMap, live: Live): Idea | null {
  const waits = (id: string) => Math.max(issueCount(live, id), live.videos[id] ?? 0);
  const people = map.stages.filter((s) => likeOf(map, s) === 'person' && !s.settings.remind && waits(s.id) > 0);
  const n = people.reduce((sum, s) => sum + waits(s.id), 0);
  if (n < MANY_WAIT) return null;
  return {
    title: 'Remind a person',
    why: `${n} items wait for a person at ${people.length} ${people.length === 1 ? 'stage' : 'stages'}: ${people.map((s) => `"${s.name}" (${waits(s.id)})`).join(', ')}. ${people.length === 1 ? 'It has' : 'They have'} no reminder.`,
    effect: 'Old work comes back to the top. It uses no tokens.',
    steps: people.map((s) => ({ op: 'edit_stage', id: s.id, settings: { remind: s.id === 'start' ? '3 days' : s.area === 'videos' ? '2 days' : '1 day' } }))
  };
}

function canClaudeDoIt(live: Live): Idea | null {
  const written = live.issues.start?.person?.length ?? 0;
  if (written < MANY_WAIT) return null;
  return {
    title: 'Let Claude read the issues that people write',
    why: `${issueCount(live, 'start')} issues wait for a person to start them. People wrote ${written} of them, and no check has read them.`,
    effect: 'Claude takes the clear faults, and a person still says yes to each fix. More issues then wait before Claude.',
    steps: [
      {
        op: 'add_stage', id: 'cando', kind: 'check', name: 'Can Claude do it?', line: 'Claude reads each issue one time', before: 'start',
        settings: { question: 'Is this clear enough, and small enough, for Claude?', by: 'Claude', max: 'Each issue one time' },
        exits: [{ id: 'yes', label: 'yes', to: 'fix' }, { id: 'no', label: 'no: a person starts', to: 'start' }],
        rules: [
          { to: 'no', any: ['A developer already works on it', 'It asks for a new feature', 'It needs a product choice'] },
          { to: 'yes', any: ['It is a fault, and it says where the fault is', 'It asks for other words, or for one small part'] }
        ], otherwise: 'no'
      },
      { op: 'connect', stage: 'who', exit: 'person', to: 'cando' }
    ]
  };
}

function codeFirst(live: Live): Idea | null {
  const cost = numberIn(String(live.cost.gone ?? 0));
  if (!live.used || cost / live.used < DEAR) return null;
  return {
    title: 'Look with code before Claude looks',
    why: `After merges, Claude reads each change to see what it fixed. That used $${Math.round(cost)} in ${live.days} days, ${Math.round((100 * cost) / live.used)}% of all of Claude's work.`,
    effect: 'Claude reads fewer merges. These numbers do not show how many fewer, so measure it for one week.',
    steps: [
      {
        op: 'add_stage', id: 'names', kind: 'check', name: 'Can this merge fix an open issue?', line: 'code looks after each merge', before: 'gone',
        settings: { question: 'Is there an open issue that this merge can fix?', by: 'Code' },
        exits: [{ id: 'yes', label: 'yes', to: 'gone' }, { id: 'no', label: 'no', to: 'closed' }],
        rules: [{ to: 'yes', any: ['The change names an issue', 'The change touches a file that an open issue names'] }], otherwise: 'no'
      },
      { op: 'connect', stage: 'live', exit: 'ok', to: 'names' }
    ]
  };
}
