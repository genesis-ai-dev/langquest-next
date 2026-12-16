import { getJson } from '../section';

/** What a source needs to read this repository on GitHub. */
export interface GitHubEnv { GITHUB_REPO: string; ADMIN_GITHUB_TOKEN?: string }

/** This repository on GitHub's API: every path a source reads is under it. */
export const githubRepoUrl = (env: GitHubEnv): string => `https://api.github.com/repos/${env.GITHUB_REPO}`;

/** The headers every call to GitHub's API sends: the token, when there is one, only lifts the anonymous rate limit. */
export function githubHeaders(env: GitHubEnv): Record<string, string> {
  return {
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'langquest-next-admin',
    ...(env.ADMIN_GITHUB_TOKEN ? { authorization: `Bearer ${env.ADMIN_GITHUB_TOKEN}` } : {})
  };
}

/** Reads `path` under the repository on GitHub's API; the repository is public, so the token only lifts the anonymous rate limit. */
export function githubApi(env: GitHubEnv, fetcher: typeof fetch): <T>(path: string, what: string) => Promise<T> {
  const headers = githubHeaders(env);
  const api = githubRepoUrl(env);
  const anonymous = env.ADMIN_GITHUB_TOKEN ? '' : ' Without ADMIN_GITHUB_TOKEN, GitHub limits anonymous calls per address, which a Worker shares.';
  return <T>(path: string, what: string) => getJson<T>(fetcher, `${api}${path}`, { headers }, what)
    .catch((e: Error) => { throw new Error(`${e.message}${anonymous}`); });
}
