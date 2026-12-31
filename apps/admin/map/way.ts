/** The way of one issue in words, and the search in the list of issues ("Follow one issue", docs/stage-map.md). Nothing here draws. */
import type { IssueLine, IssueWay, WayStep } from './host';

/** The issues that have every word, in the number or the title, the last changed first. */
export function findIssues(issues: readonly IssueLine[], words: string): IssueLine[] {
  const all = words.toLowerCase().split(/\s+/).filter(Boolean);
  return issues.filter((i) => { const text = `lan-${i.n} ${i.title.toLowerCase()} ${i.state.toLowerCase()}`; return all.every((w) => text.includes(w)); })
    .sort((a, b) => b.changed - a.changed || b.n - a.n);
}

/** The steps, and where the issue is now when no record says so: Claude plans a next try, or a pull request waits. */
export function withNow(way: IssueWay, now: Record<string, Partial<Record<string, readonly number[]>>>): WayStep[] {
  const here = way.closed || way.from === 'look' ? undefined : Object.keys(now).find((stage) => Object.values(now[stage]!).some((list) => list?.includes(way.n)));
  const last = way.steps[way.steps.length - 1]!;
  return here && here !== last.to ? [...way.steps, { at: last.at, to: here, k: 'now' }] : [...way.steps];
}

/** What happened, in words for a person. */
export function wordsOf(s: WayStep): string {
  if (s.k === 'state') return s.st === 'Live' ? 'The change is live.' : s.st === 'Canceled' ? 'The team closed the issue without a change.' : s.st === 'Duplicate' ? 'It is the same as another issue.' : 'The change is on its way to the app.';
  if (s.k === 'fix') return s.dec === 'merge' ? 'Claude wrote a fix that can merge with no person, at once or after one day.' : s.dec === 'waits' ? 'Claude wrote a fix. A person must look at it.' : 'This try gave no fix that can merge.';
  return WORDS[s.k] ?? 'The issue moved.';
}
const WORDS: Record<string, string> = {
  made: 'The issue is new. It waits for a person.', filed: 'The issue is new, and Claude takes it.', handed: 'Claude starts to look for the cause and writes a fix.',
  taken: 'A person told Claude what to do. Claude starts.', reopened: 'The problem came back. Claude takes the issue again.', again: 'The issue is open again.',
  began: 'A person started the work.', merged: 'The fix is in the code.', closed: 'The issue is closed.', now: 'The issue waits here now.'
};

/** The whole way in two or three sentences: how long it took, where it waited longest, and where it came again and again. */
export function summary(way: IssueWay, name: (stage: string) => string, now = Date.now() / 1000): string {
  const { steps } = way;
  const end = way.closed ? steps[steps.length - 1]!.at : now;
  const waits = new Map<string, number>(), times = new Map<string, number>();
  steps.forEach((s, i) => {
    if (i < steps.length - 1 || !way.closed) waits.set(s.to, (waits.get(s.to) ?? 0) + (steps[i + 1]?.at ?? now) - s.at);
    if (s.to !== steps[i - 1]?.to) times.set(s.to, (times.get(s.to) ?? 0) + 1);
  });
  const top = (of: Map<string, number>) => [...of].sort((a, b) => b[1] - a[1])[0];
  const wait = top(waits), often = top(times);
  return `${way.closed ? 'It took' : 'It is open for'} ${stayed(end - way.made)}.`
    + (wait && wait[1] > 0 ? ` It was longest at “${name(wait[0])}”: ${stayed(wait[1])}.` : '')
    + (often && often[1] > 2 ? ` It came to “${name(often[0])}” ${often[1]} times.` : '');
}

export function stayed(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'less than a minute';
  if (minutes < 60) return many(minutes, 'minute');
  if (minutes < 48 * 60) return many(Math.round(minutes / 60), 'hour');
  return many(Math.round(minutes / 1440), 'day');
}
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
