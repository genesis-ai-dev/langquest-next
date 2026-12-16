// The after-merge check's way to the app Worker's door (apps/web/worker/mergeChecks.ts): the job's GitHub OIDC
// token, which lets in only .github/workflows/linear-sync.yml run from main. Plain Node with one import (gh.mjs),
// so the workflow copies both beside the scripts before Claude runs and needs no `npm ci`.
import { oidcToken } from './gh.mjs';

export const API = process.env.MERGE_CHECKS_URL ?? 'https://next.langquest.org/api/merge-checks';
export const AUDIENCE = 'https://next.langquest.org/api/merge-checks';

/** This run's address, as the door checks it against the run its token names. */
export function runUrl(env = process.env) {
  const attempt = env.GITHUB_RUN_ATTEMPT && env.GITHUB_RUN_ATTEMPT !== '1' ? `/attempts/${env.GITHUB_RUN_ATTEMPT}` : '';
  return `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}${attempt}`;
}

/** One call to the door: its JSON answer, or an error that names the HTTP status and the door's own words. */
export async function door(method, query = '', body, { fetchImpl = fetch } = {}) {
  const token = await oidcToken(AUDIENCE, { workflow: 'linear-sync.yml', keepMs: 4 * 60_000 });
  const res = await fetchImpl(`${API}${query}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // The door's 5xx page: its status says enough.
  }
  if (!res.ok) throw new Error(`the merge-checks door answered ${res.status}${json?.error ? `: ${json.error}` : ''}`);
  return json;
}
