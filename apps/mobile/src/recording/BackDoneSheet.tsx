// Done on a back translation (btWorkspace.tsx).
import { checkPeople, type Version } from '@langquest-next/core';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Field, GhostBtn, PrimaryBtn, QuietLinks, SectionLabel, Sheet } from '../ui/kit';
import { txt } from '../ui/textStyles';
import type { PassageView } from '../passage/passageView';
import { checkName } from '../flows/kindsModel';
import { saidLine, type BackPart, type MomentNote } from './backTranslationParts';
import { SavedMark } from '../ui/SavedMark';
import { doCheckButton, lastCheckLine, askButtonLabel } from '../passage/recordModel';
import { AskCheckCard } from '../passage/askParts';
import type { DoneAsk, DoneNext } from './publish';
import { C, radius, space, TINT } from '../ui/theme';
import { VoiceNote } from './voiceNote';
import type { NotePlace } from './notePlace';
import type { SaveStatus } from '../ui/savedModel';
import { capitalize } from './backTranslationText';

/**
 * Done is a real step, so it shows what goes (ADR-028): what is said, what is
 * missing, and a last word; then who listens to it next, asked in the same
 * tap (decision 127). The last word is kept as it is typed.
 */
export function PublishSheet(props: {
  ctx: Ctx; v: PassageView; what: string; of: Version; parts: BackPart[]; notes: MomentNote[]; busy: boolean;
  hash: string | null; spokenTaken: boolean; at: NotePlace; onHash: (h: string | null) => void; extra: string; onExtra: (x: string) => void;
  next: DoneNext | null; saved: SaveStatus;
  onClose: () => void; onPublish: (extra: string, ask: DoneAsk) => void;
}) {
  const { ctx, v } = props;
  const missing = props.parts.filter((x) => x.cards.length === 0).map((x) => x.index + 1);
  const [kindId, setKindId] = useState<string | null>(null);
  const kinds = props.next?.kinds ?? [];
  const next = kinds.find((k) => k.kindId === kindId) ?? kinds[0];
  const nextTarget = next ? props.next?.targets[next.kindId] : undefined;
  const finish = (ask: DoneAsk) => { if (!props.busy) props.onPublish(props.extra, ask); };
  // Nobody else could be asked: Done does the next check now, and asking stays one tap away (decisions.md 178).
  const checkNow = next && !nextTarget && props.next?.selfCheck ? doCheckButton(v.kind(next.kindId), v.kinds) : null;
  // Finishing without asking is a choice as ordinary as asking: a button of its own (LAN-136).
  const askNobody = (
    <GhostBtn label={t('recording.publish.doneAskNobody')} icon="check" disabled={props.busy}
      help={t('backTranslation.doneAskNobodyHelp', { what: props.what })} onPress={() => finish(null)} />
  );
  const footer = next && checkNow ? (
    <View style={{ gap: space.xs }}>
      <PrimaryBtn label={checkNow.label} icon={checkNow.icon} busy={props.busy}
        help={t('backTranslation.checkNowHelp', { what: props.what })} onPress={() => finish({ checkNow: next.kindId })} />
      <QuietLinks items={[
        { label: t('passage.record.actions.askSomeone'), icon: 'people' as const, help: t('passage.page.actionHelp.ask'), onPress: () => finish({ someoneElse: next.kindId }) }
      ]} />
      {askNobody}
    </View>
  ) : next ? (
    <View style={{ gap: space.xs }}>
      <PrimaryBtn label={askButtonLabel({ target: nextTarget, kindId: next.kindId, kinds: v.kinds, name: ctx.name, p: v.p })} icon="send" busy={props.busy}
        help={nextTarget ? t('backTranslation.sendHelp', { what: props.what }) : t('backTranslation.askHelp', { what: props.what })}
        onPress={() => finish(nextTarget ? { kindId: next.kindId, questions: [] } : { someoneElse: next.kindId })} />
      {nextTarget ? <QuietLinks items={[
        { label: t('passage.published.someoneElse'), icon: 'people' as const, help: t('passage.published.someoneElseHelp'), onPress: () => finish({ someoneElse: next.kindId }) }
      ]} /> : null}
      {askNobody}
    </View>
  ) : <PrimaryBtn help={t('help.stock.finishStep')} label={t('backTranslation.finishWhat', { what: props.what })} icon="check" busy={props.busy} onPress={() => finish(null)} />;
  return (
    <Sheet visible title={capitalize(props.what)} sub={t('backTranslation.ofVersion', { n: props.of.n })}
      onClose={props.onClose} action={<SavedMark status={props.saved} help={t('saved.draftHelp')} />} footer={footer}>
      <View style={styles.checks}>
        <Text style={txt.sm}>✓ {saidLine(props.parts)}</Text>
        {missing.length ? (
          <Text style={[txt.sm, { color: TINT.amberText }]}>{t('backTranslation.nothingYet', { count: missing.length, parts: missing.map((n) => formatNumber(n)).join(', ') })}</Text>
        ) : null}
        {props.notes.length ? <Text style={txt.sm}>✓ {t('backTranslation.notesAtMoments', { count: props.notes.length })}</Text> : null}
      </View>
      <Text style={[txt.sm, { fontWeight: '700' }]}>{t('backTranslation.hardToSayBack')} <Text style={[txt.sm, { color: C.muted, fontWeight: '400' }]}>{t('backTranslation.optional')}</Text></Text>
      {props.spokenTaken
        ? <Text style={txt.smMuted}>{t('backTranslation.oneSpokenNote')}</Text>
        : <VoiceNote ctx={ctx} label={t('common.sayIt')} hash={props.hash} at={props.at} onChange={(h) => props.onHash(h)} />}
      <Field help={t('help.stock.typeOwnWords')} value={props.extra} onChangeText={props.onExtra} placeholder={t('backTranslation.typeNoMatch')} multiline />
      {next ? (
        <View style={{ gap: space.sm }}>
          <SectionLabel label={t('recording.publish.nextCheck')} />
          {kinds.map((k) => (
            <HelpRow key={k.kindId} of="ask.check">
              <AskCheckCard ctx={ctx} kindId={k.kindId} name={checkName(k.kindId, v.kinds)} on={k.kindId === next.kindId} radio={kinds.length > 1}
                people={checkPeople(v.state, k.kindId).filter((id) => id !== ctx.session.actorId)} last={lastCheckLine(v.p, k.kindId, ctx.name)} onPress={() => setKindId(k.kindId)} />
            </HelpRow>
          ))}
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  checks: { backgroundColor: C.light, borderRadius: radius.lg, paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.xs }
});
