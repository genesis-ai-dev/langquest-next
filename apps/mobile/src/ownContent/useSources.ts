// Content from the organization's own website, app or API (docs/own-content.md):
// looking at an address, getting it a key when it needs one, and choosing
// what to bring in. Reading it all is useOwnContent.ts `bring`.
import { addressOf, look, type SourceList } from '@langquest-next/own-content';
import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import { contentSources, removeSource, saveSource } from '../server/ownContent';
import { keyLink, saveKey, sourceGet } from './sourceFiles';
import { firstChoice, listKey, sameSite, type ContentSource } from './sourceModel';

/** How often a page that waits for a key looks whether it is here. */
const LOOK_MS = 20_000;

export type OnlinePhase = 'address' | 'looking' | 'key' | 'choose';
export type OnlineProblem = 'notAddress' | 'nothing' | 'unreachable' | 'refused' | 'failed';

export function useSources(orgId: string, first: string | null) {
  const [sources, setSources] = useState<ContentSource[]>([]);
  const [typed, setTyped] = useState('');
  const [phase, setPhase] = useState<OnlinePhase>(first ? 'looking' : 'address');
  const [problem, setProblem] = useState<OnlineProblem | null>(null);
  const [source, setSource] = useState<ContentSource | null>(null);
  const [found, setFound] = useState<SourceList[]>([]);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [daily, setDaily] = useState(false);
  const [message, setMessage] = useState<{ link: string; until: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // The look on screen: one begun before it says nothing.
  const looking = useRef(0);

  const load = useCallback(async (): Promise<ContentSource[] | null> => {
    const { data, error } = await contentSources(orgId);
    if (error) { noteExpected('content sources', error); return null; }
    setSources((data ?? []) as ContentSource[]);
    return (data ?? []) as ContentSource[];
  }, [orgId]);

  const save = useCallback(async (s: Pick<ContentSource, 'id' | 'address' | 'lists' | 'daily'>): Promise<ContentSource> => {
    const { data, error } = await saveSource(orgId, s);
    if (error) throw new Error(error.message);
    const kept = data as ContentSource;
    setSources((was) => (was.some((x) => x.id === kept.id) ? was.map((x) => (x.id === kept.id ? kept : x)) : [kept, ...was]));
    setSource(kept);
    return kept;
  }, [orgId]);

  /** Look at an address: one kept before with its key, or another that is kept from now on. */
  const lookAt = useCallback(async (address: string, known: ContentSource | null) => {
    const mine = ++looking.current;
    const now = () => looking.current === mine;
    setTyped(address); setProblem(null); setMessage(null); setPhase('looking');
    try {
      let s = known && sameSite(known.address, address) ? known : { id: randomUUID() as string, address, lists: [], daily: false };
      if (s !== known || s.address !== address) s = await save({ ...s, address });
      else setSource(known);
      const at = await look(sourceGet(orgId, s.id), address);
      if (!now()) return;
      if ('found' in at) {
        setFound(at.found); setChosen(firstChoice(at.found, s.lists)); setDaily(s.daily); setPhase('choose');
      } else if (at.needs === 'key') {
        // The site sent us on to another: the key is that one's.
        if (!sameSite(at.address, s.address)) { await save({ id: randomUUID(), address: at.address, lists: [], daily: false }); if (!now()) return; setTyped(at.address); }
        setPhase('key');
      } else { setProblem('nothing'); setPhase('address'); }
    } catch (e) {
      noteExpected('content address', e);
      if (now()) { setProblem('unreachable'); setPhase('address'); }
    }
  }, [orgId, save]);

  // Opened from the bell: the address that it tells about.
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    void load().then((all) => {
      const s = first ? all?.find((x) => x.id === first) : undefined;
      if (s) void lookAt(s.address, s); else if (first) setPhase('address');
    });
  }, [load, first, lookAt]);

  const start = useCallback((s: ContentSource | null) => {
    looking.current++;
    setProblem(null); setMessage(null); setFound([]);
    if (s) { void lookAt(s.address, s); return; }
    setSource(null); setTyped(''); setPhase('address');
  }, [lookAt]);

  const lookNow = useCallback(() => {
    const address = addressOf(typed);
    if (!address) { setProblem('notAddress'); return; }
    // The address of a site kept before is looked at with its key.
    void lookAt(address, source && sameSite(source.address, address) ? source : sources.find((x) => sameSite(x.address, address)) ?? null);
  }, [typed, source, sources, lookAt]);

  const giveKey = useCallback(async (key: string) => {
    if (!source) return;
    setBusy(true); setProblem(null);
    try {
      const said = await saveKey(orgId, source.id, key);
      if (said === 'saved') await lookAt(source.address, { ...source, hasKey: true }); else setProblem(said);
    } catch (e) { noteExpected('content key', e); setProblem('failed'); } finally { setBusy(false); }
  }, [orgId, source, lookAt]);

  const newLink = useCallback(async () => {
    if (!source) return;
    setBusy(true); setProblem(null);
    try { setMessage(await keyLink(orgId, source.id)); await load(); } catch (e) { noteExpected('content key link', e); setProblem('failed'); } finally { setBusy(false); }
  }, [orgId, source, load]);

  // While somebody else has the key, this page goes on by itself when it is here.
  const waiting = phase === 'key' && !!source && !source.hasKey ? source.id : null;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void load().then((all) => { const s = all?.find((x) => x.id === waiting); if (s?.hasKey) void lookAt(s.address, s); }), LOOK_MS);
    return () => clearInterval(timer);
  }, [waiting, load, lookAt]);

  const toggle = useCallback((l: SourceList) => setChosen((was) => { const k = listKey(l); const next = new Set(was); if (!next.delete(k)) next.add(k); return next; }), []);
  /** Keep what is chosen, for this time and the next. */
  const keep = useCallback(() => source ? save({ ...source, lists: found.filter((l) => chosen.has(listKey(l))), daily }) : Promise.reject(new Error('no source')), [source, found, chosen, daily, save]); // i18n-ignore: for logs
  const forget = useCallback(async (id: string) => { const { error } = await removeSource(orgId, id); if (error) throw new Error(error.message); await load(); }, [orgId, load]);

  return { sources, typed, setTyped, phase, problem, setProblem, source, found, chosen, toggle, daily, setDaily, message, busy, start, lookNow, giveKey, newLink, keep, forget, load };
}
export type Sources = ReturnType<typeof useSources>;
