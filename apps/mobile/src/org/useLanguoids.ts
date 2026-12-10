// Searching languoids and naming one (org/languoidPicker.tsx).
import { useEffect, useState } from 'react';
import { languoidHits, linksFromRows, type CodeRow, type LanguoidHit, type LanguoidRow } from './languoidModel';
import { languoidName, languoidsByCode, searchLanguoids } from '../server/languages';
import type { LanguoidRef } from '@langquest-next/core';
import { sameCodes } from '../reference/languageCodesModel';
import { LANGUOID_RESULTS } from './languoidModel';

export interface LanguoidSearch {
  status: 'idle' | 'searching' | 'found' | 'none' | 'unreachable';
  hits: LanguoidHit[];
  /** What was typed, trimmed: bold where it appears in each match. */
  query: string;
  retry: () => void;
  /**
   * Whether a language it lacks can be asked for here ("Not found? Ask to
   * add it", languoidRequestModel.ts): yes in the whole list, no in a list
   * that offers only some languages (Bibles, guides).
   */
  requestable?: boolean;
}

/** Searches the list a moment after someone stops typing; nothing under two letters. */
export function useLanguoidSearch(query: string, enabled = true): LanguoidSearch {
  const q = query.trim();
  const [result, setResult] = useState<Omit<LanguoidSearch, 'retry' | 'query'>>({ status: 'idle', hits: [] });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled || q.length < 2) {
      setResult({ status: 'idle', hits: [] });
      return;
    }
    let live = true;
    // The last matches stay while the next search runs, so the list does not flicker.
    setResult((r) => ({ status: 'searching', hits: r.hits }));
    const unreachable = () => { if (live) setResult({ status: 'unreachable', hits: [] }); };
    const timer = setTimeout(() => {
      searchLanguoids(q, LANGUOID_RESULTS).then(({ data, error }) => {
        if (!live) return;
        if (error) return unreachable();
        const hits = languoidHits((data ?? []) as LanguoidRow[]);
        setResult({ status: hits.length ? 'found' : 'none', hits });
      }, unreachable);
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [q, enabled, attempt]);
  return { ...result, query: q, retry: () => setAttempt((n) => n + 1), requestable: true };
}

/** A languoid's name, read online; null offline or until it comes. */
export function useLanguoidName(id: string | null): string | null {
  const [name, setName] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    languoidName(id).then(({ data }) => {
      if (live && data?.name) setName({ id, name: data.name as string });
    }, () => undefined);
    return () => { live = false; };
  }, [id]);
  return name && name.id === id ? name.name : null;
}

/**
 * The languoid of each code ("swh"), read online once the codes are known;
 * none for a code the list lacks, and none at all offline. A step's
 * language picked from them is linked; picked without, it is linked later.
 */
export function useLanguoidLinks(codes: readonly string[], enabled = true): Record<string, LanguoidRef> {
  const key = [...new Set(codes.map((c) => c.toLowerCase()))].sort().join(',');
  const [links, setLinks] = useState<{ key: string; links: Record<string, LanguoidRef> }>({ key: '', links: {} });
  useEffect(() => {
    if (!enabled || !key) return;
    let live = true;
    const wanted = key.split(',');
    languoidsByCode([...new Set(wanted.flatMap(sameCodes))]).then(({ data, error }) => {
      if (live && !error) setLinks({ key, links: linksFromRows(wanted, (data ?? []) as CodeRow[], sameCodes) });
    }, () => undefined);
    return () => { live = false; };
  }, [key, enabled]);
  return links.key === key ? links.links : {};
}
