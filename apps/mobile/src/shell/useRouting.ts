import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { Dimensions } from 'react-native';
import type { ScreenId } from './flow';
import { layoutKind } from '../ui/layout';
import { navRef, type Nav } from './nav';
import { AUTH_SCREENS, GUEST_SCREENS, homeScreenFor, postSignInScreen, type Session } from './session';
import { sectionAtLoad } from '../web/webHistory';
import { useWebHistory } from '../web/useWebHistory';
import { addressSection, leaveLateWelcome, routeOutcome } from './routingModel';
import type { Arrival } from './useOpenOrganization';
import { routeReached } from '../diagnostics/authDiag';
import { useKeepOpenPage } from './useKeepOpenPage';

/**
 * Where a person is sent, as a rule rather than a move. Auth routing is an
 * invariant, not a transition: a signed-in session is never on a pre-auth
 * screen, a signed-out one is only on the screens a guest may see. Checked
 * every render because it is a property of the state, not of an edge; each
 * branch makes its own guard false, so it settles in one extra render.
 *
 * `loaded`: both folds are in, the org synced once (foldsSettled), since
 * postSignInScreen reads the role out of them, and routing early sends an
 * admin to the wrong home, or a new member to no home at all. Rendering
 * does not wait on the log fold: the home screen for this actor is
 * remembered from the last session and routed to at once, and a role change
 * is caught once both folds are in. While the server has not said which team
 * is theirs (`session.teamUnknown`), nothing is in yet: the first wait stays.
 */
export function useRouting(o: {
  nav: Nav; session: Session; loaded: boolean; signedIn: boolean; ready: boolean; actorId: string; orgId: string;
  /** The server lists no organization for this person (useOpenOrganization). */
  noOrganizations: boolean;
  arrival: Arrival | null; openTask: (languageId: string, unitId: string) => void; setLanguage: (languageId: string) => void;
  /** The server said "already welcomed" after routing had shown the welcome (useOnboarding). */
  welcomedLate?: boolean;
}) {
  const { nav, session, signedIn, ready } = o;
  const loaded = o.loaded && !session.teamUnknown;
  // Web: the section the address named when the page loaded (a refresh), if this person may open it (webHistory.ts).
  const urlSection = useRef<ScreenId | null>(sectionAtLoad);
  const takeUrlSection = (): ScreenId | null => {
    const s = urlSection.current;
    urlSection.current = null;
    return addressSection(s, session, layoutKind(Dimensions.get('window').width) !== 'phone');
  };
  useWebHistory(nav.stack, nav.back);
  // The first screen past Sign In, where the app itself put the person, and whether
  // they have left it since: a tab, a push. Back on that screen later is still a move.
  // Before this, the address's section took over from a person who had moved on while
  // the folds loaded, and sent them back to it (LAN-452). The screens this hook itself
  // sends the person to later (the address's section, a new home) are not a move either:
  // only the person's own tab or push is, so the page kept before a restart does not
  // take over from a tab tapped while the app loaded (LAN-518).
  const landedOn = useRef<ScreenId | null>(null);
  const sentTo = useRef(new Set<ScreenId>());
  const movedOn = useRef(false);
  const leftLanding = (screen: ScreenId, depth: number): boolean =>
    depth !== 1 || (screen !== landedOn.current && !sentTo.current.has(screen));
  const send = (screen: ScreenId): void => {
    sentTo.current.add(screen);
    nav.reset({ screen });
  };
  useEffect(() => {
    if (!signedIn) { landedOn.current = null; sentTo.current.clear(); movedOn.current = false; return; }
    if (AUTH_SCREENS.includes(nav.current.screen)) return;
    landedOn.current ??= nav.current.screen;
    if (leftLanding(nav.current.screen, nav.stack.length)) movedOn.current = true;
  });
  // A returning person first lands on their cached home; once the session is
  // in, the section in the address (a refresh) takes over, if they may open it
  // and have not moved on.
  useEffect(() => {
    if (!loaded || !signedIn || !urlSection.current || session.isFirstTime) return;
    if (AUTH_SCREENS.includes(nav.current.screen)) return;
    if (movedOn.current) { urlSection.current = null; return; }
    const s = takeUrlSection();
    if (s && nav.current.screen !== s) send(s);
  });
  const homeKey = `home:${o.actorId}:${o.orgId}`;
  const [cachedHome, setCachedHome] = useState<ScreenId | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const set = (home: ScreenId | null) => { if (live) setCachedHome(home); };
    AsyncStorage.getItem(homeKey).then((v) => set((v as ScreenId | null) ?? null)).catch(() => set(null));
    return () => { live = false; };
  }, [homeKey]);
  useEffect(() => {
    if (!loaded || !signedIn) return;
    const home = homeScreenFor(session);
    if (home !== cachedHome) {
      setCachedHome(home);
      AsyncStorage.setItem(homeKey, home).catch(() => {});
      // A first sync that did not reach the server routed a new member as one with no team ("What brings you
      // here?"); once their membership is in, they are welcomed as any newcomer is, not sent past it (LAN-454).
      if (cachedHome && nav.current.screen === cachedHome) {
        const next = session.isFirstTime ? postSignInScreen(session) : home;
        sentTo.current.add(next);
        nav.reset({ screen: next });
      }
    }
  }, [loaded, signedIn, session, cachedHome, homeKey, nav]);
  // Welcomed on another device, but that answer came after routing: on to the home (LAN-252).
  useEffect(() => {
    if (signedIn && leaveLateWelcome(nav.current.screen, nav.stack.length, session.isFirstTime, !!o.welcomedLate)) {
      send(postSignInScreen(session));
    }
  });
  // `nav.current` follows a reset one render late. This effect runs every render, so
  // a second render before that left a person on Sign In who had just been sent to
  // the section in the address, and sent them to the home instead (WEB-018).
  const sentOnFromAuth = useRef(false);
  // The same lag on signing out reset to Sign In twice, and the second reset mounted
  // a fresh Sign In that dropped what had been typed into the first (AUTH-057, NOORG-004).
  const sentToSignIn = useRef(false);
  useEffect(() => {
    if (!signedIn) {
      sentOnFromAuth.current = false;
      // Not "anything but sign_in": a guest legitimately walks to Create
      // account, Browse public languages, the terms and the invite scanner.
      if (GUEST_SCREENS.includes(nav.current.screen)) sentToSignIn.current = false;
      else if (!sentToSignIn.current) {
        sentToSignIn.current = navRef.isReady();
        nav.reset({ screen: 'sign_in' });
      }
      return;
    }
    sentToSignIn.current = false;
    if (!ready) return;
    if (!AUTH_SCREENS.includes(nav.current.screen)) {
      sentOnFromAuth.current = false;
      // Diagnostics: how long from signing in (or starting) to a first screen, once per sign-in.
      routeReached(routeOutcome(o.orgId, o.noOrganizations));
      return;
    }
    if (loaded) {
      if (sentOnFromAuth.current) return;
      sentOnFromAuth.current = navRef.isReady();
      nav.reset({ screen: (!session.isFirstTime && takeUrlSection()) || postSignInScreen(session) });
    } else if (cachedHome && !session.isFirstTime) nav.reset({ screen: cachedHome });
  });
  // A refresh while the folds load went to the remembered home first; once they
  // are in, the section the address named still wins, if the person has not moved
  // on and may open it (WEB-018). Unknown home (still reading it) is not a move.
  useEffect(() => {
    if (!loaded || !signedIn || !urlSection.current || session.isFirstTime) return;
    if (cachedHome === undefined) return;
    // Still on Sign In: the address section is waiting for the session, not
    // abandoned. Clearing it here sent a sign-in from /settings to My Work (WEB-018).
    if (AUTH_SCREENS.includes(nav.current.screen)) return;
    if (movedOn.current || nav.stack.length !== 1 || nav.current.screen !== cachedHome) { urlSection.current = null; return; }
    const s = takeUrlSection();
    if (s && s !== nav.current.screen) send(s);
  }, [loaded, signedIn, cachedHome]); // eslint-disable-line react-hooks/exhaustive-deps -- runs once loading, sign-in and the home are settled, not on every navigation; nav and the address are read as they are then
  // Back from a restart (a store update, an app update, a crash, the phone turned off): the page
  // that was open, once the person is home (shell/reopen.ts, reopenModel.ts says which pages and how long).
  const reopenLooked = useRef(false);
  const [reopenDone, setReopenDone] = useState(false);
  useEffect(() => {
    if (reopenLooked.current || !loaded || !signedIn || !ready || session.isFirstTime || AUTH_SCREENS.includes(nav.current.screen)) return;
    reopenLooked.current = true;
    // Only here, once: the first visit does not carry it.
    void import('./reopenTake').then((m) => m.takeKeptPage(o.actorId)).catch(() => null).then((routes) => {
      // Moved on already (a tab, a link, a push), while the app loaded or while it read the kept page: that wins.
      const open = navRef.isReady() ? navRef.getRootState()?.routes : undefined;
      const top = open?.[open.length - 1];
      if (routes && top && !movedOn.current && !leftLanding(top.name as ScreenId, open.length)) nav.restore(routes);
      setReopenDone(true);
    });
  });
  // Phones keep the open page from then on, on each move (useKeepOpenPage.ts); not before the look, which would write
  // over it. Signing out forgets it.
  useKeepOpenPage({ looked: reopenDone, signedIn, firstTime: session.isFirstTime, actorId: o.actorId, stack: nav.stack });
  // Opened from another organization's Inbox row or push: its passage, or its language, once this organization is in.
  const arrived = useRef(false);
  useEffect(() => {
    const open = o.arrival;
    if (!open || arrived.current || !loaded || !signedIn || AUTH_SCREENS.includes(nav.current.screen)) return;
    arrived.current = true;
    if (open.unitId) o.openTask(open.languageId, open.unitId);
    else o.setLanguage(open.languageId);
  });
}
