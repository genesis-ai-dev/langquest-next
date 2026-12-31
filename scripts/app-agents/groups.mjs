// The four groups of agents that look for problems before a person meets them (docs/app-agents.md). Each group
// writes one findings.json; scripts/app-agents/findings.mjs checks it and files at most MAX_FINDINGS of each group a
// week, with their pictures, for the fix team.
export const GROUPS = {
  'new-people': { name: 'New people', does: 'People who do not know the app get only a goal, and try to reach it.' },
  'full-team': { name: 'A full team', does: 'An admin, translators and reviewers do the work of weeks together.' },
  'team-followers': { name: 'Team followers', does: 'One agent for each real team reads what the team did, as counts, and says why it stopped.' },
  'problem-makers': { name: 'Problem makers', does: 'Agents invent hard situations, such as a full phone, and look for lost work.' }
};
/** A group files at most this many findings in one week (Caleb, 2026-12-30: only the most important ones). */
export const MAX_FINDINGS = 3;
/** How bad a finding is, as an issue's priority: 1 Urgent, 2 High, 3 Medium, 4 Low. */
export const PRIORITIES = [1, 2, 3, 4];
