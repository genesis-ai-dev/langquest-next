import type { SupabaseClient } from '@supabase/supabase-js';
import { UI_LANGUAGES } from '@langquest-next/core';
import { dbIssues, issueRpc } from '../../../server/issues';
import { issueOf, type Suggestion } from '../../../server/tutorialFeedback';
import { KEPT } from '../../../server/tutorialRefilm';

/**
 * A tutorial video's suggestion filed as an issue now (docs/issues-plan.md): an accepted code change, or one an
 * admin asked to fix in the app (Fix it, or the video fix run's handover). Its issue is then known to the
 * database, which hands the instruction to the agent team (ops_suggestion_filed). Null when nothing waits.
 */
export async function fileSuggestion(db: SupabaseClient, id: string): Promise<string | null> {
  const { data, error } = await db.rpc('ops_suggestions_to_file', { p_limit: 1, p_id: id });
  if (error) throw new Error(`ops_suggestions_to_file: ${error.message}`);
  const suggestion = (data as Suggestion[])[0];
  if (!suggestion) return null;
  const { title, description } = issueOf(suggestion, (code) => UI_LANGUAGES.find((l) => l.code === code)?.english ?? code);
  const issue = await dbIssues(issueRpc(db), 'Tutorial films').create(title, description);
  const filed = await db.rpc('ops_suggestion_filed', { p_id: id, p_issue: issue.identifier, p_url: issue.url });
  if (filed.error) throw new Error(`ops_suggestion_filed: ${filed.error.message}`);
  return issue.identifier;
}

/**
 * Each problem whose fault the nightly look found gone (migration 20261222200000_tutorial_answers.sql): its issue gets
 * a comment that says why, and closes as done. One that a pull request closed already gets nothing. Returns how many
 * it closed; one that fails is tried again after the next look.
 */
export async function closeGone(db: SupabaseClient): Promise<number> {
  const { data, error } = await db.rpc('ops_problem_issues_gone');
  if (error) throw new Error(`ops_problem_issues_gone: ${error.message}`);
  const issues = dbIssues(issueRpc(db), 'Tutorial films');
  const gone = data as { issue: string; why: string[] }[];
  const closed = new Set((await issues.states(gone.map((g) => g.issue))).filter((s) => s.closed).map((s) => s.issue));
  let done = 0;
  for (const { issue, why } of gone) {
    if (!closed.has(issue)) {
      const said = why.every((w) => w.startsWith(KEPT)) ? 'The video was filmed again, and Claude answered this question.' : 'Claude looked again and the fault is gone.';
      await issues.comment(issue, `${said}\n\n${why.map((w) => `- ${w}`).join('\n')}`);
      await issues.close(issue, 'completed');
      done += 1;
    }
    const kept = await db.rpc('ops_problem_issue_closed', { p_issue: issue });
    if (kept.error) throw new Error(`ops_problem_issue_closed: ${kept.error.message}`);
  }
  return done;
}

/**
 * Each problem of a tutorial video that waits on a person, filed as an issue now (migration
 * 20261216011500_tutorial_problems.sql): after the nightly look made its suggestions, and after a change Claude
 * could not make. A look files all it found (100 is the database function's own most in one call), so none waits a
 * day for the comments job, which files what could not be filed. Returns how many it filed.
 */
export async function fileProblems(db: SupabaseClient, limit = 100): Promise<number> {
  const { data, error } = await db.rpc('ops_suggestions_to_file', { p_limit: limit });
  if (error) throw new Error(`ops_suggestions_to_file: ${error.message}`);
  let filed = 0;
  for (const s of data as Suggestion[]) if (await fileSuggestion(db, s.id)) filed += 1;
  return filed;
}
