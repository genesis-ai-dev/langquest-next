// Runs the pass that takes kept passages' notes, dictionaries and Bible Brain
// text along (helps/helpsAhead.ts): mounted once with the app, beside the
// sources' pass. A pass runs a few seconds after the passages kept, what the
// person includes, the library or the connection change, or documents come
// from a teammate's phone; one at a time.
import { useEffect, useInsertionEffect, useMemo, useRef } from 'react';
import { noteExpected } from '../diagnostics/report';
import { onTeammateDocs } from '../library/docStore';
import type { Session } from '../shell/session';
import { onContentChoice } from '../sync/contentChoice';
import { referenceUnits } from '../sync/offlineModel';
import type { LanguageHandle } from '../sync/useLanguage';
import type { OrgHandle } from '../sync/useOrg';
import { registerLoader } from '../ui/lazyModules';

// The passes load when the first one runs, so a browser's first visit does not carry them; registered so the web
// app fetches them with its other screens before it goes offline (ui/lazyModules.ts).
const loadPass = () => import('./helpsAhead');
const loadPictures = () => import('./helpPicturesPass');
registerLoader(loadPass);
registerLoader(loadPictures);

/** How long after a change a pass runs: kept passages change one after another when a book is kept. */
const PASS_AFTER_MS = 5000;

export function useHelpsAhead(language: LanguageHandle, org: OrgHandle, session: Session): void {
  const latest = useRef({ language, org, session });
  useInsertionEffect(() => { latest.current = { language, org, session }; });
  const soon = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(false);
  const again = useRef(false);
  const run = useRef(() => {
    if (running.current) { again.current = true; return; }
    running.current = true;
    void (async () => {
      try {
        do {
          again.current = false;
          const { language: l, org: o, session: s } = latest.current;
          // A pass that fails is noted and the pictures are still worked out: the list of a kept passage's files is
          // whole only once they are (study/StudyPrefetch.tsx).
          try { if (await (await loadPass()).helpsAheadPass(l, o, s)) again.current = true; } catch (e) { noteExpected('helps ahead', e); }
          // Then the pictures on verses the kept passages take along, from the books now held; offline too.
          await (await loadPictures()).helpPicturesPass(l, o);
        } while (again.current);
      } catch (e) { noteExpected('helps ahead', e); } finally { running.current = false; }
    })();
  });
  const later = useRef(() => {
    if (soon.current) return;
    soon.current = setTimeout(() => { soon.current = null; run.current(); }, PASS_AFTER_MS);
  });
  const { scope: scopeUnits, keptUnits } = language.blobs;
  const scope = useMemo(() => [...referenceUnits({ scope: scopeUnits, keptUnits })].sort().join(','), [scopeUnits, keptUnits]);
  const libraryKey = org.state ? Object.keys(org.state.recommendations ?? {}).length + ':' + Object.keys(org.state.library ?? {}).length : '';
  useEffect(() => { later.current(); }, [scope, libraryKey, org.media, language.online, language.languageId]);
  useEffect(() => onContentChoice(() => later.current()), []);
  // Notes a teammate's phone brought name pictures no pass has worked out yet.
  useEffect(() => onTeammateDocs(() => later.current()), []);
  useEffect(() => () => { if (soon.current) clearTimeout(soon.current); }, []);
}
