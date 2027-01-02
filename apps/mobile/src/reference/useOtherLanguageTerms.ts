// The key terms of the organization's other languages, for a screen: each
// read by otherLanguageTerms.ts, which says what they are read from.
import { useEffect, useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { noteExpected } from '../diagnostics/report';
import type { LanguageTerms } from '../helps/helpsModel';
import { termsOnPhone } from './otherLanguageTerms';

/**
 * The other languages of the organization this phone holds, each with its
 * key terms; `loading` until every one has been read. Off until `enabled`.
 */
export function useOtherLanguageTerms(ctx: Ctx, enabled: boolean): { loading: boolean; languages: LanguageTerms[] } {
  const orgId = ctx.language.orgId;
  const open = ctx.language.languageId;
  const actorId = ctx.session.actorId;
  // As a string, so the effect runs again only when the list itself changes.
  const others = JSON.stringify(ctx.languages.filter((l) => l.languageId !== open).map((l) => [l.languageId, l.name]));
  const [result, setResult] = useState<{ key: string; languages: LanguageTerms[] } | null>(null);
  const key = `${orgId}|${actorId}|${others}`;
  useEffect(() => {
    if (!enabled || !orgId) return;
    let live = true;
    void (async () => {
      const out: LanguageTerms[] = [];
      for (const [languageId, name] of JSON.parse(others) as [string, string][]) {
        try {
          const got = await termsOnPhone({ orgId, languageId, actorId });
          if (got?.terms.length) out.push({ languageId, name, ...got });
        } catch (e) {
          noteExpected('other language key terms', e);
        }
      }
      if (live) setResult({ key, languages: out });
    })();
    return () => { live = false; };
  }, [enabled, key]); // eslint-disable-line react-hooks/exhaustive-deps -- key names the languages and terms asked: a new list of the same ones does not ask again
  const ready = result?.key === key ? result : null;
  return { loading: enabled && !ready, languages: ready?.languages ?? [] };
}
