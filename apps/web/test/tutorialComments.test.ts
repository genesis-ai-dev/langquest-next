import { describe, expect, it } from 'vitest';
import { dbIssues, IssueError, issuePage, type IssueRpc } from '../../../server/issues';
import { FILE_MAX, freshReport, tendComments, type CommentsDeps } from '../../../server/tutorialCommentsModel';
import { inputLink, issueOf, type FeedbackInput, type Suggestion } from '../../../server/tutorialFeedback';
import { CHANNELS, newComments, type VideoComment } from '../../../server/youtube';

/** The comments job (server/tutorialCommentsModel.ts, decisions.md 186) against a YouTube that answers by address and fake issues, and the issues on the database (server/issues.ts). */

const thread = (id: string, at: string, over: { channel?: string; videoId?: string | null; text?: string } = {}) => ({
  id, snippet: { videoId: over.videoId === null ? undefined : over.videoId ?? 'dQw4w9WgXcQ', totalReplyCount: 1,
    topLevelComment: { snippet: { textDisplay: over.text ?? `comment ${id}`, publishedAt: at, authorChannelId: { value: over.channel ?? 'UCsomeoneelse000000000a' } } } }
});

function youtube(pages: Record<string, { items: unknown[]; nextPageToken?: string }>, options: { tokenRefused?: string } = {}) {
  const asked: URLSearchParams[] = [];
  const fetcher = async (input: string) => {
    if (input === 'https://oauth2.googleapis.com/token') {
      return options.tokenRefused ? Response.json({ error: options.tokenRefused }, { status: 400 }) : Response.json({ access_token: 'ya29' });
    }
    const url = new URL(input);
    if (url.pathname === '/youtube/v3/commentThreads') {
      asked.push(url.searchParams);
      return Response.json(pages[url.searchParams.get('pageToken') ?? ''] ?? { items: [] });
    }
    return new Response('{}', { status: 404 });
  };
  return { asked, fetcher };
}

describe('newComments', () => {
  it('reads newest first, page by page, until a comment it has, and leaves out the channel\'s own', async () => {
    const yt = youtube({
      '': { items: [thread('Ugnew-000003', '2026-10-29T10:00:00Z'), thread('Ugown-000002', '2026-10-29T09:00:00Z', { channel: CHANNELS.es })], nextPageToken: 'p2' },
      p2: { items: [thread('Ugnew-000001', '2026-10-29T08:00:00Z'), thread('Ugold-000000', '2026-10-28T08:00:00Z'), thread('Ugolder-0000', '2026-10-27T08:00:00Z')] }
    });
    const got = await newComments(yt.fetcher, 'ya29', CHANNELS.es, async (ids) => new Set(ids.filter((id) => id.startsWith('Ugold'))), '2025-10-29T00:00:00Z');
    expect(got.map((c) => c.id)).toEqual(['Ugnew-000003', 'Ugnew-000001']);
    expect(got[0]).toEqual({ id: 'Ugnew-000003', videoId: 'dQw4w9WgXcQ', text: 'comment Ugnew-000003', publishedAt: '2026-10-29T10:00:00Z', replies: 1 });
    expect(yt.asked[0]!.get('moderationStatus')).toBeNull();
    expect(yt.asked[0]!.get('order')).toBe('time');
    expect(yt.asked[0]!.get('textFormat')).toBe('plainText');
  });

  it('stops at a comment older than the job keeps', async () => {
    const yt = youtube({ '': { items: [thread('Ugnew-000001', '2026-10-29T10:00:00Z'), thread('Ugancient-01', '2024-01-01T00:00:00Z'), thread('Ugancient-02', '2023-01-01T00:00:00Z')] } });
    const got = await newComments(yt.fetcher, 'ya29', CHANNELS.es, async () => new Set(), '2025-10-29T00:00:00Z');
    expect(got.map((c) => c.id)).toEqual(['Ugnew-000001']);
  });
});

describe('the issues on the database (server/issues.ts)', () => {
  /** The doors' calls, as the database answers them. */
  function fakeRpc(answers: Record<string, (args: Record<string, unknown>) => unknown>) {
    const calls: [string, Record<string, unknown>][] = [];
    const rpc: IssueRpc = async (name, args) => { calls.push([name, args]); return answers[name]?.(args) ?? null; };
    return { rpc, calls };
  }

  it('files each issue with its writer, and names its page on the ops dashboard', async () => {
    let n = 580;
    const { rpc, calls } = fakeRpc({ ops_issue_new: () => ({ issue: `LAN-${n}`, number: n++ }) });
    const issues = dbIssues(rpc, 'Tutorial films');
    expect(await issues.create('Tutorial feedback: a', 'd')).toEqual({ identifier: 'LAN-580', url: issuePage('LAN-580') });
    expect(await issues.create('Tutorial feedback: b', 'd')).toEqual({ identifier: 'LAN-581', url: 'https://app.langquest.org/ops-dashboard#g/issues/LAN-581' });
    expect(calls[0]).toEqual(['ops_issue_new', { p: { title: 'Tutorial feedback: a', description: 'd', creator: 'Tutorial films' } }]);
  });

  it('reads issues by their ids for the line of merges: title, when it was made, and whether its state closes it', async () => {
    const { rpc, calls } = fakeRpc({ ops_issue_list: () => [
      { issue: 'LAN-298', title: 'The v2 import failed', createdAt: '2026-11-17T22:34:00Z', state: 'Live', stateType: 'completed', closed: true, closedAt: '2026-11-18T00:00:00Z' },
      { issue: 'LAN-339', title: 'Sync stops', createdAt: '2026-11-25T18:40:36Z', state: 'Outage', stateType: 'canceled', closed: false, closedAt: null }
    ] });
    const issues = dbIssues(rpc);
    expect(await issues.info(['LAN-298', 'LAN-339', 'lan-298'])).toEqual([
      { issue: 'LAN-298', title: 'The v2 import failed', createdAt: '2026-11-17T22:34:00Z', state: 'Live', closed: true },
      { issue: 'LAN-339', title: 'Sync stops', createdAt: '2026-11-25T18:40:36Z', state: 'Outage', closed: false }
    ]);
    expect(calls[0]).toEqual(['ops_issue_list', { p: { issues: ['LAN-298', 'LAN-339'], links: false, limit: 2 } }]);
    expect(await issues.info([])).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('reads issues\' states with their titles, without the watch\'s "User issue: ", and the newest pull request', async () => {
    const { rpc } = fakeRpc({ ops_issue_list: () => [
      { issue: 'LAN-315', title: 'User issue: Phones went quiet warns about phones that people put away', state: 'Todo', stateType: 'unstarted', closed: false, closedAt: null, createdAt: 'x', links: [] },
      { issue: 'LAN-312', title: '  ', state: 'Live', stateType: 'completed', closed: true, closedAt: '2026-12-12T00:00:00Z', createdAt: 'x',
        links: ['https://github.com/genesis-ai-dev/langquest-next/pull/725', 'https://github.com/genesis-ai-dev/langquest-next/pull/731', 'https://example.org/pull/999'] }
    ] });
    expect(await dbIssues(rpc).states(['LAN-315', 'LAN-312'])).toEqual([
      { issue: 'LAN-315', state: 'Todo', closed: false, closedAt: null, fixedBy: null, title: 'Phones went quiet warns about phones that people put away' },
      { issue: 'LAN-312', state: 'Live', closed: true, closedAt: '2026-12-12T00:00:00Z', fixedBy: 731, title: null }
    ]);
  });

  it('closes an issue as Live or Canceled, and says when there is no such issue', async () => {
    const { rpc, calls } = fakeRpc({ ops_issue_update: (args) => (args['p_issue'] === 'LAN-7' ? { issue: 'LAN-7' } : null) });
    const issues = dbIssues(rpc, 'Ops dashboard');
    expect(await issues.close('LAN-7', 'canceled')).toBe('Canceled');
    expect(calls[0]).toEqual(['ops_issue_update', { p_issue: 'LAN-7', p: { state: 'Canceled' }, p_actor: 'Ops dashboard' }]);
    await expect(issues.close('LAN-8', 'completed')).rejects.toEqual(new IssueError('not_found'));
  });
});

const input = (over: Partial<FeedbackInput> = {}): FeedbackInput => ({
  id: '0d000000-0000-0000-0000-000000000001', kind: 'comment', tutorial: 'record-a-passage', language: 'es', at: '2026-10-29T10:00:00Z',
  ref: 'Ugc-0000001', youtubeId: 'dQw4w9WgXcQ', pr: null, text: 'El botón Guardar no hace nada.', english: 'The Save button does nothing.',
  reply: null, replyEnglish: null, lookedAt: '2026-10-30T10:00:00Z', outcome: null, ...over
});
const suggestion = (over: Partial<Suggestion> = {}): Suggestion => ({
  id: '0d000000-0000-0000-0000-0000000000s1', kind: 'code', tutorial: 'record-a-passage', title: 'Save does nothing when recording',
  detail: 'Viewers say Save does nothing on the record screen.', madeAt: '2026-10-30T10:00:00Z', editedAt: null, decision: 'accepted',
  decidedAt: '2026-10-30T16:00:00Z', reason: null, issue: null, issueUrl: null, inputs: [input()], ...over
});

describe('issueOf', () => {
  const name = (code: string) => ({ es: 'Spanish', en: 'English' })[code] ?? code;

  it('says what to change, the video, and each input it answers in English with where it is', () => {
    const issue = issueOf(suggestion({
      reason: 'Seen it too',
      inputs: [input(), input({ kind: 'code', ref: 'a'.repeat(40), pr: 272, youtubeId: null, language: null, text: 'Done replaces Save', english: 'The button is called Done now.' }),
        input({ kind: 'note', ref: null, youtubeId: null, language: null, english: null, text: 'Happens on iPhone too.' })]
    }), name);
    expect(issue.title).toBe('Tutorial feedback: Save does nothing when recording');
    expect(issue.description).toContain('Viewers say Save does nothing on the record screen.\n\nVideo: record-a-passage');
    expect(issue.description).toContain('A comment on the Spanish channel, 2026-10-29 (https://www.youtube.com/watch?v=dQw4w9WgXcQ&lc=Ugc-0000001):\n\n> The Save button does nothing.');
    expect(issue.description).toContain('A change merged into main, 2026-10-29 (https://github.com/genesis-ai-dev/langquest-next/pull/272):\n\n> The button is called Done now.');
    expect(issue.description).toContain('A note on the ops dashboard, 2026-10-29:\n\n> Happens on iPhone too.');
    expect(issue.description).toContain('Accepted with: Seen it too');
    expect(issue.description).not.toContain('El botón');
  });

  it('says what Claude found when its change to the video failed, and that an admin asked the agent team to fix it in the app', () => {
    const issue = issueOf(suggestion({
      kind: 'instruction', fix: { state: 'failed', pr: null, at: '2026-11-21T21:25:00Z', run: null, note: 'The capital comes from the app, not the video.' },
      app: { askedAt: '2026-11-21T21:40:00Z', notes: [], fix: null }
    }), name);
    expect(issue.description).toContain('When Claude tried to change the video: The capital comes from the app, not the video.');
    expect(issue.description).toContain('An admin said "Fix it" on the ops dashboard');
    expect(issueOf(suggestion(), name).description).not.toContain('Fix it');
  });

  it('links a comment on no video to YouTube Studio, and a change with no pull request to its commit', () => {
    expect(inputLink({ kind: 'comment', ref: 'Ugc-0000001', youtubeId: null, pr: null })).toBe('https://studio.youtube.com');
    expect(inputLink({ kind: 'code', ref: 'b'.repeat(40), youtubeId: null, pr: null })).toBe(`https://github.com/genesis-ai-dev/langquest-next/commit/${'b'.repeat(40)}`);
    expect(inputLink({ kind: 'note', ref: null, youtubeId: null, pr: null })).toBeNull();
  });
});

describe('tendComments', () => {
  const es = { channelId: CHANNELS.es, language: 'es' as const, branded: null };
  const fr = { channelId: CHANNELS.fr, language: 'fr' as const, branded: null };

  function deps(over: Partial<CommentsDeps> = {}) {
    const marks: string[] = [];
    // Posted yesterday: the job reads back only as far as comments are kept (KEPT_DAYS).
    const yt = youtube({ '': { items: [thread('Ugnew-000001', new Date(Date.now() - 86_400_000).toISOString())] } });
    const d: CommentsDeps = {
      fetcher: yt.fetcher, client: { clientId: 'id', clientSecret: 'secret' },
      channels: async () => [es, fr],
      refreshToken: async (channelId) => (channelId === CHANNELS.es ? '1//es' : null),
      known: async () => new Set(),
      read: async (channel, comments: VideoComment[]) => { marks.push(`read ${channel.language} ${comments.map((c) => c.id).join(',')}`); return comments.length; },
      toFile: async () => [suggestion()],
      file: async (title) => { marks.push(`file ${title}`); return { identifier: 'LAN-170', url: issuePage('LAN-170') }; },
      filed: async (id, identifier) => { marks.push(`filed ${id} ${identifier}`); },
      stopping: () => false,
      ...over
    };
    return { d, marks };
  }

  it('reads each channel and files each accepted code change once', async () => {
    const { d, marks } = deps();
    const report = await tendComments(d, freshReport(), () => 'Spanish');
    expect(marks).toEqual(['read es Ugnew-000001', 'file Tutorial feedback: Save does nothing when recording', 'filed 0d000000-0000-0000-0000-0000000000s1 LAN-170']);
    // French was never connected: the run says so, and the rest goes on.
    expect(report).toEqual({ ...freshReport(), channels: 1, read: 1, filed: 1, firstError: 'youtube_not_connected' });
  });

  it('without a way to file, counts what waits and files nothing', async () => {
    const { d, marks } = deps({ file: null });
    const report = await tendComments(d, freshReport(), () => 'Spanish');
    expect(marks.filter((m) => m.startsWith('file'))).toEqual([]);
    expect(report.unfiled).toBe(1);
  });

  it('stops filing when the database is out of reach, and asks for no more than a run files', async () => {
    let asked = 0;
    const { d } = deps({
      toFile: async (limit) => { asked = limit; return [suggestion(), suggestion({ id: '0d000000-0000-0000-0000-0000000000s2' })]; },
      file: async () => { throw new IssueError('db'); }
    });
    const report = await tendComments(d, freshReport(), () => 'Spanish');
    expect(asked).toBe(FILE_MAX);
    expect(report.fileFailed).toBe(1);
  });

  it('closes the issue of a video problem that people decided against, then marks it closed', async () => {
    const { d, marks } = deps({
      toClose: async () => ['LAN-600'],
      close: async (issue) => { marks.push(`close ${issue}`); },
      closed: async (issue) => { marks.push(`closed ${issue}`); }
    });
    await tendComments(d, freshReport(), () => 'Spanish');
    expect(marks.slice(-2)).toEqual(['close LAN-600', 'closed LAN-600']);
  });

  it('does nothing once it is told to stop', async () => {
    const { d, marks } = deps({ stopping: () => true });
    await tendComments(d, freshReport(), () => 'Spanish');
    expect(marks).toEqual([]);
  });
});
