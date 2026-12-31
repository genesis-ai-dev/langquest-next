import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { closeGone } from '../worker/fileSuggestion';
import { KEPT } from '../../../server/tutorialRefilm';

/** The issue of a video problem that is gone closes as done (docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md). */

const did: string[] = [];
let broken = '';
vi.mock('../../../server/issues', () => ({
  issueRpc: () => null,
  dbIssues: () => ({
    states: async (ids: string[]) => ids.map((issue) => ({ issue, closed: issue === 'LAN-2' })),
    comment: async (issue: string, body: string) => { if (issue === broken) throw new Error('db'); did.push(`comment ${issue}: ${body}`); },
    close: async (issue: string, as: string) => { did.push(`close ${issue} ${as}`); }
  })
}));

const db = (gone: object[]) => ({
  rpc: async (name: string, args?: { p_issue: string }) => {
    if (name === 'ops_problem_issues_gone') return { data: gone, error: null };
    did.push(`kept ${args!.p_issue}`);
    return { data: null, error: null };
  }
}) as unknown as SupabaseClient;

describe('closeGone', () => {
  it('says why on each open issue, closes it as done, and leaves one closed already as it is', async () => {
    did.length = 0;
    expect(await closeGone(db([{ issue: 'LAN-1', why: ['The film shows it.', 'In Spanish too.'] }, { issue: 'LAN-2', why: ['x'] }]))).toBe(1);
    expect(did).toEqual(['comment LAN-1: Claude looked again and the fault is gone.\n\n- The film shows it.\n- In Spanish too.',
      'close LAN-1 completed', 'kept LAN-1', 'kept LAN-2']);
    did.length = 0;
    await closeGone(db([{ issue: 'LAN-3', why: [`${KEPT}Both ways are good.`] }]));
    expect(did[0]).toBe('comment LAN-3: The video was filmed again, and Claude answered this question.\n\n- The video stays as it is: Both ways are good.');
    expect(await closeGone(db([]))).toBe(0);
  });

  it('keeps an issue it could not close for the next look', async () => {
    did.length = 0;
    broken = 'LAN-1';
    await expect(closeGone(db([{ issue: 'LAN-1', why: ['x'] }]))).rejects.toThrow('db');
    expect(did).toEqual([]);
  });
});
