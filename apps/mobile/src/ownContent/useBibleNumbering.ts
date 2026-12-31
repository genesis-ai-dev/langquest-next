// How the organization's Bible is numbered (docs/own-content.md): in many
// Bibles Psalm 51 starts two verses later, or Joel has four chapters. A
// Bible names its numbering, and the app shows the right verse of it beside
// a Bible with another. Judged as the library's own Bibles are.
import { bibleNumbering, lastVersesOfDoc, type Built, type LastVerses, type Numbering } from '@langquest-next/own-content';
import type { VersificationDoc } from '@langquest-next/core';
import { useEffect, useMemo, useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import { loadDocs } from '../library/docStore';
import type { SharedItem } from '../library/model';

/** The numbering the text shows; `known` is false when it fits none, and English stands in until an admin chooses. `judged` is false while the numberings load. */
export function useBibleNumbering(orgId: string, rows: SharedItem[], built: Built | null, wants: Numbering | undefined, chosen: Numbering | undefined): { code: Numbering; known: boolean; judged: boolean } {
  const [systems, setSystems] = useState<Record<Numbering, LastVerses> | null>(null);
  const any = !!built?.bible.length;
  useEffect(() => {
    if (!any || systems || !rows.length) return;
    let gone = false;
    const own = rows.filter((r) => r.org_id === 'langquest' && r.item_id.startsWith('langquest.versification.'));
    loadDocs(orgId, own.map((r) => r.latest_hash), { deps: false }).then((docs) => {
      if (!gone) setSystems(Object.fromEntries([...docs.values()].flatMap((d) => (d.format === 'versification@1' ? [[(d as VersificationDoc).code, lastVersesOfDoc(d as VersificationDoc)]] : []))) as Record<Numbering, LastVerses>);
    }, (e: unknown) => { noteExpected('own content numbering', e); if (!gone) setSystems({} as Record<Numbering, LastVerses>); });
    return () => { gone = true; };
  }, [any, systems, rows, orgId]);
  const found = useMemo(() => (any && systems && built
    ? bibleNumbering(built.bible.map((b) => ({ format: 'sourceBook@1', book: b.book, chapters: b.chapters, deps: [] })), systems, wants) : null), [any, systems, built, wants]);
  return { code: chosen ?? found ?? 'eng', known: !!chosen || !!found, judged: !!chosen || !!systems };
}
