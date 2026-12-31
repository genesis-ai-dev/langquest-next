import { diagConnection, isMissing, withDiag, type Query } from '../db';
import { failed, off, ok, type Section } from '../section';
import type { Env } from '../env';

/**
 * The Issues page (docs/issues-plan.md, pageIssueList.ts): every issue of the team, from diag.ops_issues() as
 * diag_reader, without its text; one issue whole (text, comments, links, relations, history) from
 * diag.ops_issue(n) when an admin opens it; and the pictures and files its text shows, kept in the database by the
 * copy from Linear. Read only until the switch: Linear still decides until then.
 */

/** An issue in the list. */
export interface IssueRow {
  issue: string;
  number: number;
  title: string;
  state: string;
  stateType: string;
  closed: boolean;
  priority: number;
  assignee: string | null;
  creator: string | null;
  labels: string[];
  parent: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  closedAt: string | null;
  comments: number;
  links: number;
}

export interface Issues {
  issues: IssueRow[];
  states: { name: string; kind: string; closed: boolean }[];
  /** When the copy from Linear last read every change, or null before its first whole run. */
  copiedAt: string | null;
}

const ISSUES_MIGRATION = 'Needs migration 20261221235500_issue_doors.sql on this database.';

export async function issuesSection(env: Pick<Env, 'DIAG'>): Promise<Section> {
  try {
    return await withDiag(diagConnection(env), async (query) => ok(await query<Issues>('select diag.ops_issues() as v'), []));
  } catch (e) {
    return isMissing(e) ? off(ISSUES_MIGRATION) : failed(e instanceof Error ? e.message : String(e));
  }
}

/** 'LAN-123' or '123' to 123; anything else to null. */
export function issueNumber(s: string): number | null {
  const m = /^(?:LAN-)?([1-9][0-9]{0,8})$/i.exec(s.trim());
  return m ? Number(m[1]) : null;
}

/** One issue whole, or null when there is none. */
export const issueDetail = (query: Query, n: number) => query<unknown>('select diag.ops_issue($1::int) as v', [n]);

/** A file's path as the copy keeps it: the part of its uploads.linear.app address after the host, without the query. */
export const ISSUE_FILE_PATH = /^[A-Za-z0-9._~%/-]{1,300}$/;

/**
 * What the page may show inline, by the file's first bytes, not by what Linear said it was: pictures the browser
 * draws and films it plays. Anything else (an SVG, a PDF, a log) is offered as a download, never opened here.
 */
export function issueFileType(bytes: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (ascii(0, 4) === 'GIF8') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(4, 8) === 'ftyp') return ascii(8, 10) === 'qt' ? 'video/quicktime' : 'video/mp4';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'video/webm';
  return null;
}

/** A kept file's bytes and the type Linear gave it, or null. */
export async function issueFile(query: Query, path: string): Promise<{ bytes: Uint8Array; type: string | null } | null> {
  const bytes = await query<Uint8Array | null>('select diag.ops_issue_file($1) as v', [path]);
  if (!bytes) return null;
  return { bytes, type: await query<string | null>('select diag.ops_issue_file_type($1) as v', [path]) };
}
