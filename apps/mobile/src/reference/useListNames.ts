// Names from the language list for codes the app cannot name
// (reference/listNamesModel.ts): read online, a few at once, and kept on the
// phone so they show offline next time. A screen that lists languages calls
// it, so it draws again when the names come.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import { noteExpected } from '../diagnostics/report';
import { addListNames, allListNames, forgetAsked, listNamesVersion, namesFromRows, subscribeListNames, takeWanted, whenWanted, type NameRow } from './listNamesModel';

const KEY = 'languageListNames.v1';
/** Codes in one request, so its address stays short. */
const AT_ONCE = 80;

let started = false;
let timer: ReturnType<typeof setTimeout> | null = null;

async function ask(): Promise<void> {
  timer = null;
  const codes = takeWanted();
  if (!codes.length) return;
  // Loaded when a name is first missing, so the first visit's JavaScript stays small.
  const { languoidNamesByCode } = await import('../server/languages');
  for (let i = 0; i < codes.length; i += AT_ONCE) {
    const part = codes.slice(i, i + AT_ONCE);
    try {
      const { data, error } = await languoidNamesByCode(part);
      if (error) { forgetAsked(part); continue; }
      addListNames(namesFromRows((data ?? []) as NameRow[]));
    } catch {
      // Offline: asked again when a screen next notes a code.
      forgetAsked(part);
    }
  }
  AsyncStorage.setItem(KEY, JSON.stringify(allListNames())).catch((e: unknown) => noteExpected('list names: write', e));
}

function start(): void {
  if (started) return;
  started = true;
  // A short wait gathers the codes one screen notes into one request.
  whenWanted(() => { timer ??= setTimeout(() => void ask(), 50); });
  AsyncStorage.getItem(KEY).then((kept) => {
    if (kept) addListNames(JSON.parse(kept) as Record<string, string>);
  }).catch((e: unknown) => noteExpected('list names: read', e)).finally(() => { timer ??= setTimeout(() => void ask(), 50); });
}

/** Draws again when the language list's names come; starts reading them on first use. */
export function useListNames(): number {
  useEffect(start, []);
  return useSyncExternalStore(subscribeListNames, listNamesVersion, listNamesVersion);
}
