// A passage's review links from the server, and closing one (OpenLinks.tsx).
import { useEffect, useState } from 'react';
import { closeReviewLink, linksOfPassage, type PassageLink } from '../server/reviewLinks';

/** `madeId`: the link just made here, so the list is read again with it. */
export function useOpenLinks(of: { orgId: string; languageId: string; unitId: string; madeId: string | null }) {
  const { orgId, languageId, unitId, madeId } = of;
  /** Null until the first answer. */
  const [links, setLinks] = useState<PassageLink[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState(0);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    let live = true;
    void linksOfPassage({ orgId, languageId, unitId }).then((got) => {
      if (!live) return;
      setFailed(got === null);
      if (got) setLinks(got);
    });
    return () => { live = false; };
  }, [orgId, languageId, unitId, madeId, asked]);

  const again = () => setAsked((n) => n + 1);
  /** True once the server closed it. The list is read again either way: someone else may have closed it first. */
  const close = async (id: string): Promise<boolean> => {
    setClosing(true);
    const ok = await closeReviewLink(id);
    setClosing(false);
    if (ok) setLinks((l) => l?.filter((x) => x.id !== id) ?? null);
    again();
    return ok;
  };

  return { links, failed, again, close, closing };
}
