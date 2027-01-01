// A failed request is not the answer "no team" (LAN-656): until the server has said which team is theirs, a person
// has no home to be sent to, and every way home leads to the first wait, never to "Join your team".
import { describe, expect, it } from 'vitest';
import { backAtRoot } from '../src/shell/backModel';
import { awaitingFirstScreen } from '../src/shell/routingModel';
import { deriveSession, homeScreenFor, postSignInScreen } from '../src/shell/session';
import { ORG, roleSession } from './sessions';

const nobody = (answered: boolean, seen = true) => deriveSession('stranger', 'stranger@x', seen, ORG, 'din', false, null, false, answered);

describe('which team is theirs is not known yet', () => {
  it('home is the first wait, not "Join your team"', () => {
    for (const seen of [true, false]) {
      expect(nobody(false, seen).teamUnknown).toBe(true);
      expect(homeScreenFor(nobody(false, seen))).toBe('sign_in');
      expect(postSignInScreen(nobody(false, seen))).toBe('sign_in');
    }
    expect(awaitingFirstScreen(true, homeScreenFor(nobody(false)))).toBe(true);
  });

  it('once the server answered "none", home is "Join your team"', () => {
    expect(nobody(true).teamUnknown).toBe(false);
    expect(homeScreenFor(nobody(true))).toBe('intent_chooser');
  });

  it('a role already on this phone is enough, whatever the server has not said', () => {
    expect(roleSession('translator').teamUnknown).toBe(false);
    expect(homeScreenFor(roleSession('translator'))).toBe('my_work');
  });

  it('a guest has no team to wait for', () => {
    expect(deriveSession('guest', null, false, null, null, false, null, false, false).teamUnknown).toBe(false);
  });

  it("Android's Back goes to the wait, and leaves the app from there or from a remembered Join your team", () => {
    expect(backAtRoot('scan_qr', nobody(false))).toEqual({ leave: false, to: 'sign_in' });
    expect(backAtRoot('sign_in', nobody(false))).toEqual({ leave: true });
    expect(backAtRoot('intent_chooser', nobody(false))).toEqual({ leave: true });
  });
});
