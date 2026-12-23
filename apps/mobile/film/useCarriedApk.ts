// The filming build's stand-in for src/nearby/useCarriedApk.android.ts (film/README.md): the install file was downloaded
// before the trip, as the video says to.
import { carriedApkNameHere } from '@langquest-next/core';
import type { CarriedApkHandle } from '../src/nearby/useCarriedApk';

/** Named as this build's own file is, or the screens would call it another version's. */
export const INSTALL_FILE = { name: carriedApkNameHere('f11af11a')!, size: 148 * 1024 * 1024 };
const NOTHING = (): void => undefined;
const HERE: CarriedApkHandle = {
  needed: INSTALL_FILE.name, url: 'https://langquest.org/get', handOff: true, opened: INSTALL_FILE.name, stale: false, checked: null, kept: INSTALL_FILE, right: INSTALL_FILE.name,
  canGive: true, cannotGive: null, behind: false, actions: { get: NOTHING, check: NOTHING, take: NOTHING, reread: NOTHING }
};

export function useCarriedApk(): CarriedApkHandle { return HERE; }
