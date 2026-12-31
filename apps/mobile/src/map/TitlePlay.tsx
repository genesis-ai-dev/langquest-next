// ▶ beside a folder's or lesson's title the team said in its language
// (LAN-48, docs/decisions/2026-12-26-a-team-titles-its-lessons-by-text-or-by-voice.md):
// a language with no writing hears what its map names.
import { unitTitle, unitTitleRecording, type LanguageState } from '@langquest-next/core';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { useClip } from '../audio/useClip';
import { IconBtn } from '../ui/kit';
import { C } from '../ui/theme';

/** Nothing where the team has not said the title. */
export function TitlePlay(props: { ctx: Ctx; state: LanguageState; unitId: string }) {
  const said = unitTitleRecording(props.state, props.unitId);
  return said ? <SaidTitle ctx={props.ctx} hash={said.blobHash} title={unitTitle(props.state, props.unitId)} testID={`title-play-${props.unitId}`} /> : null;
}

function SaidTitle(props: { ctx: Ctx; hash: string; title: string; testID: string }) {
  const clip = useClip(props.ctx.language, [props.hash], { rows: false });
  return (
    <IconBtn testID={props.testID} name={clip.playing ? 'pause' : 'play'} busy={clip.loading} disabled={!clip.available} color={C.primary} bg="transparent"
      label={clip.playing ? t('common.pause') : t('map.titles.play', { title: props.title })} help={t('map.titles.playHelp')} onPress={clip.toggle} />
  );
}
