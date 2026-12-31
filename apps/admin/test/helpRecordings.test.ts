import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { HELP_RECORDINGS_AT, HELP_RECORDINGS_LOGIC } from '../src/pageHelpRecordings';
import { helpRecordingsAlerts, type HelpRecordingRun } from '../src/sources/helpRecordings';

// Caleb Koster, 2026-12-31: "Yes I want this job, with dashboard visibility on its activity" (docs/localization.md
// "Help audio"). That no field can become page code is in renderText.test.ts.

const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
const slice = (from: string, to: string) => { const a = html.indexOf(from); return html.slice(a, html.indexOf(to, a)); };
const logic = new Function(`
  ${slice('const esc = ', '\nconst KEY')}
  ${slice('// ---- formatting', '// ---- the session')}
  const outLink = (href, words) => '<a href="' + esc(href) + '">' + words + '</a>';
  ${HELP_RECORDINGS_LOGIC}
  return { helpRecordingsHtml, hrNext };
`)() as { helpRecordingsHtml(d: unknown, now?: number): string; hrNext(now: number): Date };
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const NOW = Date.parse('2027-01-05T12:00:00Z');
type Language = HelpRecordingRun['languages'][number];
const language = (over: Partial<Language> = {}): Language => ({ language: 'sw', name: 'Swahili', lines: 1000, missing: 100, made: 100, failed: 0, bytes: 5, examples: [['0123456789abcdef', 'Gusa hapa.']], ...over });
const run = (over: Partial<HelpRecordingRun> = {}): HelpRecordingRun => ({ run: 51, startedAt: '2027-01-03T08:20:00Z', savedAt: '2027-01-03T09:00:00Z', finishedAt: '2027-01-03T09:00:00Z', usd: 0.4, problem: null, languages: [language()], ...over });

describe('the page Help recordings', () => {
  it('says what the last run did, how much of help has a voice, the cost and the next run', () => {
    const out = text(logic.helpRecordingsHtml([run(), run({ run: 50, usd: 1.1, startedAt: '2026-12-27T08:20:00Z' })], NOW));
    expect(out).toContain('Done Last run: Sun, Jan 3. It recorded 100 of the 100 lines that had no recording.');
    expect(out).toContain('100% of help lines have a recording 1,000 of 1,000 lines');
    expect(out).toContain('US$0.40 for Gemini in the last run US$1.50 for 2 runs on this page');
    expect(out).toContain('Sun, Jan 10 next run');
    expect(out).toContain('Earlier runs');
  });

  it('lets a person hear a new recording in each language', () => {
    const out = logic.helpRecordingsHtml([run()], NOW);
    expect(out).toContain('https://app.langquest.org/api/help-audio/sw/0123456789abcdef.m4a');
    expect(text(out)).toContain('Hear 1 of them ▶ Play Gusa hapa.');
  });

  it('says a run that works now, one that was cut off, one that failed, and lines without a good sound', () => {
    const say = (r: Partial<HelpRecordingRun>, now = NOW) => text(logic.helpRecordingsHtml([run(r)], now));
    const open = { finishedAt: null, languages: [language({ made: 40 })] };
    expect(say(open, Date.parse('2027-01-03T09:10:00Z'))).toContain('Running now');
    expect(say(open)).toContain('Stopped before its end');
    expect(say({ problem: 'Gemini said none of 100 lines.' })).toMatch(/Failed .*Gemini said none of 100 lines\./);
    const part = say({ languages: [language({ made: 97, failed: 3 })] });
    expect(part).toContain('Done in part');
    expect(part).toContain('3 lines had no good sound: the next run tries again.');
    expect(part).toContain('99.7% of help lines have a recording');
    expect(say({ languages: [language({ missing: 0, made: 0 })] })).toContain('Every help line had a recording already.');
    expect(text(logic.helpRecordingsHtml([], NOW))).toContain('No run yet. The job runs each Sunday.');
  });

  it('knows the time the workflow runs at', () => {
    const cron = /cron: '([^']+)'/.exec(readFileSync(new URL('../../../.github/workflows/help-recordings.yml', import.meta.url), 'utf8'))![1];
    expect(cron).toBe(`${HELP_RECORDINGS_AT.minute} ${HELP_RECORDINGS_AT.hour} * * ${HELP_RECORDINGS_AT.day}`);
    expect(logic.hrNext(Date.parse('2027-01-03T08:14:00Z')).toISOString()).toBe('2027-01-03T08:15:00.000Z');
    expect(logic.hrNext(Date.parse('2027-01-03T08:15:00Z')).toISOString()).toBe('2027-01-10T08:15:00.000Z');
  });

  it('raises a line when a week goes by without a run, and none before the first run', () => {
    expect(helpRecordingsAlerts([run()], NOW)).toEqual([]);
    expect(helpRecordingsAlerts([], NOW)).toEqual([]);
    const late = helpRecordingsAlerts([run()], Date.parse('2027-01-12T12:00:00Z'));
    expect(late.map((a) => [a.level, a.key])).toEqual([['watch', 'help-recordings-late']]);
    expect(late[0]!.text).toContain('last ran 9 days ago');
  });
});
