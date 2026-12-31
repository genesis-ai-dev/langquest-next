// One card, one problem (docs/decisions/2026-12-31-one-card-one-problem-repaired-everywhere.md): what the issue
// manager found beside its own problem and did not repair goes to an issue of its own (`others` in fix.json), so the
// card in hand asks one question about one thing. The watch gives such an issue to the fix team, as it does the
// problems that Ask Claude finds (scripts/card-questions.mjs). Plain Node with no packages, as every file the watch
// copies before Claude runs.
import { foundFixProblems } from './card-words.mjs';
import { EMAIL, FOUND_LABEL } from './watch-model.mjs';

/** The lengths of a problem that Claude files, and how many one try files at most. */
export const OTHERS = { title: 120, problem: 2000, seen: 2000, max: 2 };

const said = (v, max) => { const t = String(v ?? '').replace(/\r\n?/g, '\n').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

/**
 * The other problems of a fix.json: each with a title and a problem in card words that start from the people
 * (foundFixProblems), and `seen`, what Claude read or ran that shows it. One that holds an address or breaks the words
 * is left out, so nothing half-said reaches the fix team; scripts/card-words.mjs told the manager why while it worked.
 */
export function othersOf(raw) {
  return (Array.isArray(raw) ? raw : []).filter((o) => o && typeof o === 'object' && !Array.isArray(o))
    .map((o) => ({ title: said(o.title, OTHERS.title).replace(/\s+/g, ' '), problem: said(o.problem, OTHERS.problem), seen: said(o.seen, OTHERS.seen) }))
    .filter((o) => o.seen && ![o.title, o.problem, o.seen].some((t) => EMAIL.test(t)) && !foundFixProblems(o).length)
    .slice(0, OTHERS.max);
}

/** The words of the new issue: what it is, what shows it, and beside which issue Claude found it. */
export const otherDescription = (other, beside, run = '') => [
  other.problem,
  `**What shows it:** ${other.seen}`,
  `Claude found this while it worked on ${beside}. It is a different problem, so it has a card of its own. The fix team takes it as an issue Claude never tried.${run ? `\n\n${run}` : ''}`
].join('\n\n');

/**
 * Files each other problem as an issue with the label FOUND_LABEL, tied to the one in hand. An open issue with the same
 * title is named instead of a second one, as when a later try names the problem again. Returns the issues' names. Never
 * throws: a refusal never loses the fix.
 */
export async function fileOthers(api, issue, others, run = '') {
  const names = [];
  for (const other of others ?? []) {
    try {
      const open = await api.openByTitle(other.title);
      const name = open?.identifier
        ?? (await api.create({ teamId: 'LAN', labelIds: [FOUND_LABEL], title: other.title, description: otherDescription(other, issue.identifier, run) })).identifier;
      if (name === issue.identifier || names.includes(name)) continue;
      names.push(name);
      if (!open) await api.relate(issue.identifier, name).catch(() => {});
      console.log(`${issue.identifier}: another problem ${open ? 'has' : 'got'} the issue ${name}`);
    } catch (e) {
      console.log(`::warning::the issues door refused another problem found beside ${issue.identifier} (${String(e instanceof Error ? e.message : e).slice(0, 160)})`);
    }
  }
  return names;
}

/** The card's line about them, for "Also found", or null when there are none. */
export const othersSaid = (names) => (!names.length ? null
  : names.length === 1 ? `Claude also found a different problem. It has its own card: ${names[0]}.`
    : `Claude also found ${names.length} different problems. Each has its own card: ${names.join(' and ')}.`);
