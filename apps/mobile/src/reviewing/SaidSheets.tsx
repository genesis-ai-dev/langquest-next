// The sheets a review opens for what goes with its verdict: who listened or
// gave it, the details of one that already happened, something said, a
// listener's retelling, who Needs changes goes to, and why a question is set
// aside. All of it is part of the one review (useReviewState.ts).
import { StyleSheet, View } from 'react-native';
import { HelpRow } from '../helpMode/helpBadge';
import { checkName } from '../flows/kindsModel';
import { t } from '../i18n';
import { versionTitle } from '../passage/passageView';
import { VoiceNote } from '../recording/voiceNote';
import type { Ctx } from '../shell/ctx';
import { Field, GhostBtn, Group, Ico, PrimaryBtn, ReasonSheet, Row, Sheet } from '../ui/kit';
import { C, space } from '../ui/theme';
import { cantAnswerReasons, type VoiceAnswer } from './capture';
import { Block, PeopleCounter } from './parts';
import { BigMic } from './reviewVoice';
import type { Reviewing } from './useReviewing';

type Props = { ctx: Ctx; r: Reviewing };

/** A voice note as the review keeps it. One VoiceNote did not describe is m4a (what it records) of unknown length. */
function clipOf(hash: string | null, card?: { durationMs: number; format: 'wav' | 'm4a' }): VoiceAnswer | null {
  return hash ? { hash, durationMs: card?.durationMs ?? 0, format: card?.format ?? 'm4a' } : null;
}

/** The sheet that is open, if one is. */
export function SaidSheets(props: Props) {
  const { ctx, r } = props;
  const { sheet, btHeard, skipFor, setSkipFor, change } = r;
  return (
    <>
      {sheet === 'goesTo' && btHeard ? <GoesToSheet ctx={ctx} r={r} btHeard={btHeard} /> : null}
      {sheet === 'who' ? <WhoSheet ctx={ctx} r={r} /> : null}
      {sheet === 'details' ? <DetailsSheet ctx={ctx} r={r} /> : null}
      {sheet === 'say' ? <SaySheet ctx={ctx} r={r} /> : null}
      {sheet === 'retell' ? <RetellSheet ctx={ctx} r={r} /> : null}
      {r.askChange ? <AskChangeSheet r={r} /> : null}
      <ReasonSheet visible={skipFor !== null} title={t('review.screen.skipTitle')}
        sub={t('review.screen.skipSub')}
        quickReasons={cantAnswerReasons()} confirmLabel={t('review.screen.skipConfirm')}
        footnote={t('review.screen.skipFootnote')}
        onClose={() => setSkipFor(null)}
        onConfirm={({ reason }) => { if (skipFor) change((s) => ({ skipped: { ...s.skipped, [skipFor]: reason } })); setSkipFor(null); }} />
    </>
  );
}

/** Who Needs changes goes to: the translator, or whoever made the back translation it heard. */
function GoesToSheet(props: Props & { btHeard: NonNullable<Reviewing['btHeard']> }) {
  const { ctx, r, btHeard } = props;
  const { v, version, actorId, toBt, setToBt, setSheet } = r;
  return (
    <Sheet visible title={t('review.screen.goesToTitle')} onClose={() => setSheet(null)}>
      <Group>
        {[false, true].map((bt) => {
          const by = bt ? btHeard.by : version.by;
          const on = toBt === bt;
          return (
            <HelpRow key={bt ? 'bt' : 'version'} of="review.goesTo">
              <Row icon={bt ? 'globe' : 'mic'}
                label={by === actorId ? t('checks.you') : ctx.name(by)} sub={bt ? checkName(btHeard.kindId, v.kinds) : versionTitle(version.n)}
                role="radio" selected={on} right={on ? <Ico name="check" size={20} color={C.primary} strokeWidth={3} /> : <View style={{ width: 20 }} />}
                help={bt ? t('review.screen.goesToBtHelp') : t('review.screen.goesToVersionHelp')} last={bt}
                onPress={() => { setToBt(bt); setSheet(null); }} />
            </HelpRow>
          );
        })}
      </Group>
    </Sheet>
  );
}

/** Who listened, or who gave it (LAN-374). */
function WhoSheet(props: Props) {
  const { ctx, r } = props;
  const { logged, group, makes, whoTitle, change, setSheet } = r;
  const { givenBy, people, whoSaid, place } = r.said;
  return (
    <Sheet visible title={whoTitle}
      sub={t('review.screen.whoSheetSub')} onClose={() => setSheet(null)}
      footer={<PrimaryBtn label={t('common.done')} help={t('review.screen.sheetDoneHelp')} onPress={() => setSheet(null)} />}>
      {logged && !group ? (
        <Field help={t('help.stock.typePerson')} value={givenBy} onChangeText={(givenBy) => change({ givenBy })} autoCapitalize="words" placeholder={makes ? t('review.screen.whoMadeIt') : t('review.screen.whoReviewedIt')} />
      ) : <PeopleCounter value={people} onChange={(people) => change({ people })} />}
      {/* Said aloud, it goes with the review as one of its recordings, and where names it (LAN-374). */}
      {makes ? null : <VoiceNote ctx={ctx} label={!logged ? t('review.screen.sayWhoListens') : group ? t('review.screen.sayWhoListened') : t('review.screen.sayWhoReviewed')} hash={whoSaid?.hash ?? null} at={r.noteAt('who')}
        onChange={(h, card) => change({ whoSaid: clipOf(h, card) })} />}
      {/* Already happened keeps where under Add details, with which version. */}
      {logged ? null : <Field value={place} onChangeText={(place) => change({ place })} placeholder={t('review.screen.wherePlaceholder')} help={t('review.screen.whereHelp')} />}
    </Sheet>
  );
}

/** Already happened: where, and a listener's retelling. */
function DetailsSheet(props: Props) {
  const { ctx, r } = props;
  const { makes, change, setSheet } = r;
  const { place, evidence } = r.said;
  return (
    <Sheet visible title={t('review.screen.addDetails')} sub={t('review.screen.detailsSub')} onClose={() => setSheet(null)}
      footer={<PrimaryBtn label={t('common.done')} help={t('review.screen.sheetDoneHelp')} onPress={() => setSheet(null)} />}>
      <Field value={place} onChangeText={(place) => change({ place })} placeholder={t('review.screen.wherePlaceholder')} help={t('review.screen.whereHelp')} />
      {!makes ? (
        <Block label={t('review.screen.evidence')} hint={t('review.screen.evidenceHint')}>
          <VoiceNote ctx={ctx} label={t('review.screen.recordARetelling')} hash={evidence?.hash ?? null} at={r.noteAt('retelling')}
            onChange={(h, card) => change({ evidence: clipOf(h, card) })} />
        </Block>
      ) : null}
    </Sheet>
  );
}

/** Something said about the version, to go with the verdict. */
function SaySheet(props: Props) {
  const { ctx, r } = props;
  const { logged, makes, mine, translator, change, setSheet } = r;
  const { feedback, comment } = r.said;
  return (
    <Sheet visible title={logged ? t('review.screen.whatHappened') : t('review.screen.saySomething')}
      sub={makes ? t('review.screen.saySubMakes') : logged ? t('review.screen.saySubLogged') : mine ? t('review.screen.saySubMine') : t('review.screen.saySub', { name: translator })}
      onClose={() => setSheet(null)} footer={<PrimaryBtn label={t('common.done')} help={t('review.screen.sheetDoneHelp')} onPress={() => setSheet(null)} />}>
      <VoiceNote ctx={ctx} label={logged ? t('review.screen.recordSummary') : t('common.sayIt')} hash={feedback?.hash ?? null} at={r.noteAt('say')}
        onChange={(h, card) => change({ saidForChange: false, feedback: clipOf(h, card) })} />
      <Field help={t('help.stock.typeNote')} value={comment} onChangeText={(text) => change({ saidForChange: false, comment: text })} placeholder={t('common.orTypeIt')} multiline />
    </Sheet>
  );
}

/** Looks good, with words about what should change: send them too, or leave them out. */
function AskChangeSheet(props: { r: Reviewing }) {
  const { busy, save, setAskChange } = props.r;
  return (
    <Sheet visible title={t('review.screen.sendChangeTitle')} sub={t('review.screen.sendChangeSub')} onClose={() => setAskChange(false)}>
      <PrimaryBtn label={t('review.screen.leaveItOut')} help={t('review.screen.leaveItOutHelp')} icon="check" busy={busy} onPress={() => { setAskChange(false); void save('looks_good', { withoutSaid: true }); }} />
      <GhostBtn label={t('review.screen.sendItToo')} help={t('review.screen.sendItTooHelp')} icon="send" onPress={() => { setAskChange(false); void save('looks_good'); }} />
    </Sheet>
  );
}

/** A listener's retelling, recorded on "What should change?". */
function RetellSheet(props: Props) {
  const { ctx, r } = props;
  const { change, setSheet } = r;
  return (
    <Sheet visible title={t('review.screen.recordListenerRetelling')} sub={t('review.screen.retellSub')} onClose={() => setSheet(null)}>
      <View style={styles.retell}>
        <BigMic language={ctx.language} label={t('review.screen.tapRecordRetelling')} size={96} at={r.noteAt('retelling')} onClip={(clip) => { change({ evidence: clip }); setSheet(null); }} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  retell: { paddingVertical: space.lg }
});
