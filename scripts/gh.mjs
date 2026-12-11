// What the workflow scripts ask of GitHub Actions itself. Plain Node with no import, so the workflows copy
// it beside the scripts before Claude runs (.github/workflows/user-issues.yml, tutorial-review.yml,
// card-questions.yml) and need no `npm ci`. Types: gh.d.mts.

const kept = new Map();

/**
 * The job's OpenID Connect token for `audience`: what the app's Worker checks to let in a workflow on main, and
 * nothing else (apps/web/worker/userIssues.ts, tutorialReview.ts, cardQuestions.ts). Only a job with
 * `id-token: write` has one; elsewhere it fails, naming `workflow`. `keepMs` keeps a token that long, so a
 * step that makes many calls asks GitHub once (a token lasts some minutes).
 */
export async function oidcToken(audience, { workflow = 'its workflow', keepMs = 0, env = process.env, fetchImpl = fetch, now = Date.now } = {}) {
  const old = kept.get(audience);
  if (keepMs > 0 && old && old.until > now()) return old.value;
  const url = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const bearer = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!url || !bearer) throw new Error(`No GitHub OIDC token here: this runs only in ${workflow}, with id-token: write.`);
  const res = await fetchImpl(`${url}&audience=${encodeURIComponent(audience)}`, { headers: { authorization: `bearer ${bearer}` } });
  if (!res.ok) throw new Error(`GitHub OIDC token: HTTP ${res.status}`);
  const value = (await res.json()).value;
  if (keepMs > 0) kept.set(audience, { value, until: now() + keepMs });
  return value;
}
