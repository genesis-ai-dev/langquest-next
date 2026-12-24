// The film's new person (film/README.md): what their phone does as the phone beside it sees it, and what their own shows.
import { addToStage } from './stage';
import type { NewPhoneDid } from './stageTypes';

export { CODE } from './joinCode';

/** The two pictures both phones show. On real phones they come from the link the two share. */
export const PICTURES: [number, number] = [3, 10];

/** Give the app's Wi-Fi was handed on to Let someone in, so the new phone's LangQuest finds this phone by itself. */
export const onGiveWifi = { now: false };

const heard = new Set<(did: NewPhoneDid, name: string) => void>();
export function onNewPhone(listener: (did: NewPhoneDid, name: string) => void): void { heard.add(listener); }
addToStage({ newPhone: (did, name = '') => heard.forEach((l) => l(did, name)) });
