// A key word's pictures and videos
// (docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md): the
// built-in field `picture` on the word's page, under its definition. Each
// picture shows whole, a tap opening it to zoom; each video plays where it
// is; its title and its credit are under it. Someone who fills in key words
// puts one on the word from the team's reference material (UBS's pictures, a
// dictionary of videos), found by its title, or, on the web, adds a file of
// the team's own. No demo screen: Caleb asked for it (2026-12-17, 2026-12-18).
// Loaded the first time a word's page shows it (lazyPictures.tsx).
import { ORG_STREAM, type DictionaryPartDoc, type KeyTermView } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { HelpRow } from '../helpMode/helpBadge';
import { GhostBtn, Group, Ico, Row, SearchField, SectionLabel, Sheet, SmallBtn } from '../ui/kit';
import { C, space } from '../ui/theme';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { WordMedia } from '../study/ui';
import { useStudyFileUri } from '../study/useStudyFileUri';
import { studyUri } from '../study/studyFiles';
import { canPickFiles } from '../storage/pickedFile';
import { loadDocs } from '../library/docStore';
import { articleIn } from '../reference/dictionaryModel';
import { filmToPut, findChoices, isOnWord, mediaStream, pictureToPut, type PictureChoice } from './pictureChoicesModel';
import { usePictureChoices } from './usePictureChoices';
import { addOwnMedia, putMedia, takeOffMedia } from './pictureWrites';

/** The word's pictures and videos, and (for someone who fills in key words) the button that adds one. */
export function WordPictures(props: { ctx: Ctx; term: KeyTermView; canEdit: boolean }) {
  const { ctx, term } = props;
  const [open, setOpen] = useState(false);
  const languageId = ctx.language.languageId ?? '';
  if (!term.media.length && !props.canEdit) return null;
  return (
    <>
      <SectionLabel label={t('keyWordFields.builtIn.picture')} />
      {term.media.map((m) => (
        <HelpRow key={m.mediaId} of="keyWordPictures.item">
        <View testID="key-word-picture" style={styles.item}>
          <WordMedia kind={m.kind} title={m.title} url={m.url} file={{ hash: m.hash, format: m.format }} poster={m.poster} seconds={m.seconds}
            orgId={ctx.language.orgId} streamId={mediaStream(m, languageId, ORG_STREAM)} />
          <Text style={[txt.sm, { fontWeight: '700', color: C.dark }]}>{m.title}</Text>
          {m.credit ? <Text style={txt.xs}>{m.credit}</Text> : <Text style={txt.xs}>{t('keyWordPictures.ownCredit', { name: ctx.name(m.actorId) })}</Text>}
        </View>
        </HelpRow>
      ))}
      {props.canEdit ? (
        <GhostBtn label={term.media.length ? t('keyWordPictures.change') : t('keyWordPictures.add')} icon="media"
          help={t('keyWordPictures.addHelp', { word: term.term })} onPress={() => setOpen(true)} />
      ) : null}
      {open ? <PictureSheet ctx={ctx} term={term} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** Put a picture or a video on the word, or take one off: those on it, then a search of the reference material's. */
function PictureSheet(props: { ctx: Ctx; term: KeyTermView; onClose: () => void }) {
  const { ctx, term } = props;
  const choices = usePictureChoices(ctx);
  // The search starts with the word itself: "alabaster jar" finds the alabaster jar.
  const [typed, setTyped] = useState(term.term);
  const [busy, setBusy] = useState(false);
  const found = useMemo(() => findChoices(choices.all, typed), [choices.all, typed]);

  async function run(write: () => Promise<boolean>) {
    if (busy) return;
    setBusy(true);
    await write();
    setBusy(false);
  }

  async function put(c: PictureChoice) {
    if (c.picture) {
      const media = pictureToPut(c);
      if (media) await putMedia(ctx, term.termId, media);
      return;
    }
    if (!c.film) return;
    let part: DictionaryPartDoc | null = null;
    try {
      const got = await loadDocs(ctx.language.orgId, [c.film.part], { deps: false, first: true });
      const doc = got.get(c.film.part);
      part = doc?.format === 'dictionaryPart@1' ? doc : null;
    } catch {
      part = null;
    }
    const media = filmToPut(c, articleIn(part, c.film.wordId));
    if (media) await putMedia(ctx, term.termId, media);
    else ctx.toast(t('keyWordPictures.noFilm', { title: c.title }), 'problem');
  }

  const status = choices.loading ? t('common.loading')
    : choices.none ? t('keyWordPictures.noneInReference')
      : typed.trim() && !found.length ? t('keyWordPictures.noMatch', { typed: typed.trim() }) : '';
  return (
    <Sheet visible title={t('keyWordPictures.sheetTitle', { word: term.term })} sub={t('keyWordPictures.sheetSub')} onClose={props.onClose}>
      {term.media.length ? (
        <>
          <SectionLabel label={t('keyWordPictures.onWord')} />
          <Group>
            {term.media.map((m, i) => (
              <HelpRow key={m.mediaId} of="keyWordPictures.onWord">
              <Row leading={<Thumb ctx={ctx} kind={m.kind} file={{ hash: m.hash, format: m.format }} url={m.url} streamId={mediaStream(m, ctx.language.languageId ?? '', ORG_STREAM)} />}
                label={m.title} last={i === term.media.length - 1}
                right={<SmallBtn label={t('keyWordPictures.remove')} icon="trash" disabled={busy} help={t('keyWordPictures.removeHelp', { title: m.title })}
                  onPress={() => void run(() => takeOffMedia(ctx, term.termId, m))} />} />
              </HelpRow>
            ))}
          </Group>
        </>
      ) : null}

      <SectionLabel label={t('keyWordPictures.find')} />
      <SearchField value={typed} onChangeText={setTyped} placeholder={t('keyWordPictures.findPlaceholder')} testID="key-word-picture-search"
        help={t('keyWordPictures.findHelp')} />
      {status ? <Text style={[txt.sm, styles.status]}>{status}</Text> : null}
      {found.length ? (
        <Group>
          {found.map((c, i) => {
            const on = isOnWord(term.media, c);
            return (
              <HelpRow key={c.key} of="keyWordPictures.found">
              <Row leading={<Thumb ctx={ctx} kind={c.kind} file={c.picture} url={c.picture?.url} streamId={ORG_STREAM} />} label={c.title} sub={c.from} last={i === found.length - 1}
                right={on ? <Text style={[txt.xsStrong, { color: C.green }]}>{t('keyWordPictures.isOn')}</Text>
                  : <SmallBtn label={t('keyWordPictures.put')} icon="plus" disabled={busy} help={t('keyWordPictures.putHelp', { title: c.title, word: term.term })}
                    onPress={() => void run(async () => { await put(c); return true; })} />} />
              </HelpRow>
            );
          })}
        </Group>
      ) : null}

      <SectionLabel label={t('keyWordPictures.own')} />
      {canPickFiles ? (
        <View style={styles.own}>
          <GhostBtn label={t('keyWordPictures.ownPicture')} icon="camera" disabled={busy} help={t('keyWordPictures.ownPictureHelp')}
            onPress={() => void run(() => addOwnMedia(ctx, term.termId, 'picture'))} />
          <GhostBtn label={t('keyWordPictures.ownVideo')} icon="video" disabled={busy} help={t('keyWordPictures.ownVideoHelp')}
            onPress={() => void run(() => addOwnMedia(ctx, term.termId, 'video'))} />
        </View>
      ) : <Text style={[txt.sm, styles.status]}>{t('keyWordPictures.ownOnWeb')}</Text>}
    </Sheet>
  );
}

/** A small picture at the start of a row, so the person sees what they choose; a video's mark for a video. */
function Thumb(props: { ctx: Ctx; kind: 'picture' | 'video'; file?: { hash: string; format: string } | undefined; url?: string | undefined; streamId: string }) {
  const picture = props.kind === 'picture';
  const { uri } = useStudyFileUri(props.ctx.language.orgId, picture ? props.file : undefined, picture ? props.url : undefined, { streamId: props.streamId });
  const shown = uri && uri === props.url ? studyUri(uri) : uri;
  return (
    <View style={styles.thumb}>
      {picture && shown ? <Image source={{ uri: shown }} style={styles.thumbImage} accessibilityIgnoresInvertColors />
        : <Ico name={picture ? 'media' : 'video'} size={22} color={C.primary} />}
    </View>
  );
}

const styles = StyleSheet.create({
  item: { gap: space.xs, marginBottom: space.md },
  status: { color: C.muted, paddingVertical: space.sm },
  own: { gap: space.sm },
  thumb: { width: 56, height: 56, borderRadius: 12, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  thumbImage: { width: 56, height: 56 }
});
