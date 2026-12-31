import { CommonActions } from '@react-navigation/native';
import { useCallback, useInsertionEffect, useRef } from 'react';
import { Keyboard } from 'react-native';
import { edgeFor, TAB_SCREENS, type ScreenId } from './flow';
import { t } from '../i18n';
import { dispatchMove, navRef, type Nav, type Route } from './nav';
import { reportError } from '../diagnostics/report';
import { alreadyThere } from './repeatTapModel';
import { edgeAllowed, homeScreenFor, type Session } from './session';

/**
 * Moves between screens. Every move follows a declared edge (flow.ts) from
 * the screen it starts on: the top of the stack, or the list in a split's
 * pane (`fromKey`), which moves as if it were on top (panes.ts). Gates are
 * permissions, so a move the session may not make is refused and said.
 */
/** The move as a diagnostics code, `<from>/<to>`, when both are screen ids (fixed tokens); `where` stays one fixed string. */
function moveCode(from: string, to: string): string | undefined {
  const id = /^[a-z0-9_]{1,38}$/;
  return id.test(from) && id.test(to) ? `${from}/${to}` : undefined;
}

export function useNavActions(o: { nav: Nav; session: Session; toast: (message: string) => void; remember: (unitId: string, languageId: string) => void }) {
  const { session, toast, remember } = o;
  // Read as a move is made: these stay the same from one screen to the next, so a move does not redraw the screens that hold them.
  const now = useRef(o.nav);
  useInsertionEffect(() => { now.current = o.nav; });
  const goFrom = useCallback(
    (from: ScreenId, fromKey: string | undefined, to: ScreenId, params?: Record<string, string>) => {
      const nav = now.current;
      const edge = edgeFor(from, to) ?? (edgeFor(from, 'home_hub') && to === homeScreenFor(session) ? edgeFor(from, 'home_hub') : undefined);
      const route: Route = params ? { screen: to, params } : { screen: to };
      if (!edge) {
        if (TAB_SCREENS.includes(to)) return nav.reset(route);
        reportError('flow blocked: no edge', new Error('undeclared transition'), false, moveCode(from, to));
        toast(t('shell.nav.cannotOpenHere'));
        return;
      }
      // Gates are permissions (who MAY act), part of the machine: a screen
      // must not offer an affordance the session cannot take.
      if (!edgeAllowed(edge, session)) {
        // The gate is the edge's own (flow.ts), so the move names it.
        reportError('flow blocked: gate', new Error('gate not met'), false, moveCode(from, to));
        toast(t('shell.nav.noPermission'));
        return;
      }
      // The keyboard goes with the screen it was typed on. Left up, iOS hides it
      // for the next screen and, on the way back, focuses the field again and
      // puts it back up over the tab bar (a map search, a result opened, Back:
      // SYNC-016 on iPhone, where the tap on Me landed on the keyboard).
      Keyboard.dismiss();
      const mode = edge.mode ?? 'push';
      if (fromKey && fromKey !== nav.stack[nav.stack.length - 1]?.key) return nav.fromRoute(fromKey, mode, route);
      switch (mode) {
        case 'push': return nav.push(route);
        case 'replace': return nav.replace(route);
        case 'reset': return nav.reset(route);
        case 'back': return nav.back();
        case 'popTo': return nav.popTo(to, params);
      }
    },
    [session, toast]
  );
  // From the navigator's focused route when it has one: a screen that moves on as soon as it is
  // reached (Done's "Someone else" lands on the record, which opens Ask someone) runs before
  // `nav.current` catches up with the move.
  const go = useCallback((to: ScreenId, params?: Record<string, string>) => {
    const live = navRef.isReady() ? navRef.getCurrentRoute() : undefined;
    // A second tap that lands before the first one's screen slides in asks for the screen on top: it is open already.
    if (alreadyThere(live, to, params)) return;
    return goFrom((live?.name as ScreenId | undefined) ?? now.current.current.screen, undefined, to, params);
  }, [goFrom]);
  const openPassage = useCallback((unitId: string, inLanguage: string, extra?: Record<string, string>) => {
    remember(unitId, inLanguage);
    go('passage_record', { unitId, languageId: inLanguage, ...extra });
  }, [go, remember]);
  const resetNav = o.nav.reset;
  // A task opened from outside the screens (a push, another organization's Inbox row) opens over the home screen, so Back leads home.
  const openTask = useCallback((inLanguage: string, unitId: string) => {
    remember(unitId, inLanguage);
    const params = { unitId, languageId: inLanguage };
    if (navRef.isReady()) dispatchMove(CommonActions.reset({ index: 1, routes: [{ name: homeScreenFor(session) }, { name: 'passage_record', params }] }));
    else resetNav({ screen: 'passage_record', params });
  }, [remember, session, resetNav]);
  return { goFrom, go, openPassage, openTask };
}
