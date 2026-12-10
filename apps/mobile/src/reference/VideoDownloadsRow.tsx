// Whether the team's phones download videos with the passages they keep
// (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md):
// a row on the language's reference material, for whoever manages it, and a
// sheet of the three choices (Caleb, 2026-12-07): always, never (no switch for
// anyone), or each person chooses on their phone, on until they turn it off.
// Until an admin chooses, it is never (Caleb, 2026-12-09).
import { newCommandId, VIDEO_DOWNLOADS, videoDownloadsOf, type EventSpec, type VideoDownloads } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import { Group, Ico, Row, Sheet } from '../ui/kit';
import { C } from '../ui/theme';

const LABEL: Record<VideoDownloads, () => string> = {
  person: () => t('videoDownloads.person'), always: () => t('videoDownloads.always'), never: () => t('videoDownloads.never')
};
const SUB: Record<VideoDownloads, () => string> = {
  person: () => t('videoDownloads.personSub'), always: () => t('videoDownloads.alwaysSub'), never: () => t('videoDownloads.neverSub')
};

export function VideoDownloadsRow(props: { ctx: Ctx; may: boolean }) {
  const { ctx } = props;
  const now: VideoDownloads = videoDownloadsOf(ctx.language.state);
  const [open, setOpen] = useState(false);
  const choose = async (to: VideoDownloads) => {
    setOpen(false);
    if (to === now) return;
    const spec = { id: newCommandId(ctx.session.actorId, Crypto.randomUUID()), type: 'v1.VideoDownloadsSet', payload: { downloads: to } } as EventSpec;
    await ctx.act([spec], t('videoDownloads.saved', { choice: LABEL[to]() })).catch(() => undefined); // ctx.act has said "Not saved" and why
  };
  return (
    <>
      <HelpRow of="videoDownloads.row">
        <Row testID="video-downloads" icon="video" label={t('videoDownloads.title')} sub={LABEL[now]()} help={t('videoDownloads.help')} last
          {...(props.may ? { onPress: () => setOpen(true) } : {})} />
      </HelpRow>
      <Sheet visible={open} title={t('videoDownloads.title')} onClose={() => setOpen(false)}>
        <Group>
          {VIDEO_DOWNLOADS.map((d, i) => (
            <HelpRow key={d} of="videoDownloads.choice">
              <Row testID={`video-downloads-${d}`} role="radio" selected={d === now} label={LABEL[d]()} sub={SUB[d]()}
                right={d === now ? <Ico name="check" size={20} color={C.primary} /> : undefined}
                last={i === VIDEO_DOWNLOADS.length - 1} onPress={() => void choose(d)} />
            </HelpRow>
          ))}
        </Group>
      </Sheet>
    </>
  );
}
