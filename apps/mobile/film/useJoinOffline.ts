// The filming build's stand-in for src/nearby/useJoinOffline.android.ts (film/README.md): the new person's own phone, its
// steps through the app's `joinReducer`. The teammate lets them in when the script says so.
import { useEffect } from 'react';
import { heldJoinCode } from '../src/invites/heldJoinCode';
import { JOIN_START, joinReducer, type JoinAction } from '../src/nearby/joinOfflineModel';
import type { JoinOfflineHandle } from '../src/nearby/useJoinOffline';
import { keep, rest } from './kept';
import { PICTURES } from './newPerson';
import { addToStage } from './stage';

const stage = keep(JOIN_START);
const act = (a: JoinAction) => stage.set((s) => joinReducer(s, a));

async function join(): Promise<void> {
  act({ t: 'start' });
  await rest(1500);
  act({ t: 'asked', pictures: PICTURES });
}

async function letIn(): Promise<void> {
  act({ t: 'granted' });
  const parts = 14;
  for (let i = 1; i <= parts; i++) { await rest(260); act({ t: 'part', parts: i, rest: false, files: 0 }); }
  for (let files = 1; files <= 9; files++) { await rest(260); act({ t: 'part', parts, rest: true, files }); }
  act({ t: 'copied', whole: true, guideFilesCame: true });
}
addToStage({ letIn: () => { void letIn(); } });

const NOTHING = (): void => undefined;
const actions: JoinOfflineHandle['actions'] = { join: () => { void join(); }, again: NOTHING, look: NOTHING, stopLooking: NOTHING, startNow: NOTHING, openSettings: async () => undefined };

export function useJoinOffline(): JoinOfflineHandle {
  const now = stage.use();
  useEffect(() => { act({ t: 'checked', notEmpty: null, code: heldJoinCode() !== null, filling: false }); }, []);
  return { stage: now, pictures: now.t === 'asked' ? now.pictures : null, stale: false, inBuild: true, actions };
}
