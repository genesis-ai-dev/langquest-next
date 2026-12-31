// The titles of an outline language's folders and lessons in the team's own
// language (LAN-48, docs/decisions/2026-12-26-a-team-titles-its-lessons-by-text-or-by-voice.md):
// each typed, or said, or both, since a language with no writing has only the
// saying. The template's title stays as it was, for the next team
// (`v1.UnitTitleSet`, `v1.UnitTitleRecordingSet`).
import { MAX_TITLE_RECORDING_MS, newCommandId, templateLabel, unitTitleRecording, type EventSpec, type LanguageState } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Field, Group, Header, PrimaryBtn, Row, Screen, SectionLabel, Sheet } from '../ui/kit';
import { useHardwareBack } from '../ui/useHardwareBack';
import { HelpRow } from '../helpMode/helpBadge';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { VoiceNote } from '../recording/voiceNote';
import type { Entry } from './mapModel';
import { mapFolders } from './outlineFolders';
import { TitlePlay } from './TitlePlay';

type Said = { blobHash: string; durationMs: number };

export function TranslateTitles(props: { ctx: Ctx; state: LanguageState; entries: Entry[]; language: string; onBack: () => void }) {
  const { ctx, state, language } = props;
  const [open, setOpen] = useState<string | null>(null);
  useHardwareBack(true, props.onBack);
  const folders = useMemo(() => mapFolders(state, props.entries), [state, props.entries]);
  const ids = useMemo(() => folders.flatMap((f) => [...(f.unitId ? [f.unitId] : []), ...f.entries.map((e) => e.unitId)]), [folders]);
  const own = (id: string) => state.unitTitles?.[id]?.value ?? '';
  const was = (id: string) => templateLabel(state, id) ?? id;
  const said = (id: string) => unitTitleRecording(state, id);
  const done = ids.filter((id) => own(id) || said(id)).length;
  const next = open ? ids[ids.indexOf(open) + 1] ?? null : null;
  const row = (id: string, folder: boolean, last: boolean) => (
    <HelpRow key={id} of="map.titles.row">
      <Row testID={`title-${id}`} icon={folder ? 'folder' : 'media'} label={own(id) || was(id)} sub={own(id) ? was(id) : said(id) ? t('map.titles.said') : t('map.titles.none')}
        help={t('map.titles.rowHelp')} muted={!own(id) && !said(id)} last={last} onPress={() => setOpen(id)} {...(said(id) ? { action: <TitlePlay ctx={ctx} state={state} unitId={id} /> } : {})} />
    </HelpRow>
  );
  return (
    <Screen header={<Header title={t('map.titles.title')} sub={language} onBack={props.onBack} />}>
      <Text style={[txt.sm, { color: C.muted, fontWeight: '600', paddingHorizontal: space.xs }]}>{t('map.titles.count', { done, total: ids.length })}</Text>
      {folders.map((f) => (
        <View key={f.unitId ?? ''} style={{ gap: space.sm }}>
          {f.unitId ? <SectionLabel label={was(f.unitId)} /> : null}
          <Group>
            {f.unitId ? row(f.unitId, true, f.entries.length === 0) : null}
            {f.entries.map((e, i) => row(e.unitId, false, i === f.entries.length - 1))}
          </Group>
        </View>
      ))}
      {open ? (
        <TitleSheet key={open} ctx={ctx} was={was(open)} typed={own(open)} said={said(open)} language={language} onClose={() => setOpen(null)}
          last={!next} save={async (specs) => { await ctx.act(specs, t('map.titles.saved')); setOpen(next); }} unitId={open} />
      ) : null}
    </Screen>
  );
}

/** One title in the team's language, typed, said or both; taking both off leaves the template's. */
function TitleSheet(props: { ctx: Ctx; unitId: string; was: string; typed: string; said: Said | null; language: string; last: boolean; onClose: () => void; save: (specs: EventSpec[]) => Promise<void> }) {
  const { ctx, unitId } = props;
  const [title, setTitle] = useState(props.typed);
  const [said, setSaid] = useState<Said | null>(props.said);
  const [busy, setBusy] = useState(false);
  const typedNew = title.trim() !== props.typed;
  const saidNew = (said?.blobHash ?? '') !== (props.said?.blobHash ?? '');
  const ready = (typedNew || saidNew) && !busy;
  const save = async () => {
    if (!ready) return;
    setBusy(true);
    const specs: EventSpec[] = [
      ...(typedNew ? [{ id: newCommandId(ctx.session.actorId, Crypto.randomUUID()), type: 'v1.UnitTitleSet', payload: { unitId, title: title.trim() } } satisfies EventSpec] : []),
      ...(saidNew ? [{
        id: newCommandId(ctx.session.actorId, Crypto.randomUUID()), type: 'v1.UnitTitleRecordingSet', payload: { unitId, blobHash: said?.blobHash ?? '', durationMs: said?.durationMs ?? 0 }
      } satisfies EventSpec] : [])
    ];
    // What was refused is already said by `act`; the sheet stays, with what was typed and said.
    await props.save(specs).catch(() => setBusy(false));
  };
  return (
    <Sheet visible title={t('map.titles.sheet')} onClose={props.onClose}
      footer={<PrimaryBtn label={props.last ? t('common.save') : t('map.titles.saveNext')} disabled={!ready} busy={busy} help={t('map.titles.saveHelp')} onPress={() => void save()} />}>
      <View style={{ gap: 2 }}>
        <Text style={txt.smMuted}>{t('map.titles.original')}</Text>
        <Text style={[txt.body, { fontWeight: '700' }]}>{props.was}</Text>
      </View>
      <Field label={t('map.titles.inLanguage', { language: props.language })} value={title} onChangeText={setTitle} autoCapitalize="sentences" help={t('map.titles.fieldHelp')} onSubmit={() => void save()} testID="title-field" />
      <VoiceNote ctx={ctx} label={t('map.titles.record')} hash={said?.blobHash ?? null}
        onChange={(hash, card) => setSaid(hash && card ? { blobHash: hash, durationMs: Math.max(1, Math.min(MAX_TITLE_RECORDING_MS, Math.round(card.durationMs))) } : null)} />
    </Sheet>
  );
}
