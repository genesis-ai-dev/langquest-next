// What is plugged into the film's phone, and its folder picker (film/README.md). A browser cannot see a memory card, so a
// film's script puts one in and takes it out (`window.__film`, film/stage.ts), and FolderPicker.tsx draws the picker.
import type { Directory, File } from 'expo-file-system';
import type { Plugged } from './stageTypes';

/** Android's name for each, as a folder's address has it. */
const VOLUME: Record<Plugged, string> = { card: '6BFE-131A', stick: '9C33-6BBD' };

export interface PickedFile { name: string; bytes: Uint8Array }
export interface Asked {
  mode: 'folder' | 'files';
  on: Plugged;
  files: readonly PickedFile[];
  answer(found: boolean): void;
}

const plugged = new Set<Plugged>();
let files: PickedFile[] = [];
let asked: Asked | null = null;
const heard = new Set<() => void>();
const tell = () => heard.forEach((l) => l());

export const pluggedIn = (): readonly Plugged[] => [...plugged];
export function plug(what: Plugged, isIn: boolean): void {
  if (isIn) plugged.add(what); else plugged.delete(what);
}
export function putFile(file: PickedFile): void { files = [...files, file]; }

export const askedNow = () => asked;
export function onAsked(listener: () => void): () => void {
  heard.add(listener);
  return () => { heard.delete(listener); };
}

function ask(mode: Asked['mode'], on: Plugged): Promise<boolean> {
  return new Promise((done) => {
    asked = { mode, on, files, answer: (found) => { asked = null; tell(); done(found); } };
    tell();
  });
}

/** Android's folder picker, on the card or stick the app opens it on (`pickerStart` in src/backup/backupModel.ts). */
export async function pickFolderOn(what: 'kept' | 'saved'): Promise<Directory | null> {
  const on = what === 'saved' && plugged.has('stick') ? 'stick' : pluggedIn()[0];
  if (!on || !(await ask('folder', on))) return null;
  return { uri: `content://com.android.externalstorage.documents/tree/${VOLUME[on]}%3ALangQuest` } as Directory;
}

/** Android's file picker: the backups the script put on the stick. */
export async function pickFiles(): Promise<File[]> {
  const on = plugged.has('stick') ? 'stick' : pluggedIn()[0];
  if (!on || !(await ask('files', on))) return [];
  return files as unknown as File[];
}
