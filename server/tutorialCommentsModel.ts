import { IssueError } from './issues';
import { issueOf, type Suggestion } from './tutorialFeedback';
import { accessToken, newComments, outOfQuota, YouTubeError, type Client, type Fetch, type VideoComment } from './youtube';
import type { Channel } from './tutorialPublisher';

/**
 * What the comments job does (server/tutorialComments.ts, decisions.md 186),
 * with the database and the issues given in so a test can play them: it reads
 * the comments left since its last run on each connected channel and keeps
 * them as written, for Claude's nightly look (tutorial-review.yml) to put
 * into English and answer with suggestions; and it files as an issue each
 * code change a person accepted on the ops dashboard that the app's Worker
 * could not file at the time (the database refused it then). Replying and
 * moderating stay in YouTube Studio (184).
 *
 * A step that fails leaves its work for the next run.
 */

/** Most issues filed in a run. */
export const FILE_MAX = 20;
/**
 * Comments are kept, and read back, for this long after they were posted:
 * YouTube's rule for what an API client keeps about other people (decisions.md
 * 186, amended; the privacy policy says so). The database takes out older ones
 * each hour and never copies one (migration *_tutorial_comments_30_days.sql).
 */
const KEPT_DAYS = 30;

export interface CommentsDeps {
  fetcher: Fetch;
  client: Client;
  channels(): Promise<Channel[]>;
  refreshToken(channelId: string): Promise<string | null>;
  /** Which of these comments were read before. */
  known(ids: string[]): Promise<Set<string>>;
  /** Kept, with the channel's language; how many were new. */
  read(channel: Channel, comments: VideoComment[]): Promise<number>;
  /** Accepted code changes not yet filed as issues, oldest first. */
  toFile(limit: number): Promise<Suggestion[]>;
  /** Files an issue (server/issues.ts); null: accepted code changes wait, counted on the dashboard. */
  file: ((title: string, description: string) => Promise<{ identifier: string; url: string }>) | null;
  filed(id: string, identifier: string, url: string): Promise<void>;
  /**
   * The issues of video problems that ended with no change (rejected, or kept as they are), to close as canceled
   * on the Issues page, and the call that says one is closed (migration 20261216011500_tutorial_problems.sql). Absent: none.
   */
  toClose?(): Promise<string[]>;
  close?: ((issue: string) => Promise<unknown>) | null;
  closed?(issue: string): Promise<void>;
  stopping(): boolean;
}

interface CommentsReport {
  channels: number;
  read: number;
  filed: number;
  fileFailed: number;
  /** Accepted code changes waiting because the job could not file issues. */
  unfiled: number;
  outOfQuota: boolean;
  firstError: string | null;
}

export const freshReport = (): CommentsReport => ({ channels: 0, read: 0, filed: 0, fileFailed: 0, unfiled: 0, outOfQuota: false, firstError: null });

/** A code that fits the job run's error class, from anything thrown. */
export const commentsCode = (e: unknown) =>
  e instanceof YouTubeError ? e.code
    : e instanceof IssueError ? `issues_${e.code}`
      : e instanceof Error ? e.name.replace(/[^A-Za-z0-9_]/g, '').slice(0, 80) || 'Error' : 'unknown';

/** The database out of reach refuses every issue: the rest wait for the next run. */
const issuesDown = (e: unknown) => e instanceof IssueError && e.code === 'db';

export async function tendComments(deps: CommentsDeps, report: CommentsReport, languageName: (code: string) => string): Promise<CommentsReport> {
  const fail = (e: unknown) => {
    report.firstError ??= commentsCode(e);
    report.outOfQuota ||= outOfQuota(e);
  };

  // 1. What came since the last run, on each channel.
  for (const channel of await deps.channels()) {
    if (deps.stopping() || report.outOfQuota) break;
    try {
      const refresh = await deps.refreshToken(channel.channelId);
      if (!refresh) throw new YouTubeError(401, 'not_connected');
      const token = await accessToken(deps.fetcher, deps.client, refresh);
      const since = new Date(Date.now() - KEPT_DAYS * 86_400_000).toISOString();
      const comments = await newComments(deps.fetcher, token, channel.channelId, deps.known, since);
      report.read += comments.length ? await deps.read(channel, comments) : 0;
      report.channels += 1;
    } catch (e) {
      fail(e);
    }
  }

  // 2. Accepted code changes the Worker could not file when they were accepted.
  if (deps.stopping()) return report;
  const toFile = await deps.toFile(FILE_MAX);
  if (!deps.file) {
    report.unfiled = toFile.length;
    return report;
  }
  for (const s of toFile) {
    if (deps.stopping()) break;
    try {
      const { title, description } = issueOf(s, languageName);
      const issue = await deps.file(title, description);
      await deps.filed(s.id, issue.identifier, issue.url);
      report.filed += 1;
    } catch (e) {
      report.fileFailed += 1;
      fail(e);
      if (issuesDown(e)) break;
    }
  }

  // 3. Problems of a video that ended with no change: their issues close as canceled.
  if (deps.stopping() || !deps.toClose || !deps.close || !deps.closed) return report;
  try {
    for (const issue of await deps.toClose()) {
      if (deps.stopping()) break;
      await deps.close(issue);
      await deps.closed(issue);
    }
  } catch (e) {
    fail(e);
  }
  return report;
}
