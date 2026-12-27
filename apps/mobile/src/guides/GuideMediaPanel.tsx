// The guide editor's Media panel: its resources and their pictures, audio and video (guides/GuideEditor.tsx).
import type { Dispatch } from './GuideEditor';
import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { HelpRow } from '../helpMode/helpBadge';
import { Badge, Banner, Card, Chip, ChipRow, Field, HelpInfo, Ico, IconBtn, SectionLabel, SmallBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { failureMessage } from '../diagnostics/report';
import { useStudyFileUri } from '../study/useStudyFileUri';
import { mediaKindLabel } from '../study/studyText';
import { C, radius, space, TINT } from '../ui/theme';
import { untitledResource, type DraftMedia, type DraftResource, type GuideDraft } from './draftModel';
import { canPickFiles, FileProblem, keepPicked, mediaKindFor, pickFile, type PickKind } from './files';

export function MediaPanel(props: { ctx: Ctx; draft: GuideDraft; dispatch: Dispatch }) {
  const { ctx, draft, dispatch } = props;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function add(panel: 'media' | 'map', kind: PickKind, into?: DraftResource) {
    setError('');
    try {
      const file = await pickFile(kind);
      if (!file) return;
      setBusy(true);
      const ref = await keepPicked(file, kind);
      const name = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
      // A new set takes the file's name; a picture added to a set gets its own title.
      const media: Omit<DraftMedia, 'id'> = { kind: mediaKindFor(kind, panel), title: into ? name : '', caption: '', file: ref };
      dispatch(into ? { type: 'addMedia', ref: into.ref, media } : { type: 'addResource', kind: panel, title: name, media });
    } catch (e) {
      setError(e instanceof FileProblem ? e.message : failureMessage('guide media upload', e));
    } finally {
      setBusy(false);
    }
  }
  const remove = (r: DraftResource) => dispatch({ type: 'deleteResource', ref: r.ref }, r.title ? t('guides.editor.removed', { name: r.title }) : t('guides.media.removed'));
  const section = (kind: 'media' | 'map') => draft.resources.filter((r) => r.kind === kind);
  return (
    <View style={{ gap: space.md }}>
      {!canPickFiles ? <Banner icon="globe" title={t('guides.media.onWeb')} body={t('guides.media.onWebBody')} /> : null}
      {error ? <Text style={txt.error}>{error}</Text> : null}
      <SectionLabel label={t('guides.media.picturesAndFilms', { n: section('media').length })} />
      {section('media').map((r) => (
        <HelpRow key={r.ref} of="guide.pictures">
          <ResourceCard ctx={ctx} r={r} dispatch={dispatch} onRemove={() => remove(r)} onAdd={(kind) => void add('media', kind, r)} />
        </HelpRow>
      ))}
      {canPickFiles ? (
        <View style={s.buttons}>
          <SmallBtn label={t('guides.media.addPicture')} icon="camera" help={t('guides.media.addPictureHelp')} onPress={() => void add('media', 'image')} disabled={busy} />
          <SmallBtn label={t('guides.media.addFilm')} icon="video" help={t('guides.media.addFilmHelp')} onPress={() => void add('media', 'video')} disabled={busy} />
        </View>
      ) : null}
      <SectionLabel label={t('guides.media.maps', { n: section('map').length })} />
      {section('map').map((r) => (
        <HelpRow key={r.ref} of="guide.map">
          <ResourceCard ctx={ctx} r={r} dispatch={dispatch} onRemove={() => remove(r)} onAdd={(kind) => void add('map', kind, r)} />
        </HelpRow>
      ))}
      {canPickFiles ? <SmallBtn label={t('guides.media.addMap')} icon="map" help={t('guides.media.addMapHelp')} onPress={() => void add('map', 'image')} disabled={busy} /> : null}
      <Text style={txt.xs}>
        {busy ? t('guides.media.keeping') : t('guides.media.copies', { pixels: formatNumber(500) })}
      </Text>
      <Text style={txt.xs}>{t('guides.media.linkHelp')}</Text>
    </View>
  );
}

function ResourceCard(props: { ctx: Ctx; r: DraftResource; dispatch: Dispatch; onRemove: () => void; onAdd: (kind: PickKind) => void }) {
  const { r, dispatch } = props;
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <HelpInfo label={`#${r.ref}`} detail={t('guides.editor.refHelp')}><Badge label={`#${r.ref}`} tone="brand" /></HelpInfo>
        <Text style={[txt.sm, { flex: 1, fontWeight: '700' }]} numberOfLines={1}>{r.title || untitledResource(r.kind)}</Text>
        <IconBtn name="trash" label={t('guides.editor.remove', { name: r.title || r.ref })} help={t('guides.media.removeHelp')} onPress={props.onRemove} bg="transparent" color={TINT.redText} />
      </View>
      <Field label={t('guides.media.title')} value={r.title} onChangeText={(v) => dispatch({ type: 'updateResource', ref: r.ref, patch: { title: v } })}
        placeholder={r.kind === 'map' ? t('guides.media.mapTitlePlaceholder') : t('guides.media.picturesTitlePlaceholder')} autoCapitalize="sentences"
        help={t('guides.media.titleHelp')} />
      <Field help={t('help.stock.picturesShow')} label={t('guides.media.description')} value={r.description} onChangeText={(v) => dispatch({ type: 'updateResource', ref: r.ref, patch: { description: v } })}
        placeholder={t('guides.media.descriptionPlaceholder')} autoCapitalize="sentences" />
      {r.media.map((m) => <HelpRow key={m.id} of="guide.mediaItem"><MediaItem ctx={props.ctx} r={r} m={m} dispatch={dispatch} /></HelpRow>)}
      {canPickFiles && r.kind === 'media' ? <SmallBtn label={t('guides.media.addAnother')} icon="plus" help={t('guides.media.addAnotherHelp')} onPress={() => props.onAdd('image')} /> : null}
    </Card>
  );
}

function MediaItem(props: { ctx: Ctx; r: DraftResource; m: DraftMedia; dispatch: Dispatch }) {
  const { r, m, dispatch } = props;
  const file = m.file.lowHash ? { hash: m.file.lowHash, format: m.kind === 'video' ? 'mp4' : 'jpg' } : m.file.hash ? { hash: m.file.hash, format: m.file.format ?? 'jpg' } : undefined;
  const { uri } = useStudyFileUri(props.ctx.language.orgId, m.kind === 'video' ? undefined : file, m.file.url);
  const patch = (p: Partial<Omit<DraftMedia, 'id'>>) => dispatch({ type: 'updateMedia', ref: r.ref, id: m.id, patch: p });
  const status = m.kind === 'video' ? (m.file.lowHash ? t('guides.media.filmCopyReady') : t('guides.media.filmNoCopy'))
    : m.file.lowHash ? t('guides.media.pictureCopyReady') : m.file.url ? t('guides.media.pictureFromLink') : t('guides.media.picture');
  return (
    <View style={s.mediaItem}>
      <View style={s.thumb}>
        {uri ? <ThumbImage uri={uri} label={m.title} /> : <Ico name={m.kind === 'video' ? 'video' : m.kind === 'map' ? 'map' : 'camera'} size={28} color={C.faint} />}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Text style={[txt.xs, { flex: 1 }]}>{status}</Text>
          <IconBtn name="close" label={m.title ? t('guides.editor.remove', { name: m.title }) : t('guides.media.removeThisPicture')} help={t('guides.media.removeFromSetHelp')} onPress={() => dispatch({ type: 'deleteMedia', ref: r.ref, id: m.id })} bg="transparent" color={C.muted} />
        </View>
        {r.kind === 'media' && m.kind !== 'video' ? (
          <ChipRow>
            {/* help-each: a photo and an illustration are explained differently */}
            {(['photo', 'illustration'] as const).map((k) => <Chip key={k} label={mediaKindLabel(k)} on={m.kind === k} help={k === 'photo' ? t('guides.media.photoHelp') : t('guides.media.illustrationHelp')} onPress={() => patch({ kind: k })} />)}
          </ChipRow>
        ) : null}
        {r.media.length > 1 ? <Field help={t('help.stock.pictureTitle')} label={t('guides.media.pictureTitle')} value={m.title} onChangeText={(v) => patch({ title: v })} placeholder={t('guides.media.pictureTitlePlaceholder')} autoCapitalize="sentences" /> : null}
        <Field label={t('guides.media.caption')} value={m.caption} onChangeText={(v) => patch({ caption: v })} placeholder={t('guides.media.captionPlaceholder')} autoCapitalize="sentences"
          help={t('guides.media.captionPlaceholder')} />
      </View>
    </View>
  );
}

function ThumbImage(props: { uri: string; label: string }) {
  return <Image source={{ uri: props.uri }} accessibilityLabel={props.label} style={{ width: '100%', height: '100%' }} resizeMode="cover" />;
}

const s = StyleSheet.create({
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  mediaItem: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  thumb: { width: 96, height: 72, borderRadius: radius.md, overflow: 'hidden', backgroundColor: TINT.gray, alignItems: 'center', justifyContent: 'center' }
});
