// The passage record's Versions page (decisions.md 83): everything recorded
// for the passage, to work on freely. A person's drafts first, each one to
// hear, edit, publish or delete (with Undo); then the published versions,
// newest first, each to hear, open, or edit into a new draft (a published
// version never changes), and each one sent to a check with Ask for review
// (docs/decisions/2026-12-02-ask-for-review-on-any-version.md). The
// published ones are deleted by whoever published them (LAN-83), or by an
// admin of the language (decisions.md 124, amended 2026-11-13). Deleting
// a draft or a version asks first (ConfirmDelete). A draft part of which
// cannot be heard on this device has its Done dimmed (LAN-317). The footer
// starts a new version from nothing. The record's history follows.
import { newCommandId, canDeleteVersion, commands, draftsBy, type DraftView, type Version } from '@langquest-next/core';
import { deleteVersion } from './deleteVersion';
import { ConfirmDelete } from '../ui/ConfirmDelete';
import * as Crypto from 'expo-crypto';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import type { ScreenId } from '../shell/flow';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';
import { Badge, Header, IconBtn, Ico, PlayGlyph, PrimaryBtn, QuietLinks, Screen, SectionLabel, SmallBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { versionTitle, when, type PassageView } from './passageView';
import { failureMessage } from '../diagnostics/report';
import { cardDurations, sameCards } from '../recording/workspaceModel';
import { mmss, totalMs } from '../recording/model';
import { useClip } from '../audio/useClip';
import { PlayingFill } from '../recording/playingFill';
import { Text } from '../ui/text';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { C, radius, space, target } from '../ui/theme';
import { versionReviewsSummary } from './recordTextModel';
import { deletesAny, draftName, startedFrom } from './versionsModel';
import { useVersesHeld } from './useVerses';
import { unheardOf } from '../audio/clipReachModel';
import { useClipsReach } from '../audio/useClipsReach';

export function VersionsPage(props: {
  ctx: Ctx; v: PassageView; canRecord: boolean;
  /** Ask for review: a check for this version, when asking is this person's to do. */
  onAsk?: (takeId: string) => void;
  /** Only a version's author sends it on (ADR-029), or a lead who hands out work. */
  mayAsk?: (by: string) => boolean;
  go: (to: ScreenId, extra?: Record<string, string>) => void;
  onBack: () => void;
  /** The study, reviews by version and the history, under the versions. */
  history: ReactNode;
  /**
   * Opened from the record's main button with several drafts: the page asks
   * which draft to go on with, a draft opens on a tap, and its newest is the
   * big button; a new version is the quiet way (UI audit, finding 89).
   */
  pick?: boolean;
}) {
  const { ctx, v } = props;
  const { p, state, unitId } = v;
  const me = ctx.session.actorId;
  const mine = draftsBy(p, me);
  const durations = cardDurations(state, unitId);
  const versesHeld = useVersesHeld(ctx, state, unitId);
  // "2 parts · 0:17", and the verses they hold when they have any: "2 parts · 0:17 · Verses 1–2".
  const length = (hashes: readonly string[]) => [t('recording.parts.groupSub', { count: hashes.length, length: mmss(totalMs(hashes.map((h) => durations.get(h)))) }), versesHeld(hashes)].filter(Boolean).join(' · ');
  const saved = (hlc: string) => {
    const w = when(hlc);
    return w === t('time.justNow') ? t('passage.versions.savedJustNow') : t('passage.versions.saved', { when: w });
  };

  // What is being deleted, once its bin is tapped: the sheet asks first.
  const [asking, setAsking] = useState<{ name: string; sub: string; go: () => void } | null>(null);
  const remove = (d: DraftView, name: string) => {
    let specs;
    try {
      specs = commands(state, indexesFor(state)).deleteDraft({ commandId: newCommandId(me, Crypto.randomUUID()), unitId, takeId: d.takeId, actorId: me });
    } catch (e) {
      ctx.toast(t('passage.versions.notDeleted', { reason: failureMessage('versions: delete draft', e) }), 'problem');
      return;
    }
    void ctx.act(specs, t('passage.versions.deleted', { name })).catch(() => { /* ctx.act said what went wrong */ });
  };

  const pick = !!props.pick && props.canRecord && mine.length > 0;
  const newest = mine.reduce<DraftView | undefined>((a, d) => (!a || d.hlc > a.hlc ? d : a), undefined);
  const newVersion = () => props.go('workspace', { fresh: '1' });
  const footer = !props.canRecord ? undefined : pick && newest ? (
    <View style={{ gap: space.xs }}>
      <PrimaryBtn label={t('passage.versions.continueDraft', { name: draftName(mine, newest.rootTakeId) })} icon="mic" help={t('passage.versions.editDraftHelp')}
        onPress={() => props.go('workspace', { draftId: newest.rootTakeId })} />
      <QuietLinks items={[{ label: t('passage.versions.newVersion'), icon: 'plus', help: t('passage.versions.newVersionHelp'), onPress: newVersion }]} />
    </View>
  ) : <PrimaryBtn label={t('passage.versions.newVersion')} icon="plus" help={t('passage.versions.newVersionHelp')} onPress={newVersion} />;

  return (
    <Screen header={<Header title={pick ? t('passage.versions.whichDraft') : t('passage.versions.title')} sub={v.title} onBack={props.onBack} close />}
      footer={footer}>
      {mine.length > 0 ? <SectionLabel label={mine.length > 1 ? t('passage.versions.yourDrafts') : t('passage.versions.yourDraft')} /> : null}
      {mine.map((d) => {
        const name = draftName(mine, d.rootTakeId);
        const from = startedFrom(p.versions, d.basedOnTakeId);
        const unchanged = !!p.latest && sameCards(d.cardHashes, p.latest.cardHashes);
        return (
          <HelpRow key={d.takeId} of="versions.draft">
            <ItemCard ctx={ctx} hashes={d.cardHashes} title={name}
              {...(pick ? { onOpen: () => props.go('workspace', { draftId: d.rootTakeId }), openHelp: t('passage.versions.editDraftHelp') } : {})}
              lines={[from && from !== p.latest?.n ? t('passage.versions.lengthFrom', { length: length(d.cardHashes), version: versionTitle(from) }) : length(d.cardHashes), saved(d.hlc)]}
              action={<IconBtn name="trash" label={t('passage.versions.delete', { name })} help={t('passage.versions.deleteHelp')} bg="transparent" color={C.muted} size={44}
                onPress={() => setAsking({ name, sub: length(d.cardHashes), go: () => remove(d, name) })} />}>
              {props.canRecord ? <SmallBtn label={t('common.edit')} icon="edit" help={t('passage.versions.editDraftHelp')} onPress={() => props.go('workspace', { draftId: d.rootTakeId })} /> : null}
              {props.canRecord ? <DraftDone ctx={ctx} hashes={d.cardHashes} unchanged={unchanged} onPress={() => props.go('workspace', { draftId: d.rootTakeId, publish: '1' })} /> : null}
            </ItemCard>
          </HelpRow>
        );
      })}
      {p.versions.length > 0 ? <SectionLabel label={t('passage.versions.published')} /> : null}
      {[...p.versions].reverse().map((ver) => (
        <HelpRow key={ver.takeId} of="versions.version">
          <VersionCard ctx={ctx} v={v} ver={ver} latest={ver.takeId === p.latest?.takeId} length={length(ver.cardHashes)}
            canRecord={props.canRecord} {...(props.onAsk && (props.mayAsk?.(ver.by) ?? true) ? { onAsk: () => props.onAsk?.(ver.takeId) } : {})}
            {...(props.canRecord && canDeleteVersion(p, ver.takeId, me, deletesAny(ctx.session)) ? { onDelete: () => setAsking({ name: versionTitle(ver.n), sub: length(ver.cardHashes), go: () => deleteVersion(ctx, v, ver) }) } : {})}
            onOpen={() => props.go('version_detail', { takeId: ver.takeId })} onEdit={() => props.go('workspace', { from: ver.takeId })} />
        </HelpRow>
      ))}
      {props.history}
      <ConfirmDelete visible={!!asking} name={asking?.name ?? ''} {...(asking?.sub ? { sub: asking.sub } : {})}
        onClose={() => setAsking(null)} onConfirm={() => { const go = asking?.go; setAsking(null); go?.(); }} />
    </Screen>
  );
}

/**
 * A draft's Done: dimmed while part of the draft cannot be heard on this
 * device, and a tap says so, since the workspace would not send it (LAN-317,
 * docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md).
 */
function DraftDone(props: { ctx: Ctx; hashes: readonly string[]; unchanged: boolean; onPress: () => void }) {
  const unheard = unheardOf(useClipsReach(props.ctx.language, props.hashes));
  return (
    <SmallBtn label={t('common.done')} icon="send" tone="primary" disabled={props.unchanged} dimmed={!!unheard} help={t('passage.versions.doneHelp')}
      onPress={() => (unheard ? props.ctx.toast(t('translate.lockedTitle')) : props.onPress())} />
  );
}

function VersionCard(props: {
  ctx: Ctx; v: PassageView; ver: Version; latest: boolean; length: string; canRecord: boolean;
  onAsk?: () => void; onOpen: () => void; onEdit: () => void; onDelete?: () => void;
}) {
  const { ctx, v, ver } = props;
  const reviews = v.p.reviews.filter((r) => r.versionN === ver.n);
  const title = versionTitle(ver.n);
  return (
    <ItemCard ctx={ctx} hashes={ver.cardHashes} title={title} onOpen={props.onOpen} badge={props.latest ? t('passage.versions.latest') : undefined}
      lines={[`${ctx.name(ver.by)} · ${when(ver.hlc)}`, props.length, ...(reviews.length ? [versionReviewsSummary(reviews, v.kinds)] : [])]}
      trailing={<Ico name="right" size={22} color={C.muted} />}>
      {props.canRecord ? <SmallBtn label={t('common.edit')} icon="edit" help={t('passage.versions.editVersionHelp')} onPress={props.onEdit} /> : null}
      {props.onAsk ? <SmallBtn label={t('passage.versions.askForReview')} icon="send" tone="primary" help={t('passage.versions.askForReviewHelp')} onPress={props.onAsk} /> : null}
      {props.onDelete ? (
        <View style={{ marginLeft: 'auto' }}>
          <IconBtn name="trash" label={t('passage.versions.delete', { name: title })} help={t('passage.versions.deleteVersionHelp')} bg="transparent" color={C.muted} size={44} onPress={props.onDelete} />
        </View>
      ) : null}
    </ItemCard>
  );
}

/** One draft or version: play it, its name and what it holds, then its buttons. */
export function ItemCard(props: {
  ctx: Ctx; hashes: string[]; title: string; lines: string[]; badge?: string | undefined;
  /** Drawn at the end of the name, inside the open button when the card opens: a mark such as the way in, never a button. */
  trailing?: ReactNode;
  /**
   * A button at the end of the name (a draft's delete): beside the open button, not inside it, so a screen
   * reader reaches it rather than reading it as part of Open (LAN-496).
   */
  action?: ReactNode;
  onOpen?: () => void; openHelp?: string; children?: ReactNode;
}) {
  const clip = useClip(props.ctx.language, props.hashes);
  const playLabel = clip.playing ? t('recording.recorder.pausePart', { part: props.title }) : t('recording.player.playTitle', { title: props.title });
  const play = useHelpSpot(playLabel, undefined, clip.toggle);
  const openLabel = t('passage.versions.open', { title: props.title });
  const open = useHelpSpot(openLabel, props.openHelp ?? t('passage.page.openVersionHelp'), props.onOpen);
  const body = (
    <>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { flexShrink: 1 }]}>{props.title}</Text>
        {props.badge ? <Badge label={props.badge} tone="brand" /> : null}
      </View>
      {props.lines.map((l, i) => <Text key={i} style={txt.smMuted}>{l}</Text>)}
    </>
  );
  return (
    <View style={styles.card}>
      {clip.playing || clip.elapsed > 0 ? <PlayingFill at={clip.elapsed} length={clip.total} playing={clip.playing} style={{ borderRadius: radius.lg - 1 }} /> : null}
      <View style={styles.head}>
        <Pressable onPress={play.onPress} disabled={!clip.available} accessibilityRole="button" accessibilityLabel={playLabel}
          style={({ pressed }) => [styles.play, !clip.available && { opacity: 0.4 }, pressed && { opacity: 0.7 }]}>
          <PlayGlyph playing={clip.playing} loading={clip.loading} size={20} color={C.primary} strokeWidth={2.6} fill={C.primary} />
          <HelpBadge spot={play} />
        </Pressable>
        {props.onOpen ? (
          <Pressable onPress={open.onPress} accessibilityRole="button" accessibilityLabel={openLabel}
            style={({ pressed }) => [{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' }, pressed && { opacity: 0.7 }]}>
            <View style={{ flex: 1, minWidth: 0 }}>{body}</View>
            {props.trailing}
            <HelpBadge spot={open} />
          </Pressable>
        ) : (
          <>
            <View style={{ flex: 1, minWidth: 0 }}>{body}</View>
            {props.trailing}
          </>
        )}
        {props.action}
      </View>
      {props.children ? <View style={styles.actions}>{props.children}</View> : null}
      {clip.error ? <Text style={txt.error}>{clip.error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: radius.lg, borderWidth: 1, borderColor: C.border, padding: space.md, gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  play: { width: target.min, height: target.min, borderRadius: target.min / 2, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  title: { fontSize: 18, fontWeight: '800', color: C.dark, flexShrink: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingLeft: target.min + space.md }
});
