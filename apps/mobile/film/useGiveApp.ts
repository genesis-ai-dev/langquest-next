// The filming build's stand-in for src/nearby/useGiveApp.android.ts (film/README.md): this phone's Wi-Fi and the new phone
// on it are acted; the new phone joins and downloads when the script says so.
import type { Giving, GiveStage } from '../src/nearby/giveAppModel';
import type { LetInWhyNot } from '../src/nearby/letInModel';
import type { GiveAppHandle } from '../src/nearby/useGiveApp';
import { keep, rest } from './kept';
import { onGiveWifi, onNewPhone } from './newPerson';
import { INSTALL_FILE } from './useCarriedApk';

const GIVING: Giving = { ssid: 'DIRECT-7Q-LangQuest', passphrase: 'k7mq42xt', address: '192.168.49.1', port: 8080 };
const stage = keep<GiveStage>({ t: 'ready' });

async function start(): Promise<void> {
  stage.set({ t: 'starting' });
  await rest(1200);
  stage.set({ t: 'join' });
}

async function send(): Promise<void> {
  const total = INSTALL_FILE.size;
  for (let i = 1; i <= 14; i++) {
    stage.set({ t: 'sending', sent: Math.round((total * i) / 14), total });
    await rest(300);
  }
  stage.set({ t: 'sent' });
}

onNewPhone((did) => {
  if (did === 'joins') stage.set((s) => (s.t === 'join' ? { t: 'download' } : s));
  if (did === 'downloads') void send();
});

const actions: GiveAppHandle['actions'] = {
  start: () => { void start(); }, next: () => stage.set({ t: 'download' }), back: () => stage.set({ t: 'join' }), stop: () => stage.set({ t: 'ended', why: 'stopped' }),
  openSettings: () => undefined, share: () => undefined, letIn: () => { onGiveWifi.now = true; stage.set({ t: 'ready' }); }
};

export function useGiveApp(letIn: LetInWhyNot | null): GiveAppHandle {
  return { stage: stage.use(), giving: GIVING, kept: INSTALL_FILE, canGive: true, cannotGive: null, worn: false, canShare: true, shareFailed: false, handsOver: letIn === null, actions };
}
