// The pictures and videos the team's reference material has, to put on a key
// word (pictureChoicesModel.ts): the sets of pictures (UBS's) and the
// dictionaries of videos recommended to the language, as useDictionaries.ts
// finds dictionaries. A set of pictures is read whole, book by book, only
// while the sheet that searches it is open (English is about 5 MB).
import { libraryItems, recommendedFor, type HelpBookDoc, type HelpsDoc } from '@langquest-next/core';
import { useMemo } from 'react';
import { useLibrary, useLibraryDocs } from '../library/useLibrary';
import { useDictionaries } from '../helps/useDictionaries';
import type { Ctx } from '../shell/ctx';
import { filmChoicesOf, pictureChoicesOf, type PictureChoice, type PictureSet } from './pictureChoicesModel';

export interface PictureChoices { all: PictureChoice[]; loading: boolean; none: boolean }

export function usePictureChoices(ctx: Ctx): PictureChoices {
  const lib = useLibrary(ctx);
  const offered = recommendedFor(ctx.org.state?.recommendations, ctx.language.state);
  const items = libraryItems(ctx.org.state?.library ?? {}, 'material').filter((it) => it.current && !it.archived && offered.has(it.itemId));
  const sets = useLibraryDocs(lib.orgId, items.map((it) => it.current), { deps: false, first: true });
  const pictureSets = items.flatMap((it) => {
    const doc = sets.get<HelpsDoc>(it.current);
    return doc?.format === 'helps@1' && doc.kind === 'pictures' ? [{ it, doc }] : [];
  });
  const books = useLibraryDocs(lib.orgId, pictureSets.flatMap(({ doc }) => doc.books.map((b) => b.doc)), { deps: false });
  const dicts = useDictionaries(ctx);
  const filmKey = dicts.map((d) => d.itemId).join(',');
  const bookKey = `${pictureSets.map(({ it }) => it.current).join(',')}@${books.revision}`;
  const all = useMemo(() => {
    const read: PictureSet[] = pictureSets.map(({ it, doc }) => ({
      itemId: it.itemId, name: it.name, source: doc.source,
      books: doc.books.flatMap((b) => { const d = books.get<HelpBookDoc>(b.doc); return d?.format === 'helpBook@1' ? [d] : []; })
    }));
    return [...filmChoicesOf(dicts), ...pictureChoicesOf(read)];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the keys name the sets, their books as they arrive, and the dictionaries
  }, [bookKey, filmKey]);
  const loading = sets.pending || books.pending;
  return { all, loading, none: !loading && all.length === 0 };
}
