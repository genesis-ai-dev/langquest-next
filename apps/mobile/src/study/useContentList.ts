// A download's list for some passages (docs/offline-content-plan.md section
// 2): the reference material they have, by type and item, with what is still
// to fetch of each, worked out when the list is shown (study/contentList.ts).
// The same hook serves a book's download sheet, a kept book's list and, with
// no passages, the remembered choice in Sync and offline, which shows the
// types alone.
import { libraryItemView, recommendedFor, type ContentFile } from '@langquest-next/core';
import { useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { noteExpected } from '../diagnostics/report';
import { documentSizes } from '../server/library';
import { ensureIndex, keptAudio } from '../sources/offline';
import { bbKey } from '../sources/offlineModel';
import { bibleBrain, loadKeptIndex, textKept } from '../sources/store';
import { useMyBibles } from '../sources/useMyBibles';
import { hasStudyFile } from './studyFiles';
import { useStudyGuideSet } from './useStudyGuides';
import { t } from '../i18n';
import { requestParts } from './contentList';
import { guideItemName, type BibleBrainKept, type ChosenGuide, type ListAsk, type ListedBible, type ListPart } from './contentListModel';

const NO_UNITS: readonly string[] = [];

/**
 * Another way to work the parts out than asking the server: a teammate's phone, from what this phone keeps of it
 * (nearby/teammateList.native.ts). `key` names it, so the list is worked out again when it changes. `kept`: which
 * chapters from Bible Brain are on this phone.
 */
export interface ListVia { key: string; parts: (ask: Omit<ListAsk, 'get'>, kept: BibleBrainKept) => Promise<ListPart[]> }

/** The list's parts for these passages: null while they are worked out, and while not `shown`. */
export function useContentList(ctx: Ctx, unitIds: readonly string[], shown: boolean, via?: ListVia): ListPart[] | null {
  const { orgId, languageId, state } = ctx.language;
  const org = ctx.org.state;
  const online = ctx.language.online !== false;
  const store = ctx.language.blobs.store;
  const asked = shown ? unitIds : NO_UNITS;
  // Which guide each passage has: the guides themselves are not read, only what offers them.
  const { chosen } = useStudyGuideSet(ctx, asked, { entries: false });
  const mine = useMyBibles(ctx.session.actorId, orgId, languageId).list;
  const [parts, setParts] = useState<{ key: string; parts: ListPart[] } | null>(null);
  const units = asked.join('\n');
  const key = `${via?.key ?? ''}\n${units}`;

  const guides = useMemo(() => {
    const out = new Map<string, ChosenGuide>();
    for (const [unitId, c] of chosen) out.set(unitId, { hash: c.hash, item: c.item, name: guideItemName(org?.library, c.item, t('contentTypes.name.guides')) });
    return out;
  }, [chosen, org?.library]);

  useEffect(() => {
    if (!shown || !state || !units) return;
    let live = true;
    const run = async () => {
      const library = org?.library ?? {};
      const ids = new Set([...recommendedFor(org?.recommendations, state).keys(), ...mine.filter((m) => m.kind === 'library').map((m) => m.itemId)]);
      const bibles: ListedBible[] = [];
      for (const itemId of ids) {
        const it = libraryItemView(library, itemId);
        if (it?.current && !it.archived) bibles.push({ itemId, name: it.name, hash: it.current });
      }
      // A Bible Brain pick: FCBH says whether phones may keep it, and what it has of each testament (the last answer
      // this phone saw).
      for (const m of mine) {
        if (m.kind !== 'biblebrain' || !m.bibleId) continue;
        const bible = await bibleBrain?.keptBible(m.bibleId).catch(() => null);
        bibles.push({
          itemId: m.itemId, name: m.name, biblebrain: true, keep: !!bible?.offline.audio,
          ...(bible ? { text: bible.text, audio: bible.audio, books: bible.books.map((b) => b.book) } : {})
        });
      }
      // A browser keeps no study files (study/studyFiles.ts), so there every file is still to fetch.
      // LangQuest's copy of a publisher's file is named by hash and by address: a phone may hold it under either.
      const have = (f: ContentFile) => (!!f.hash && !!store?.has(f.hash)) || (!!f.url && Platform.OS !== 'web' && hasStudyFile(f.url));
      // A Bible Brain chapter is here once its text was read, or its recording kept (sources/offline.ts).
      await Promise.all([ensureIndex(), loadKeptIndex()]);
      const kept: BibleBrainKept = (type, c) =>
        (type === 'bible-text' ? textKept(c.fileset, c.book, c.chapter) : !!keptAudio(store, bbKey(c.fileset, c.book, c.chapter)));
      const ask = { org, media: ctx.org.media, state, unitIds: units.split('\n'), bibles, guides };
      const found = via ? await via.parts(ask, kept) : await requestParts(ask, { orgId, online, have, sizes: documentSizes, kept, bibleBrain });
      if (live) setParts({ key, parts: found });
    };
    run().catch((e: unknown) => { noteExpected('content list', e); if (live) setParts({ key, parts: [] }); });
    return () => { live = false; };
    // The language's state changes many times a second while it syncs: the list is worked out for the passages
    // asked, and again when what they are offered could have changed (the organization, the picks, the guides).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names the passages, and the state is read when the list is worked out
  }, [shown, key, via, orgId, online, org, ctx.org.media, mine, guides, store, !!state]);

  return shown && parts && parts.key === key ? parts.parts : null;
}
