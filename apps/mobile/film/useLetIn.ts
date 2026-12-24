// The filming build's stand-in for src/nearby/useLetIn.android.ts (film/README.md): the screen's steps go through the app's
// own `letInReducer`; the new person's phone does what the script says (`window.__film.newPhone`).
import { useEffect, useMemo, useState } from 'react';
import { LET_IN_START, letInCodeMs, letInReducer, letInRoles, type LetInAction, type LetInWhyNot } from '../src/nearby/letInModel';
import type { PassShape } from '../src/nearby/nearbyModel';
import type { LetInHandle } from '../src/nearby/useLetIn';
import type { Ctx } from '../src/shell/ctx';
import { keep, rest } from './kept';
import { useFeature } from './nearbyRoom';
import { CODE, onGiveWifi, onNewPhone, PICTURES } from './newPerson';

const state = keep(LET_IN_START);
const act = (a: LetInAction) => state.set((s) => letInReducer(s, a));

async function show(): Promise<void> {
  act({ t: 'host' });
  await rest(900);
  act({ t: 'showing', uri: CODE, until: Date.now() + letInCodeMs(onGiveWifi.now), onGiveGroup: onGiveWifi.now });
}

/** The new phone scanned the code, and its person typed their name. */
async function newPhoneAsks(name: string): Promise<void> {
  act({ t: 'connected' });
  await rest(900);
  act({ t: 'asked', name, pictures: PICTURES });
}

async function answer(yes: boolean): Promise<void> {
  act({ t: 'answered', yes });
  if (!yes) return;
  const parts = 14;
  for (let i = 1; i <= parts; i++) {
    await rest(260);
    act({ t: 'copy', parts: i, progress: { sent: i, total: parts }, rest: false, files: 0 });
  }
  for (let files = 1; files <= 9; files++) {
    await rest(260);
    act({ t: 'copy', parts, progress: { sent: parts, total: parts }, rest: true, files });
  }
  act({ t: 'ended', why: 'done', guideFilesWent: true });
}

const actions: LetInHandle['actions'] = {
  choose: (roleId) => act({ t: 'role', roleId }), work: (bookId) => act({ t: 'work', bookId }), show: () => { void show(); }, answer: (yes) => { void answer(yes); },
  newCode: () => act({ t: 'new-code' }), askPermissions: () => undefined, openSettings: () => undefined
};
onNewPhone((did, name) => { if (did === 'asks') void newPhoneAsks(name); });

export function useLetIn(ctx: Ctx): LetInHandle {
  const whyNot = useLetInOffered(ctx);
  const now = state.use();
  const org = ctx.org.state;
  const roles = useMemo(() => {
    const offered = Object.entries(org?.roles ?? {}).filter(([, r]) => !r.retired).map(([roleId, r]) => ({ roleId, privileges: r.privileges.value }));
    return letInRoles({ body: { roles: offered } } as unknown as PassShape, org);
  }, [org]);
  const showing = now.stage.t === 'showing' ? now.stage : null;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!showing) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [showing]);
  return {
    whyNot, roles, state: now, code: showing?.uri ?? null, secondsLeft: showing ? Math.max(0, Math.ceil((showing.until - Date.now()) / 1000)) : 0,
    worn: false, permit: null, daysLeft: { days: 88, warn: false }, copyReady: { ok: true }, otherLanguages: [], actions
  };
}

export function useLetInOffered(ctx: Ctx): LetInWhyNot | null {
  return useFeature(ctx, 'nearby_join') ? null : 'no-pass';
}
