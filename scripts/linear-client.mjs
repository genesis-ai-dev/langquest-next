// One way to call Linear's GraphQL API with a personal API key, for every script that tells Linear
// something (linear-sync.mjs, merge-issues.mjs, nightly-report.mjs, phone-tests.mjs, card-questions.mjs,
// the watch for user issues and agent-research.mjs) and for the server's (server/linear.ts). Each keeps its
// own queries; the call, its failure and the team are here. Plain Node with no import, so the workflows copy
// it beside the scripts before Claude runs (.github/workflows/user-issues.yml) and need no `npm ci`.
// Types: linear-client.d.mts.

/** The LangQuest Next team in Linear. */
export const TEAM_KEY = 'LAN';

export const LINEAR_GRAPHQL = 'https://api.linear.app/graphql';

/**
 * A Linear call that failed: Linear's error code (`code`, as Linear writes it, or null) or the HTTP status,
 * and its first message, cut. Never what was sent.
 */
export class LinearError extends Error {
  constructor(message, { code = null, status = 0 } = {}) {
    super(message);
    this.name = 'LinearError';
    this.code = code;
    this.status = status;
  }
}

/**
 * `gql(query, variables)` for this key: the answer's `data`, or a LinearError when Linear refuses, answers
 * with errors or without data, or answers what is not JSON.
 */
export function linearGql(key, fetchImpl = fetch) {
  return async function gql(query, variables = {}) {
    const res = await fetchImpl(LINEAR_GRAPHQL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: key },
      body: JSON.stringify({ query, variables })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.errors || !json.data) {
      const e = json.errors?.[0];
      const code = typeof e?.extensions?.code === 'string' ? e.extensions.code : null;
      throw new LinearError(`Linear ${code ?? res.status}: ${String(e?.message ?? '').slice(0, 200)}`, { code, status: res.status });
    }
    return json.data;
  };
}
