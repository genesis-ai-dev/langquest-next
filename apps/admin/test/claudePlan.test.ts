import { describe, expect, it, vi } from 'vitest';
import { claudePlanSection, parsePlan } from '../src/sources/claudePlan';

// The Claude plan monitor on the Overview reads the newest finished run of
// claude-plan.yml. GitHub's `status=completed` filter can leave out a finished
// run for a day or more (LAN-402), so the monitor must not rely on it.

const run = (id: number, at: string, status: string, conclusion: string | null) =>
  ({ id, created_at: at, html_url: `https://github.com/o/r/actions/runs/${id}`, status, conclusion });

describe('the Claude plan monitor', () => {
  it("reads the newest finished run, though GitHub's finished filter leaves it out", async () => {
    // The run of this hour still goes; the last hour's finished, and the filtered list skips it.
    const newest = [run(30, '2026-12-11T10:00:00Z', 'in_progress', null), run(20, '2026-12-11T09:00:00Z', 'completed', 'success'), run(10, '2026-12-11T08:00:00Z', 'completed', 'success')];
    const reading = (used: number) => JSON.stringify({ week: { used, resetsAt: '2026-12-14T00:00:00Z' }, fiveHour: null, readAt: '2026-12-11T09:00:05Z' });
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/actions/workflows/claude-plan.yml/runs')) {
        return Response.json({ workflow_runs: url.includes('status=completed') ? newest.filter((r) => r.status === 'completed' && r.id !== 20) : newest });
      }
      const jobs = /\/actions\/runs\/(\d+)\/jobs/.exec(url);
      if (jobs) return Response.json({ jobs: [{ id: Number(jobs[1]) * 100, name: 'read' }] });
      if (url.includes('/check-runs/2000/annotations')) return Response.json([{ title: 'Claude plan', message: reading(42) }]);
      if (url.includes('/check-runs/1000/annotations')) return Response.json([{ title: 'Claude plan', message: reading(17) }]);
      return new Response('not found', { status: 404 });
    }) as unknown as typeof fetch;
    const s = await claudePlanSection({ GITHUB_REPO: 'o/r' }, fetcher);
    const d = s.data as { run: { url: string } | null; week: { used: number } | null };
    expect(d.run?.url).toBe('https://github.com/o/r/actions/runs/20');
    expect(d.week?.used).toBe(42);
  });

  it('passes on what Claude Code said of the plan, one of its own words only', () => {
    const full = JSON.stringify({ week: { used: 1, resetsAt: '2026-12-23T00:00:00Z' }, fiveHour: null, status: 'rejected', readAt: '2026-12-21T09:00:05Z' });
    expect(parsePlan('Claude plan', full)).toMatchObject({ week: { used: 1 }, status: 'rejected' });
    expect(parsePlan('Claude plan', full.replace('rejected', 'Not <a word>'))?.status).toBeNull();
    expect(parsePlan('Claude plan', 'No reading: Claude Code stopped (exit 1): no error given')).toMatchObject({ week: null, status: null });
  });
});
