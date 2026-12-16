import { edgeFor, type ScreenId } from './flow';

/** The navigator's focused route, as `navRef.getCurrentRoute()` gives it. */
export interface LiveRoute {
  name: string;
  params?: object | undefined;
}

/**
 * Whether a move asks for the screen that is on top already, with the same
 * params, where the flow has no edge from that screen to itself. A dispatch
 * puts the new screen on top at once, but the screen the tap left stays on
 * the glass, and takes taps, until the new one is drawn and slides in: on a
 * slow phone a second tap of "Continue the study" then asks to go from the
 * study to the study (LAN-378). That tap's move is made already, so the
 * shell does nothing, and says nothing. Pure, so it is tested without
 * rendering (test/repeatTapModel.test.ts); useNavActions.ts uses it.
 */
export function alreadyThere(live: LiveRoute | undefined, to: ScreenId, params?: Record<string, string>): boolean {
  if (!live || live.name !== to || edgeFor(to, to)) return false;
  return sameParams((live.params ?? {}) as Record<string, unknown>, params ?? {});
}

function sameParams(a: Record<string, unknown>, b: Record<string, string>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}
