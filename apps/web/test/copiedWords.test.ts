import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { issueDescription, knownComment } from '../../../scripts/user-issues-text.mjs';
import { issueOf, type Suggestion } from '../../../server/tutorialFeedback';
import { reportIssueOf, type ReportForIssue } from '../worker/reportActions';

/**
 * An issue quotes what a person wrote. The database finds each quote by the words around it, and takes it out when the
 * original is deleted (ops.words_kept, LAN-661). These tests hold the writers of the quotes to the patterns it looks
 * for: a writer that words its line another way would leave a person's words in the issue for ever.
 * server/reportMarksSmoke.sql and server/delete-account-smoke.sql run the database's side.
 */
const dir = join(__dirname, '../../../supabase/migrations');
const sql = readdirSync(dir).sort().map((f) => readFileSync(join(dir, f), 'utf8'))
  .filter((t) => t.includes('create or replace function ops.words_kept(')).at(-1) ?? '';

/** A pattern of ops.words_kept: the migration must hold it letter for letter. */
const pattern = (source: string, flags = 'm') => {
  expect(sql).toContain(source);
  return new RegExp(source, flags);
};
const QUOTE = '^>[^\\n]*(?:\\n>[^\\n]*)*';
const KIND = '^[-*] `(feedback|email):([0-9a-f-]+)`\\s*$';
const SENT = '\\*\\*Sent (?:from help mode|to the contact address)\\*\\*';
const COMMENT = 'A comment on the [^\\n]* channel, \\d{4}-\\d\\d-\\d\\d';
const PHONE = '\\n+\\*\\*That phone in the half hour before\\*\\*\\n+[-*] [^\\n]*(?:\\n[-*] [^\\n]*)*';
const SUBJECT = '^([^\\n]*), subject “[^\\n]*”(\\. Who sent it)';

const ID = '0a000000-0000-4000-8000-0000000000a1';
const WORDS = 'my words one\n\nmy words two';
const kinds = [
  { key: `feedback:${ID}`, family: 'feedback', phoneFacts: ['my phone fact', 'my other fact'],
    feedback: { id: ID, at: '2026-12-01T10:00:00Z', body: WORDS, installId: 'i1', screen: 'record', app: 'android 1', screenshot: true, picture: false, voiceMs: null, uiLanguage: 'en' } },
  { key: 'email:12', family: 'email', email: { id: 12, at: '2026-12-01T10:00:00Z', subject: 'my subject', body: WORDS, cut: false, files: 1 } }
];
const keysOf = (text: string) => [...text.matchAll(pattern(KIND, 'gm'))].map((m) => `${m[1]}:${m[2]}`);
/** The text with each quote out, by the patterns alone. */
const without = (text: string) => text.replace(pattern(SUBJECT), '$1$2').replace(pattern(QUOTE, 'gm'), '> gone').replace(pattern(PHONE, 'g'), '');

describe('the database can find the words an issue copies', () => {
  for (const [name, text] of [
    ['when the watch files an issue', issueDescription({ summary: 'A problem.' }, kinds, 'run')],
    ['when the watch comments on an issue', knownComment({ comment: 'Again.' }, kinds, 'run')]
  ] as const) {
    it(name, () => {
      expect(text).toContain('my words two');
      expect(text.match(pattern(SENT, 'g'))).toHaveLength(2);
      expect(keysOf(text)).toEqual([`feedback:${ID}`, 'email:12']);
      expect(without(text)).not.toMatch(/\bmy\b/);
    });
  }

  it('when staff turn a report or an email into an issue', () => {
    const base = { at: '2026-12-01T10:00:00Z', text: WORDS, screen: 'record', os: 'android', app: 'android 1', uiLanguage: 'en', screenshot: false, picture: false, voiceMs: null, files: 0, issue: null, issueUrl: null };
    const items: [ReportForIssue, string][] = [
      [{ ...base, source: 'report', id: ID, kind: 'bug', subject: null }, `feedback:${ID}`],
      [{ ...base, source: 'email', id: 12, kind: 'email', subject: 'my subject' }, 'email:12']
    ];
    for (const [item, key] of items) {
      const { title, description } = reportIssueOf(item);
      // Its title is the person's words: the database knows such an issue by its first line, and gives it a new title.
      expect(title).toMatch(/my (subject|words)/);
      expect(sql).toContain(`'${(description.split('\n')[0] ?? '').replace(/'/g, "''")}'`);
      expect(keysOf(description)).toEqual([key]);
      expect(without(description)).not.toMatch(/\bmy\b/);
    }
  });

  it('when a tutorial video\'s issue answers a comment from YouTube', () => {
    const { description } = issueOf({
      title: 'Slow it', detail: 'Slow the voice.', tutorial: 'record-a-passage', decision: 'accepted', reason: null, fix: null,
      inputs: [{ kind: 'comment', ref: 'UgxComment1', youtubeId: 'abcdefghijk', language: 'en', at: '2026-12-01T10:00:00Z', text: WORDS, english: null, pr: null }]
    } as unknown as Suggestion, () => 'English');
    expect(description).toMatch(pattern(COMMENT));
    expect(pattern('[?&]lc=([A-Za-z0-9_.-]+)').exec(description)?.[1]).toBe('UgxComment1');
    expect(without(description)).not.toMatch(/\bmy\b/);
  });
});
