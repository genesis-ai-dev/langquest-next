import { describe, expect, it } from 'vitest';
import { rowOf, type Pull, type PullRow } from '../../../server/pulls';
import { comparePulls, differenceOf, type CompareDeps, type Difference, type KeptPull } from '../../../server/pullsCompare';

/** Each night every pull request is compared with its row (docs/dashboard-truth.md "The comparison with GitHub each night"). */

const NOW = Date.parse('2026-12-31T09:30:00Z');
const pull = (number: number, more: Partial<Pull> = {}): Pull => ({
  number, title: `LAN-${number}: a change`, html_url: `https://github.com/x/y/pull/${number}`, state: 'open', draft: false, body: '', created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-31T08:00:00Z',
  merged_at: null, closed_at: null, base: { ref: 'main' }, head: { ref: `claude/thread-${number}`, sha: `sha${number}` }, auto_merge: null, ...more
});
const merged = { state: 'closed', merged_at: '2026-12-31T08:00:00Z', closed_at: '2026-12-31T08:00:00Z' };
const keptOf = (p: Pull, more: Partial<KeptPull> = {}): KeptPull => {
  const { number, state, draft, base, mergedAt, links } = rowOf(p);
  return { number, state, draft, base, mergedAt, links, readAt: '2026-12-31T09:29:00Z', ...more };
};

function world(pulls: Pull[], rows: KeptPull[]) {
  const kept: PullRow[] = [], asked: string[] = [];
  let said: Difference[] = [];
  const deps: CompareDeps = {
    github: async <T,>(path: string) => {
      asked.push(path);
      const one = /^\/pulls\/(\d+)$/.exec(path)?.[1], page = Number(/[?&]page=(\d+)/.exec(path)?.[1] ?? 1);
      if (one) return pulls.find((p) => p.number === Number(one)) as T;
      return pulls.filter((p) => path.includes('state=all') || p.state === 'open').sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)).slice((page - 1) * 100, page * 100) as T;
    },
    rows: async () => rows,
    keep: async (p) => { kept.push(...p.pulls); return []; },
    compared: async (p) => { said = p.differences; return p.differences.length; },
    now: () => NOW
  };
  return { deps, kept, asked, said: () => said };
}

describe('the comparison with GitHub each night', () => {
  it('finds nothing, and writes nothing, when all is the same', async () => {
    const all = [pull(1), pull(2, merged), pull(3, { draft: true })];
    const { deps, kept, said } = world(all, all.map((p) => keptOf(p)));
    expect(await comparePulls(deps)).toEqual({ read: 3, corrected: 0, differences: 0 });
    expect([kept, said()]).toEqual([[], []]);
  });

  it('corrects each wrong row, and says what was wrong', async () => {
    // 5 was open here for a month, and closed on GitHub before the 14 days: no list has it.
    const gone = pull(5, { state: 'closed', closed_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' });
    const all = [pull(1, merged), pull(2), pull(3, { title: 'No issue in the title' }), pull(4), gone];
    const { deps, kept, said } = world(all, [keptOf(pull(1)), keptOf(pull(3)), keptOf(pull(4, { draft: true })), keptOf(pull(5))]);
    expect(await comparePulls(deps)).toEqual({ read: 5, corrected: 5, differences: 5 });
    expect(said()).toEqual([
      { what: 'pull-state', pull: 1, ours: 'open', theirs: 'merged 2026-12-31T08:00:00.000Z' },
      { what: 'pull-missing', pull: 2, ours: 'not in the records', theirs: 'open' },
      { what: 'pull-issues', pull: 3, ours: 'LAN-3 (title)', theirs: 'none' },
      { what: 'pull-draft', pull: 4, ours: 'a draft', theirs: 'ready' },
      { what: 'pull-state', pull: 5, ours: 'open', theirs: 'closed' }
    ]);
    expect(kept.map((r) => [r.number, r.state]).sort()).toEqual([[1, 'merged'], [2, 'open'], [3, 'open'], [4, 'open'], [5, 'closed']]);
  });

  it('leaves alone what changes now', async () => {
    const { deps, said } = world([pull(1, { ...merged, updated_at: '2026-12-31T09:20:00Z' }), pull(2, merged)], [keptOf(pull(1)), keptOf(pull(2), { readAt: '2026-12-31T09:30:01Z' })]);
    await comparePulls(deps);
    expect(said()).toEqual([]);
  });

  it('reads on until the 14 days are full, and the open ones that are older', async () => {
    const many = Array.from({ length: 150 }, (_, i) => pull(i + 1, merged)), old = pull(900, { updated_at: '2026-11-01T00:00:00Z' });
    const { deps, asked } = world([...many, old], [...many, old].map((p) => keptOf(p)));
    expect(await comparePulls(deps)).toMatchObject({ read: 151, corrected: 0 });
    expect(asked).toHaveLength(3);
  });

  it('counts no mention, and no other way to write the same time', () => {
    const p = pull(1, { ...merged, body: 'It keeps LAN-77.' });
    expect(differenceOf(rowOf(p), { ...keptOf(p), mergedAt: '2026-12-31T08:00:00+00:00', links: [{ issue: 1, how: 'title' }] })).toBeNull();
  });
});
