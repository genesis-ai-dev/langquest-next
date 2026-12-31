// The organization's requests to the LangQuest team (docs/own-content.md):
// sending the files with one, reading where each is, and its messages.
import { crc32, kindOfFile, type GivenFile } from '@langquest-next/own-content';
import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import { currentLanguage } from '../i18n';
import { contentRequests, endRequest, requestWork, sayInRequest, sendRequest, type RequestWork } from '../server/ownContent';
import type { ContentRequest } from './contentRequestModel';
import { requestFile, sendFile } from './requestFiles';

/** How often an open request is read again, so an answer shows without a reload. */
const LOOK_MS = 60_000;
const AT_ONCE = 3;
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** `total` jobs, a few at a time; the first that fails stops the ones not begun. */
async function inTurn(total: number, job: (i: number) => Promise<void>, onDone: (done: number, total: number) => void): Promise<void> {
  let next = 0, done = 0;
  onDone(0, total);
  const some = async () => {
    while (next < total) {
      const i = next++;
      try { await job(i); } catch (e) { next = total; throw e; }
      onDone(++done, total);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, some));
}

export function useContentRequests(orgId: string, watching: boolean) {
  const [requests, setRequests] = useState<ContentRequest[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'offline'>('loading');
  const [sending, setSending] = useState<{ done: number; total: number } | null>(null);
  const [getting, setGetting] = useState<{ done: number; total: number } | null>(null);
  // Kept while the page is open, so sending again after a lost connection sends only what is missing.
  const id = useRef<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await contentRequests(orgId);
    if (error) { noteExpected('content requests', error); setState((s) => (s === 'ready' ? s : 'offline')); return; }
    setRequests((data ?? []) as ContentRequest[]);
    setState('ready');
  }, [orgId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!watching) return;
    const timer = setInterval(() => void load(), LOOK_MS);
    return () => clearInterval(timer);
  }, [watching, load]);

  const keep = (r: ContentRequest) => setRequests((was) => [r, ...was.filter((x) => x.id !== r.id)].sort((a, b) => b.sentAt.localeCompare(a.sentAt)));

  /** Send the files as they are, then the request: LangQuest never sees one with half its files. */
  const send = useCallback(async (given: readonly GivenFile[], what: string, byEmail: boolean): Promise<ContentRequest> => {
    const request = id.current ??= randomUUID();
    const files: { path: string; hash: string }[] = new Array(given.length);
    try {
      await inTurn(given.length, async (i) => {
        const bytes = await given[i]!.read();
        const hash = hex(await crypto.subtle.digest('SHA-256', bytes));
        await sendFile(orgId, request, { hash, crc32: crc32(bytes), bytes });
        files[i] = { path: given[i]!.path, hash };
      }, (done, total) => setSending({ done, total }));
      const { data, error } = await sendRequest(orgId, { id: request, what, files, language: currentLanguage(), byEmail });
      if (error) throw new Error(error.message);
      id.current = null;
      keep(data as ContentRequest);
      return data as ContentRequest;
    } finally {
      setSending(null);
    }
  }, [orgId]);

  const say = useCallback(async (request: string, body: string) => {
    const { data, error } = await sayInRequest(orgId, request, body);
    if (error) throw new Error(error.message);
    keep(data as ContentRequest);
  }, [orgId]);
  const end = useCallback(async (request: string, done: boolean) => {
    const { error } = await endRequest(orgId, request, done);
    if (error) throw new Error(error.message);
    await load();
  }, [orgId, load]);

  /**
   * What LangQuest made: the rules, and the organization's files. All that the preview reads is here before it
   * opens, so one lost on the way is never shown as a broken file; a recording or video comes when it is played.
   */
  const work = useCallback(async (request: string): Promise<{ rules: NonNullable<RequestWork['rules']>; given: GivenFile[] }> => {
    const { data, error } = await requestWork(orgId, request);
    if (error) throw new Error(error.message);
    const w = data as RequestWork | null;
    if (!w?.rules) throw new Error('no rules'); // i18n-ignore: for logs; the page says it failed in its own words
    const given: GivenFile[] = w.files.map((f) => ({ path: f.path, bytes: f.bytes, read: () => requestFile(orgId, request, f.hash) }));
    const now = w.files.flatMap((f, i) => (['recording', 'video'].includes(kindOfFile(f.path)) ? [] : [i]));
    await inTurn(now.length, async (n) => {
      const i = now[n]!;
      // A Blob: the browser may keep it on the disk.
      const blob = new Blob([await given[i]!.read()]);
      given[i] = { ...given[i]!, read: async () => new Uint8Array(await blob.arrayBuffer()) };
    }, (done, total) => setGetting({ done, total })).finally(() => setGetting(null));
    return { rules: w.rules, given };
  }, [orgId]);

  return { requests, state, load, sending, getting, send, say, end, work };
}
export type ContentRequests = ReturnType<typeof useContentRequests>;
