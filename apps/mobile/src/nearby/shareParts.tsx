// Share nearby's parts: its two jobs, the share under way, the cards that wait on the person, the
// teammates, what came across and what waits to be carried (screens/nearby.tsx ShareNearby).
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { installFileRow, joinRows, type ApkStep } from './carriedApkModel';
import { useLetInOffered } from './useLetIn';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatTime } from '../i18n/format';
import { lastFailedWords, lastSharedWords, quietWords, teammateSub } from './carryWords';
import type { QuietLine } from './quietUntilModel';
import { useStartingLook } from './useStartingLook';
import { STARTING_WORDS } from './startingLookModel';
import type { NearbyActions, NearbySessionLine, NearbyView, TeammateState } from './nearbyRunModel';
import type { NearbyCard } from './nearbyCardsModel';
import type { ReadyToCarry } from './readyToCarryModel';
import {
  connectHelp, endedWords, linesShown, permissionWordsOf, phoneWords, RADIO_WORDS, STOP_WORDS, teammateRowsOf, TEAMMATE_WORDS, WHY_NOT_WORDS,
  type NearbyStage
} from './shareNearbyModel';
import type { Ctx } from '../shell/ctx';
import { NearbyCoverNotes } from '../shell/NearbyCoverNotes';
import { Badge, Banner, Card, Group, Ico, Row, SectionLabel, SmallBtn } from '../ui/kit';
import { personLook } from '../ui/people';
import type { usePerson } from '../ui/usePerson';
import { PersonAvatar } from '../ui/UserChip';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space, TINT } from '../ui/theme';

/** One of Share nearby's two jobs: its heading, with a badge beside it where it has one, and a line saying what it is for. */
export function Job(props: { label: string; line: string; badge?: string }) {
  return (
    <View style={{ gap: space.xs }}>
      <SectionLabel label={props.label} action={props.badge ? <Badge label={props.badge} tone="amber" /> : undefined} />
      <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{props.line}</Text>
    </View>
  );
}

/**
 * A new person: joining without internet's rows under their heading, for a person holding a
 * pass for this language while the organization has joining on (docs/nearby-sync-plan.md 14.1, 3;
 * 14.4); hidden otherwise (`joinRows`). They are three steps at three moments, numbered: Download
 * the install file before going offline; Give the app, with the new person; Let someone in, once
 * their app is installed. Offline with the file in hand, the first is no step, since it cannot be
 * done then: a line says the file is ready to give, and the other two are numbered from 1
 * (`installFileRow`, Carl, 2026-11-24). While online, an install file got for an older version says so above
 * them (14.4), and so does a kept copy older than the Worker's file (`keptOutdated`,
 * docs/decisions/2026-11-19-carried-build-refreshed-daily.md, amended 2026-11-25). A run-out
 * pass keeps Let someone in, disabled, saying the phone needs the server again; the row keeps its
 * onPress so help mode can explain it.
 */
export function JoinRows(props: { ctx: Ctx; needed: string | null; apkOld: boolean; apkNewer: boolean; apkStep: ApkStep | null }) {
  const whyNot = useLetInOffered(props.ctx);
  const rows = joinRows(whyNot, props.needed);
  if (rows.letIn === null) return null;
  const file = installFileRow({ shown: rows.installFile, step: props.apkStep, online: props.ctx.language.online });
  // Steps at different moments, so they are numbered where more than one shows; one row alone is
  // not. A file already in hand offline is said, not numbered, and the rest count from 1.
  const before = file === 'step' ? 1 : 0;
  const step = (n: number, label: string) => (file !== null ? t('nearby.step', { n: n + before, label }) : label);
  return (
    <>
      <Job label={t('nearby.newPerson')} line={t('nearby.newPersonLine')} />
      {props.apkOld || props.apkNewer ? (
        <Card>
          <View style={styles.line}>
            <Ico name="warning" size={20} color={TINT.amberText} />
            {/* A kept copy older than the Worker's file may lack fixes the newcomer needs (keptOutdated, Carl 2026-11-19, 2026-11-25). */}
            <Text style={[txt.sm, { flex: 1 }]}>{t(props.apkOld ? 'nearby.installFile.old' : 'nearby.installFile.newer')}</Text>
          </View>
        </Card>
      ) : null}
      <Group>
        {file === 'step' ? (
          <Row icon="download" label={step(0, t('screens.get_install_file'))} sub={t('nearby.installFile.rowSub')}
            help={t('nearby.installFile.rowHelp')} onPress={() => props.ctx.go('get_install_file')} />
        ) : null}
        {/* A statement, not a step: no number and no press, as Sync's Ready for offline says it. */}
        {file === 'ready' ? (
          <Row icon="check" iconColor={TINT.greenText} iconBg={TINT.green} label={t('nearby.installFile.title')} sub={t('nearby.installFile.ready')} />
        ) : null}
        {/* Give the app (14.5): the new phone gets LangQuest over this phone's own Wi-Fi. */}
        {file !== null ? (
          <Row icon="send" label={step(1, t('screens.give_app'))} sub={t('nearby.give.rowSub')} help={t('nearby.give.rowHelp')} onPress={() => props.ctx.go('give_app')} />
        ) : null}
        <Row icon="people" label={step(2, t('screens.let_someone_in'))} sub={rows.letIn === 'expired' ? t('nearby.letIn.why.expired') : t('nearby.letIn.rowSub')}
          help={t('nearby.letIn.rowHelp')} disabled={rows.letIn !== 'ready'} onPress={() => { if (rows.letIn === 'ready') props.ctx.go('let_someone_in'); }} last />
      </Group>
    </>
  );
}

/**
 * A share the person tapped for, under way (shareRun.ts): with whom, that the screen stays on, and the time it ends by
 * at the latest; Stop ends it, and the switch goes back to sharing as it does by itself
 * (docs/decisions/2026-12-08-share-nearby-is-one-switch.md).
 */
export function ShareUnderWay(props: { view: NearbyView; actions: NearbyActions; who: (p: string | null) => string }) {
  const { sharing, teammates } = props.view;
  if (!sharing) return null;
  const named = sharing.keys.length === 1 ? teammates.find((m) => m.key === sharing.keys[0])?.profileId ?? null : null;
  const title = sharing.keys.length === 1 ? t('nearby.share.title', { name: props.who(named) }) : t('nearby.share.titleAll');
  return (
    <Card>
      <View style={styles.line}>
        <ActivityIndicator color={C.primary} />
        <Text style={[txt.body, { flex: 1, fontWeight: '700' }]}>{title}</Text>
      </View>
      <Text style={txt.smMuted}>{t('nearby.share.line', { time: formatTime(sharing.until) })}</Text>
      <View style={styles.cardButtons}>
        <SmallBtn label={t('nearby.share.stop')} help={t('nearby.share.stopHelp')} onPress={props.actions.stopShare} testID="nearby-share-stop" />
      </View>
    </Card>
  );
}

/**
 * The cards that wait on the person (`cardsOf`, docs/decisions/2026-12-08-share-nearby-is-one-switch.md), at the top
 * where the header's "needs you" sends them: recordings only a faster connection can carry, and, with two or more
 * teammates here whom the switch stops taking, one card for everyone. A single teammate's Keep sharing is on their row
 * under Teammates, beside the line saying when it stops; Connect is on "A teammate may be nearby".
 */
export function Cards(props: { cards: readonly NearbyCard[]; actions: NearbyActions; who: (p: string | null) => string }) {
  const shown = props.cards.filter((c) => c.t === 'recordings' || c.t === 'all');
  if (shown.length === 0) return null;
  return (
    <>
      {shown.map((c) => {
        if (c.t === 'all') {
          return (
            <HelpRow key="all" of="nearby.card">
              <Card testID="nearby-card-all">
                <View style={styles.line}>
                  <Ico name="clock" size={20} color={TINT.amberText} />
                  <Text style={[txt.body, { flex: 1, fontWeight: '700' }]}>{t('nearby.cards.all')}</Text>
                </View>
                <Text style={txt.smMuted}>{t('nearby.cards.allLine')}</Text>
                <View style={styles.cardButtons}>
                  <SmallBtn label={t('nearby.cards.keepAll')} help={t('nearby.cards.keepAllHelp')} tone="primary" onPress={() => props.actions.share(c)} />
                </View>
              </Card>
            </HelpRow>
          );
        }
        if (c.t !== 'recordings') return null;
        const name = props.who(c.profileId);
        const line = c.who === 'here' ? t('nearby.cards.recordingsHere', { name }) : c.who === 'there' ? t('nearby.cards.recordingsThere', { name })
          : c.who === 'wifi' ? t('nearby.cards.recordingsWifi') : t('nearby.cards.recordingsSettings');
        return (
          <HelpRow key={`r-${c.key}`} of="nearby.card">
            <Card testID="nearby-card-recordings">
              <View style={styles.line}>
                <Ico name="mic" size={20} color={TINT.amberText} />
                <Text style={[txt.body, { flex: 1, fontWeight: '700' }]}>{t('nearby.cards.recordings', { name, n: c.count })}</Text>
              </View>
              <Text style={txt.smMuted}>{line}</Text>
              {c.who === 'there' ? null : (
                <View style={styles.cardButtons}>
                  {c.who === 'settings'
                    ? <SmallBtn label={t('nearby.permission.openSettings')} help={t('nearby.cards.settingsHelp')} onPress={() => props.actions.share(c)} />
                    : <SmallBtn label={t('nearby.cards.shareRecordings')} help={t('nearby.cards.shareRecordingsHelp')} tone="primary" onPress={() => props.actions.share(c)} />}
                </View>
              )}
            </Card>
          </HelpRow>
        );
      })}
    </>
  );
}

/** What stands between the person and their teammates now, or how sharing goes. */
export function StageCard(props: { stage: NearbyStage; view: NearbyView; actions: NearbyActions; who: (p: string | null) => string }) {
  const { stage, view } = props;
  // A spinner is for a wait that ends (docs/decisions/2026-12-08-a-spinner-is-for-a-wait-that-ends.md): "Starting…" that
  // lasts past a whole start says so, and looking for teammates, which lasts as long as the switch is on, does not spin.
  const startingLook = useStartingLook(stage.t === 'starting');
  switch (stage.t) {
    case 'unavailable':
      return (
        <Card>
          <View style={styles.line} accessible accessibilityLabel={t(WHY_NOT_WORDS[stage.why])}>
            {stage.why === 'loading' ? <ActivityIndicator color={C.primary} /> : <Ico name="info" size={22} color={C.muted} />}
            <Text style={[txt.body, { flex: 1 }]}>{t(WHY_NOT_WORDS[stage.why])}</Text>
          </View>
        </Card>
      );
    case 'cover': {
      const general = stage.stopped ? STOP_WORDS[stage.stopped] : null;
      return <NearbyCoverNotes view={view} actions={props.actions} stopLine={general ? t(general) : null} />;
    }
    case 'off':
      return <Banner icon="info" title={t('nearby.switch.offTitle')} body={t('nearby.switch.offLine')} />;
    case 'online':
      return <Banner icon="info" title={t('nearby.switch.onlineTitle')} body={t('nearby.switch.onlineLine')} />;
    case 'radios':
      return (
        <Card>
          <Text style={[txt.body, { fontWeight: '700' }]}>{t('nearby.radios.title')}</Text>
          {stage.off.map((r) => (
            <View key={r} style={styles.line}>
              <Ico name="warning" size={20} color={TINT.amberText} />
              <Text style={[txt.body, { flex: 1 }]}>{t(RADIO_WORDS[r])}</Text>
            </View>
          ))}
        </Card>
      );
    case 'permission':
      return <Banner icon="info" title={t(permissionWordsOf(view.worn)[stage.reason])} />;
    case 'settings':
      return <Banner icon="lock" tone="amber" title={t(phoneWords(view).settings)} />;
    case 'stopped': {
      const words = STOP_WORDS[stage.why];
      return (
        <Card>
          {words ? <Text style={[txt.body, { fontWeight: '700' }]}>{t(words)}</Text> : null}
          <Text style={txt.smMuted}>{t('nearby.stopped.lookAgainLine')}</Text>
        </Card>
      );
    }
    case 'running': {
      const current = view.current;
      const sharingWith = current ? view.teammates.find((m) => m.tag === current.tag)?.profileId ?? null : null;
      return (
        <Card>
          {stage.level ? <Banner icon="check" tone="green" title={t('nearby.upToDate')} body={t('nearby.upToDateLine')} /> : null}
          {current ? (
            <View style={{ gap: space.xs }}>
              <View style={styles.line}>
                <ActivityIndicator color={C.primary} />
                <Text style={[txt.body, { flex: 1, fontWeight: '700' }]}>{t('nearby.sharingWith', { name: props.who(sharingWith) })}</Text>
              </View>
              <Counts eventsIn={current.eventsIn} eventsOut={current.eventsOut} filesIn={current.filesIn} filesOut={current.filesOut} guideFilesIn={current.guideFilesIn}
                docsIn={current.docsIn} />
            </View>
          ) : stage.level ? null : (
            <View style={styles.line}>
              <Ico name="nearby" size={22} color={C.primary} />
              <Text style={[txt.body, { flex: 1 }]}>{t('nearby.looking')}</Text>
            </View>
          )}
          {view.findError ? <Text style={[txt.sm, { color: TINT.amberText }]}>{t('nearby.findError', { code: view.findError })}</Text> : null}
        </Card>
      );
    }
    case 'starting':
      return (
        <Card>
          <View style={styles.line}>
            {startingLook === 'starting' ? <ActivityIndicator color={C.primary} /> : <Ico name="clock" size={22} color={TINT.amberText} />}
            <Text style={[txt.body, { flex: 1 }]}>{t(STARTING_WORDS[startingLook])}</Text>
          </View>
        </Card>
      );
  }
}

/**
 * Lines that hold whatever the state: this app too old to share, a clock out by minutes, a newer
 * app needed, a stamp far ahead (5.4).
 */
export function Warnings(props: { ctx: Ctx; view: NearbyView }) {
  const { view, ctx } = props;
  const lines = [
    ctx.language.tooOld ? t('nearby.tooOld') : null,
    // A person let in offline whose copy is short or lost takes one here, from the next teammate it meets (review items 6, 26).
    view.copyNeed === 'lost' ? t('nearby.copy.lost') : view.copyNeed !== null ? t('nearby.copy.short') : null,
    view.newerAppNeeded ? t(phoneWords(view).newerApp) : null,
    // Another version could not read a teammate's copy: warned before the line above sends anyone for an install file.
    view.newerAppNeeded && view.copyHeld ? t('nearby.copy.keepVersion') : null,
    view.clockOff ? t('nearby.clockOff') : null,
    ...view.farAhead.map((f) => t('nearby.farAhead', { name: ctx.name(f.actorId) }))
  ].filter((l): l is string => l !== null);
  if (lines.length === 0) return null;
  return (
    <Card>
      {lines.map((l) => (
        <View key={l} style={styles.line}>
          <Ico name="warning" size={20} color={TINT.amberText} />
          <Text style={[txt.sm, { flex: 1 }]}>{l}</Text>
        </View>
      ))}
    </Card>
  );
}

/**
 * Teammates (docs/decisions/2026-11-30-teammates-on-share-nearby.md): one list of every teammate,
 * where Sync and offline had a fold of its own and Ready to carry its own rows. Those heard this
 * run come first, with how it stands with them on a badge ("Sharing now", "Up to date"). Every row
 * says when this phone last finished sharing with them, or "unknown" with nothing in 14 days, and an
 * amber line when a later try did not finish (`nearbyLast`,
 * docs/decisions/2026-11-30-a-phone-keeps-its-last-session-with-each-teammate.md); under it, what
 * this phone holds of their work (`teammateSub`) and, offline where this phone shares while
 * LangQuest is open, until when (15.8), with Keep sharing while they are here and it stops soon
 * or has (15.24). A phone with a cover keeps no sessions, so its rows say only what it holds.
 * "A teammate may be nearby" keeps its Connect.
 */
export function Teammates(props: {
  view: NearbyView; actions: NearbyActions; who: (p: string | null) => string; look: ReturnType<typeof usePerson>; quiet: ReadonlyMap<string, QuietLine> | null;
  /** The cards: a teammate here whom the switch stops taking has Keep sharing on their row. */
  keeps: readonly NearbyCard[];
}) {
  const { view, actions, quiet } = props;
  const keepOf = (profileId: string | null) => (profileId ? props.keeps.find((c): c is Extract<NearbyCard, { t: 'keep' }> => c.t === 'keep' && c.profileId === profileId) : undefined);
  const rows = teammateRowsOf(view.teammates, view.whyNot === null ? view.carry.teammates : [], view.tapCoversAll);
  if (rows.length === 0) return null;
  const today = new Date().setHours(0, 0, 0, 0);
  return (
    <>
      <SectionLabel label={t('nearby.carry.teamTitle')} />
      <Group>
        {rows.map((r, i) => {
          const isLast = i === rows.length - 1;
          const avatar = <PersonAvatar look={r.profileId ? props.look(r.profileId) : personLook(r.tag ?? r.key)} size={40} />;
          if (r.state === 'maybe') {
            const tag = r.tag;
            const words = t(TEAMMATE_WORDS.maybe);
            return (
              <HelpRow key={r.key} of="nearby.teammate">
                <Row label={words} accessibilityLabel={words} leading={avatar} last={isLast}
                  right={<SmallBtn label={t('nearby.connect')} help={t(connectHelp(view))} onPress={() => { if (tag !== null) actions.tap(tag); }} />} />
              </HelpRow>
            );
          }
          const name = props.who(r.profileId);
          const held = r.held ? teammateSub(r.held) : undefined;
          // When this phone last finished a session with them, read with none older than 14 days (`lastSessionsOf`); a phone
          // with a cover keeps none, and says nothing of it.
          const kept = r.profileId ? view.last.get(r.profileId) : undefined;
          const last = r.profileId && !view.worn ? { okAt: kept?.okAt ?? null, failedAt: kept?.failedAt ?? null } : null;
          // "Did not finish. It will try again." is too long for a badge: it is a line under the row instead, and so is a
          // session cut once the work had gone across, in grey, since nothing is in doubt (2026-12-08).
          const badge = r.state && r.state !== 'missed' && r.state !== 'shared' ? STATE_BADGE[r.state] : null;
          const failed = r.state === 'missed' ? t(TEAMMATE_WORDS.missed) : last?.failedAt != null ? lastFailedWords(last.failedAt, today) : null;
          const shared = r.state === 'shared' ? t(TEAMMATE_WORDS.shared) : null;
          const quietLine = quiet && r.profileId ? quiet.get(r.profileId) : undefined;
          // Here, and the switch stops taking them soon or has: Keep sharing renews it (2026-12-08).
          const keep = keepOf(r.profileId);
          const sub = last ? lastSharedWords(last.okAt, today) : held;
          const lines = [
            ...(failed ? [{ text: failed, warn: true }] : []),
            ...(shared ? [{ text: shared, warn: false }] : []),
            ...(last && held ? [{ text: held, warn: false }] : []),
            ...(quietLine ? [{ text: quietWords(quietLine), warn: quietLine.t !== 'until' }] : [])
          ];
          return (
            <HelpRow key={r.key} of="nearby.teammate">
              <Row label={name} {...(sub ? { sub } : {})} {...(last ? { help: t('nearby.last.help') } : {})} leading={avatar} last={isLast}
                {...(badge ? { badge: t(TEAMMATE_WORDS[badge.state]), badgeTone: badge.tone } : {})}
                {...(keep ? { right: <SmallBtn label={t('nearby.cards.keep')} help={t('nearby.cards.keepHelp')} tone="primary" onPress={() => actions.share(keep)} /> } : {})}
                accessibilityLabel={[name, badge ? t(TEAMMATE_WORDS[badge.state]) : null, sub ?? null, ...lines.map((l) => l.text)].filter((w): w is string => w !== null).join(', ')}
                {...(lines.length > 0 ? {
                  below: lines.map((l) => <Text key={l.text} style={l.warn ? [txt.sm, { color: TINT.amberText }] : txt.smMuted}>{l.text}</Text>)
                } : {})} />
            </HelpRow>
          );
        })}
      </Group>
    </>
  );
}

/** A teammate heard this run, on a badge: green once up to date, the brand colour while sharing. */
const STATE_BADGE = {
  here: { state: 'here', tone: 'default' },
  exchanging: { state: 'exchanging', tone: 'brand' },
  done: { state: 'done', tone: 'green' }
} as const satisfies Record<Exclude<TeammateState, 'maybe' | 'missed' | 'shared'>, { state: TeammateState; tone: 'default' | 'brand' | 'green' }>;

/**
 * Changes and recordings each way, as label and number, so no language needs a plural for them;
 * and guide pictures and audio, and the library's documents, received, only when some came (5.12,
 * Library files; In the order of what matters: the documents come last, so their line is what
 * shows the end of a session moving).
 */
function Counts(props: { eventsIn: number; eventsOut: number; filesIn: number; filesOut: number; guideFilesIn: number; docsIn: number }) {
  return (
    <View style={styles.counts}>
      <Text style={txt.sm}>{t('nearby.came.changesIn', { n: props.eventsIn })}</Text>
      <Text style={txt.sm}>{t('nearby.came.changesOut', { n: props.eventsOut })}</Text>
      <Text style={txt.sm}>{t('nearby.came.filesIn', { n: props.filesIn })}</Text>
      <Text style={txt.sm}>{t('nearby.came.filesOut', { n: props.filesOut })}</Text>
      {props.guideFilesIn ? <Text style={txt.sm}>{t('nearby.came.guideFilesIn', { n: props.guideFilesIn })}</Text> : null}
      {props.docsIn ? <Text style={txt.sm}>{t('nearby.came.docsIn', { n: props.docsIn })}</Text> : null}
    </View>
  );
}

/** What came across in each session, newest first. */
export function CameAcross(props: { sessions: readonly NearbySessionLine[]; who: (p: string | null) => string }) {
  const lines = linesShown(props.sessions);
  if (lines.length === 0) return null;
  return (
    <>
      <SectionLabel label={t('nearby.came.title')} />
      {lines.map((l, i) => {
        // Cut once the work had gone across: that, not how the connection ended, is what the person needs (2026-12-08).
        const ended = l.workDone && l.how !== 'done' ? 'nearby.state.shared' : endedWords(l.how);
        return (
          <Card key={`${l.tag ?? ''}-${i}`}>
            <Text style={[txt.body, { fontWeight: '700' }]}>{props.who(l.profileId)}</Text>
            <Counts eventsIn={l.eventsIn} eventsOut={l.eventsOut} filesIn={l.filesIn} filesOut={l.filesOut} guideFilesIn={l.guideFilesIn} docsIn={l.docsIn} />
            {l.refused ? <Text style={txt.smMuted}>{t('nearby.came.refused', { n: l.refused })}</Text> : null}
            {l.filesFailed ? <Text style={txt.smMuted}>{t('nearby.came.filesFailed', { n: l.filesFailed })}</Text> : null}
            {ended ? <Text style={txt.smMuted}>{t(ended)}</Text> : null}
            {l.noRoom ? <Text style={[txt.sm, { color: TINT.amberText }]}>{t('nearby.came.noRoom')}</Text> : null}
            {l.guideFilesShort ? <Text style={txt.smMuted}>{t('nearby.came.guideFilesShort', { n: l.guideFilesShort })}</Text> : null}
            {l.cutBackups ? <Text style={txt.smMuted}>{t('nearby.came.cutBackups')}</Text> : null}
            {l.olderFromServer ? <Text style={txt.smMuted}>{t('nearby.olderFromServer')}</Text> : null}
          </Card>
        );
      })}
    </>
  );
}

/** Ready to carry (5.8): whether this phone holds all the team's work it knows of, and what is missing and why. Each teammate is in Teammates above. */
export function CarryCard(props: { carry: ReadyToCarry; holding: number; who: (p: string | null) => string }) {
  const { carry, who } = props;
  const lines: { key: string; text: string; tone?: string }[] = [];
  if (carry.notAllRecordings) lines.push({ key: 'notAll', text: t('nearby.carry.notAll'), tone: TINT.amberText });
  else if (carry.missing > 0) {
    lines.push({ key: 'missing', text: t('nearby.carry.missing', { n: carry.missing }) });
    if (carry.coming > 0) lines.push({ key: 'coming', text: t('nearby.carry.coming', { n: carry.coming }) });
    for (const e of carry.elsewhere) {
      lines.push(e.profileId
        ? { key: `e-${e.profileId}`, text: t('nearby.carry.elsewhere', { name: who(e.profileId) }) }
        : { key: 'e-unknown', text: t('nearby.carry.elsewhereUnknown', { n: e.files }) });
    }
  }
  if (carry.noRoom) lines.push({ key: 'noRoom', text: t('nearby.carry.noRoom'), tone: TINT.amberText });
  if (carry.pulledUnshared) lines.push({ key: 'pulled', text: t('nearby.carry.pulled') });
  if (carry.olderFromServer) lines.push({ key: 'older', text: t('nearby.olderFromServer') });
  return (
    <>
      <SectionLabel label={t('nearby.carry.title')} />
      <Card>
        {carry.everything ? (
          <View style={styles.line}>
            <Ico name="check" size={20} color={TINT.greenText} />
            <Text style={[txt.body, { flex: 1, color: TINT.greenText, fontWeight: '700' }]}>{t('nearby.carry.everything')}</Text>
          </View>
        ) : null}
        {lines.map((l) => <Text key={l.key} style={[txt.sm, l.tone ? { color: l.tone } : null]}>{l.text}</Text>)}
        {props.holding > 0 ? <Text style={txt.smMuted}>{t('nearby.carry.holding', { n: props.holding })}</Text> : null}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  counts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: space.xs },
  cardButtons: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: space.xs }
});
