// The writes of a key word's pictures and videos
// (docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md;
// PictureParts.tsx draws them): put one of the reference material's on the
// word, add one of the team's own (web only: the browser picks the file, it
// goes to the language's files, then the word names it), or take one off.
// Each says what it did in a toast, or "Not saved" and why (keyMarkWrites.ts
// inLanguage). Loaded with PictureParts.tsx, so the web app's first visit
// does not carry it (decision 123).
import { randomUUID } from 'expo-crypto';
import { commands, KEY_TERM_MEDIA_FORMATS, newCommandId, type KeyTermMedia } from '@langquest-next/core';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';
import { getBlobStore } from '../sync/blobs';
import { uploadBlob } from '../server/blobTransport';
import { timedTransfer } from '../diagnostics/diagnostics';
import type { StoredFile } from '../storage/storedFile';
import { bytesOf, formatOfFile, lowCopy, MAX_PICKED_BYTES, pickFile } from '../storage/pickedFile';
import { formatNumber } from '../i18n/format';
import { inLanguage } from './keyMarkWrites';
import { ownToPut, type MediaToPut } from './pictureChoicesModel';

/** The longest side of the copy of a team's own picture, in pixels: shown whole and zoomed, so larger than a guide's. */
const OWN_SIDE = 1200;

const newMediaId = (): string => `m-${randomUUID()}`;

/** Put a picture or a video on the word. */
export function putMedia(ctx: Ctx, termId: string, media: MediaToPut): Promise<boolean> {
  const commandId = newCommandId(ctx.session.actorId, randomUUID());
  const state = ctx.language.state;
  return inLanguage(ctx, 'put key word picture', () => commands(state!, indexesFor(state!)).setKeyTermMedia({ // i18n-ignore: log label
    commandId, termId, media: { ...media, mediaId: newMediaId(), shown: true }
  }), t('keyWordPictures.toast.added', { title: media.title }));
}

/** Take a picture or a video off the word. */
export function takeOffMedia(ctx: Ctx, termId: string, m: KeyTermMedia): Promise<boolean> {
  const commandId = newCommandId(ctx.session.actorId, randomUUID());
  const state = ctx.language.state;
  // Taken off as it was put on: the same file, so the word's history still says what it was.
  const media = { mediaId: m.mediaId, kind: m.kind, hash: m.hash, format: m.format, title: m.title, shown: false };
  return inLanguage(ctx, 'take off key word picture', () => commands(state!, indexesFor(state!)).setKeyTermMedia({ // i18n-ignore: log label
    commandId, termId, media
  }), t('keyWordPictures.toast.removed', { title: m.title }));
}

/**
 * Pick a file of the team's own in the browser, send it to the language's files, then put it on the word.
 * False when the person closed the picker or it could not be sent (a toast says why).
 */
export async function addOwnMedia(ctx: Ctx, termId: string, kind: 'picture' | 'video'): Promise<boolean> {
  const languageId = ctx.language.languageId;
  if (!languageId) return false;
  const file = await pickFile(kind === 'picture' ? 'image' : 'video');
  if (!file) return false;
  let named: StoredFile;
  try {
    named = await keepOwn(file, kind);
    const store = await getBlobStore();
    await timedTransfer('up', { orgId: ctx.language.orgId, streamId: languageId, src: 'lang' }, async (timings) => {
      await uploadBlob(ctx.language.orgId, languageId, named, store, timings);
      return store.sizeOf(named.hash) ?? 0;
    });
  } catch (e) {
    ctx.toast(e instanceof FileProblem ? e.message : t('keyWordPictures.notSent'), 'problem');
    return false;
  }
  return putMedia(ctx, termId, ownToPut(kind, named, file.name));
}

class FileProblem extends Error {}

/**
 * Keep a picked file in the blob store as the word will name it: a picture as a JPEG at most OWN_SIDE on its longest
 * side (one already small and JPEG as it is), a video as it is.
 */
async function keepOwn(file: File, kind: 'picture' | 'video'): Promise<StoredFile> {
  if (file.size > MAX_PICKED_BYTES) {
    throw new FileProblem(t('guides.files.tooBig', { size: formatNumber(Math.round(file.size / 1024 / 1024)), max: formatNumber(MAX_PICKED_BYTES / 1024 / 1024) }));
  }
  const format = formatOfFile(file.type, file.name);
  const fits = format !== null && (KEY_TERM_MEDIA_FORMATS[kind] as readonly string[]).includes(format);
  if (!format || !fits) throw new FileProblem(t('guides.files.cannotKeep', { name: file.name }));
  const store = await getBlobStore();
  if (kind === 'video' || (format === 'jpg' && file.size < 120_000)) return store.ingestBytes(await bytesOf(file), format);
  return store.ingestBytes(await lowCopy(file, OWN_SIDE), 'jpg');
}
