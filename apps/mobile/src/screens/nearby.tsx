// Share nearby (app only, no demo screen; docs/nearby-sync-plan.md 5.8, 5.11) does two jobs with
// no internet, each under its own heading: With teammates, phones near each other bring each other
// up to date, events and recordings both ways; A new person, shown on Let someone in's terms, gets
// the app and joins the team from this phone. Opened from Sync while the organization has it on;
// labelled experimental (section 5.10). At its top is its one switch, Share nearby, which shares by
// itself on any screen while LangQuest is open and there is no internet
// (docs/decisions/2026-12-08-share-nearby-is-one-switch.md), and under it the cards that wait on the
// person: recordings only a faster connection can carry, a teammate the switch stops taking, each
// with a button that shares at full speed with them until up to date (shareRun.ts). Connect is on
// "A teammate may be nearby". The screen is only a view of the one sharing room (useNearby,
// useNearbyWhileOpen): opening it changes nothing, and leaving it cuts nothing. Nothing here asks the
// phone for anything until a button is pressed. A phone that wears a cover has no switch and waits
// for a press, and its own words stay in src/disguise/i18n behind NearbyCoverNotes (decision 171 as
// amended).
// Joining without internet (14.1) adds Let someone in, from here, and the new phone's progress
// screen, a guest screen from Scan a code; both are app only, Android only for now, and labelled
// experimental. Get the install file (14.4), from here and from Let someone in, is the job done
// online before a trip, apart from Let someone in's in the field.
// Not split by platform: a phone offers the way in (NearbyRow.native.tsx), and on the web useNearby
// says it is not in this build. On an iPhone (section 7's phase 5) the joining and install file
// hooks are their plain stubs, so A new person never shows, and words that would name Android or
// the install file come from `phoneWords`. Loads the first time it is opened (lazyScreens.tsx).
import { languageName } from '@langquest-next/core';
import { useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { NearbyIntro } from '../nearby/NearbyIntro';
import { LetInCode } from '../nearby/LetInCode';
import { GetInstallFileScreen } from '../nearby/GetInstallFileScreen';
import { GiveAppScreen } from '../nearby/GiveAppScreen';
import { ChosenPicture } from '../auth/patternPad';
import { apkStep, installFileRow, joinRows, letInVersionsWords, type ApkStep } from '../nearby/carriedApkModel';
import { joinGuideFilesLine, joinName, type JoinEnd, type NotEmptyWhy } from '../nearby/joinOfflineModel';
import { codeLeft, letInBooks, letInGuideFilesLine, letInReady, type LetInCopyReady, type LetInEnd, type LetInStage, type LetInWhyNot } from '../nearby/letInModel';
import { useJoinOffline } from '../nearby/useJoinOffline';
import { useCarriedApk } from '../nearby/useCarriedApk';
import { useLetIn, useLetInOffered } from '../nearby/useLetIn';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatTime } from '../i18n/format';
import { lastFailedWords, lastSharedWords, quietWords, teammateSub } from '../nearby/carryWords';
import type { QuietLine } from '../nearby/quietUntilModel';
import { useNearby, useQuietUntil } from '../nearby/useNearby';
import { useStartingLook } from '../nearby/useStartingLook';
import { STARTING_WORDS } from '../nearby/startingLookModel';
import type { NearbyActions, NearbySessionLine, NearbyView, TeammateState } from '../nearby/nearbyRunModel';
import type { NearbyCard } from '../nearby/nearbyCardsModel';
import type { ReadyToCarry } from '../nearby/readyToCarryModel';
import {
  connectHelp, endedWords, linesShown, PERMISSION_WORDS, permissionWordsOf, phoneWords, RADIO_WORDS, stageOf, STOP_WORDS, teammateRowsOf, TEAMMATE_WORDS, WHY_NOT_WORDS,
  type NearbyStage
} from '../nearby/shareNearbyModel';
import type { Ctx } from '../shell/ctx';
import { LetInCoverNote } from '../shell/LetInCoverNote';
import { NearbyCoverNotes } from '../shell/NearbyCoverNotes';
import { contractsFor } from '../shell/screenContracts';
import { Badge, Banner, Card, Field, GhostBtn, Group, Header, Ico, LinkBtn, MovingBar, PrimaryBtn, ProgressBar, Row, Screen, SectionLabel, Sheet, SmallBtn, type IconName } from '../ui/kit';
import { personLook } from '../ui/people';
import { usePerson } from '../ui/usePerson';
import { PersonAvatar } from '../ui/UserChip';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space, TINT } from '../ui/theme';
// The words these screens show (the web loads them only here, src/nearby/nearbyWords.web.ts).
import '../nearby/nearbyWords';

export function ShareNearby(ctx: Ctx) {
  const { view, actions } = useNearby(ctx);
  const stage = stageOf(view);
  const look = usePerson();
  /** A person by name and picture; someone this phone cannot put a name to is "A teammate" (5.8). */
  const who = (profileId: string | null) => (profileId ? ctx.name(profileId) : t('nearby.aTeammate'));
  const main = mainAction(stage, view, actions);
  const apk = useCarriedApk();
  // Until when this phone shares with each teammate while LangQuest is open, offline where that runs (15.8).
  const quiet = useQuietUntil(ctx, view.whyNot === null);
  return (
    <Screen header={<Header title={t('screens.share_nearby')} onBack={ctx.back} />}
      footer={main ? <PrimaryBtn label={main.label} icon={main.icon} help={main.help} onPress={main.onPress} /> : undefined}>
      {/* Experimental beside the heading, not on the switch (2026-12-04). */}
      <Job label={t('nearby.withTeammates')} line={t('nearby.withTeammatesLine')} badge={t('nearby.experimental')} />
      {/* The one switch, where read and the phone wears no cover, whose sharing waits for a press each time (decision 231). */}
      {view.whyNot === null && view.switchOn !== null ? (
        <Group>
          <Row label={t('nearby.switch.row')} sub={t('nearby.switch.sub')} help={t('nearby.switch.help')} role="switch" checked={view.switchOn}
            onPress={() => { void actions.setSwitch(!view.switchOn); }} last testID="nearby-switch" />
        </Group>
      ) : null}
      {view.switchOn ? <ShareUnderWay view={view} actions={actions} who={who} /> : null}
      {view.switchOn ? <Cards cards={view.cards} actions={actions} who={who} /> : null}
      <StageCard stage={stage} view={view} actions={actions} who={who} />
      <Warnings ctx={ctx} view={view} />
      <Teammates view={view} actions={actions} who={who} look={look} quiet={quiet} keeps={view.switchOn ? view.cards : []} />
      <CameAcross sessions={view.sessions} who={who} />
      {view.whyNot === null ? <CarryCard carry={view.carry} holding={view.holding} who={who} /> : null}
      <JoinRows ctx={ctx} needed={apk.needed} apkOld={apk.stale && ctx.language.online === true} apkNewer={apk.behind && ctx.language.online === true}
        apkStep={apkStep({ needed: apk.needed, opened: apk.opened, kept: apk.kept, canGive: apk.canGive, right: apk.right })} />
    </Screen>
  );
}

/** One of Share nearby's two jobs: its heading, with a badge beside it where it has one, and a line saying what it is for. */
function Job(props: { label: string; line: string; badge?: string }) {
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
function JoinRows(props: { ctx: Ctx; needed: string | null; apkOld: boolean; apkNewer: boolean; apkStep: ApkStep | null }) {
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
 * The one main thing to do now, as a 56 pt button: Continue to the phone's question, Open settings, or Look again. Off,
 * the switch at the top is the choice, so none.
 */
function mainAction(stage: NearbyStage, view: NearbyView, actions: NearbyActions): { label: string; icon: IconName; help: string; onPress: () => void } | null {
  if (stage.t === 'permission') return { label: t('nearby.permission.allow'), icon: 'arrowR', help: t(phoneWords(view).allowHelp), onPress: () => { void actions.askPermissions(); } };
  if (stage.t === 'settings') return { label: t('nearby.permission.openSettings'), icon: 'settings', help: t('nearby.permission.openSettingsHelp'), onPress: () => { void actions.openSettings(); } };
  if (stage.t === 'stopped') return { label: t('nearby.lookAgain'), icon: 'search', help: t('nearby.lookAgainHelp'), onPress: actions.lookAgain };
  return null;
}

/**
 * A share the person tapped for, under way (shareRun.ts): with whom, that the screen stays on, and the time it ends by
 * at the latest; Stop ends it, and the switch goes back to sharing as it does by itself
 * (docs/decisions/2026-12-08-share-nearby-is-one-switch.md).
 */
function ShareUnderWay(props: { view: NearbyView; actions: NearbyActions; who: (p: string | null) => string }) {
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
function Cards(props: { cards: readonly NearbyCard[]; actions: NearbyActions; who: (p: string | null) => string }) {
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
        const line = c.who === 'here' ? t('nearby.cards.recordingsHere', { name }) : c.who === 'there' ? t('nearby.cards.recordingsThere', { name }) : t('nearby.cards.recordingsSettings');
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
                  {c.who === 'here'
                    ? <SmallBtn label={t('nearby.cards.shareRecordings')} help={t('nearby.cards.shareRecordingsHelp')} tone="primary" onPress={() => props.actions.share(c)} />
                    : <SmallBtn label={t('nearby.permission.openSettings')} help={t('nearby.cards.settingsHelp')} onPress={() => props.actions.share(c)} />}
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
function StageCard(props: { stage: NearbyStage; view: NearbyView; actions: NearbyActions; who: (p: string | null) => string }) {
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
function Warnings(props: { ctx: Ctx; view: NearbyView }) {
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
function Teammates(props: {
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
function CameAcross(props: { sessions: readonly NearbySessionLine[]; who: (p: string | null) => string }) {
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
function CarryCard(props: { carry: ReadyToCarry; holding: number; who: (p: string | null) => string }) {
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
  pictures: { flexDirection: 'row', justifyContent: 'center', gap: space.xl },
  counts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: space.xs },
  cardButtons: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: space.xs }
});

// ---- Let someone in (docs/nearby-sync-plan.md 14.1, 3) ----------------------------------

/** Why Let someone in cannot run here, in words. Missing permissions have their own lines and buttons (`letInPermit`). */
const LET_IN_WHY = {
  'loading': 'nearby.letIn.why.loading',
  'not-in-build': 'nearby.letIn.why.notInBuild',
  'no-pass': 'nearby.letIn.why.noPass',
  'expired': 'nearby.letIn.why.expired',
  'no-role': 'nearby.letIn.why.noRole',
  'read-only': 'nearby.letIn.why.noPass',
  'wifi-off': 'nearby.letIn.why.wifiOff',
  'used-up': 'nearby.letIn.why.usedUp',
  'copy-not-ready': 'nearby.letIn.why.copyNotReady'
} as const satisfies Record<Exclude<LetInWhyNot, 'permissions'>, string>;

/**
 * Why Let someone in cannot run, in words: a copy still being filled in says how far it has come
 * (2026-11-24, review item 5), since only the internet finishes it.
 */
function letInWhyWords(whyNot: Exclude<LetInWhyNot, 'permissions'>, copyReady: LetInCopyReady | null): string {
  const fill = copyReady && !copyReady.ok && copyReady.why === 'filling' ? copyReady.fill : null;
  if (whyNot === 'copy-not-ready' && fill) return t('nearby.letIn.why.copyFilling', { filled: fill.filled, total: fill.total });
  return t(LET_IN_WHY[whyNot]);
}

/** How a link with a newcomer ended, in words. */
const LET_IN_END = {
  'expired': 'nearby.letIn.end.expired',
  'said-no': 'nearby.letIn.end.saidNo',
  'no-answer': 'nearby.letIn.end.noAnswer',
  'versions': 'nearby.letIn.end.versions',
  'clock': 'nearby.letIn.end.clock',
  'refused': 'nearby.letIn.end.refused',
  'dropped': 'nearby.letIn.end.dropped',
  'dropped-after': 'nearby.letIn.end.droppedAfter',
  'copy-short': 'nearby.letIn.end.copyShort',
  'dropped-docs': 'nearby.letIn.end.droppedDocs',
  'used-up': 'nearby.letIn.why.usedUp',
  'stopped': 'nearby.letIn.end.stopped',
  'no-certificate': 'nearby.letIn.end.noCertificate',
  'failed': 'nearby.letIn.end.failed'
} as const satisfies Record<LetInEnd, string>;

/** The two pictures from the link both phones share (core `joinPictures`): the same two on both, or someone else is on the line. */
function TwoPictures(props: { pictures: [number, number] }) {
  return (
    <View style={styles.pictures} accessible accessibilityLabel={t('nearby.letIn.picturesLabel')}>
      <ChosenPicture picture={props.pictures[0]} />
      <ChosenPicture picture={props.pictures[1]} />
    </View>
  );
}

/**
 * Let someone in: an inviter with a pass for this language shows a code that holds only how to
 * reach this phone, a secret and a pin; a new phone scans it, asks with the name its person typed,
 * and one tap here, after both people compare the two pictures, lets them in under the role chosen.
 * Then this phone sends them a starting copy. Nothing runs until Show the code is pressed. While
 * Give the app serves, the code runs on its Wi-Fi, which the new phone is still on after installing,
 * and its LangQuest finds this phone by itself (docs/nearby-sync-plan.md 14.5).
 */
/**
 * What the new person will work on, chosen with the role before the code
 * (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md): one book, or nothing for now.
 * Its passages are kept offline on their phone, so the join brings this phone's recordings of it and
 * its guides' pictures and audio, and no other book's guides (2026-12-09). Chosen every time, as the
 * role is (`letInReady`), and only where the language has a book with passages.
 */
function WorkSetChoice(props: { books: ReturnType<typeof letInBooks>; bookId: string | null; chosen: boolean; onChoose: (bookId: string | null) => void }) {
  const { books, bookId, chosen, onChoose } = props;
  const [open, setOpen] = useState(false);
  if (books.length === 0) return null;
  const book = chosen ? books.find((b) => b.key === bookId) ?? null : null;
  const pick = (id: string | null) => { onChoose(id); setOpen(false); };
  const mark = (on: boolean) => (on ? <Ico name="check" size={20} color={C.primary} strokeWidth={3} /> : <View />);
  const label = book ? book.name : chosen ? t('nearby.letIn.workNothing') : t('nearby.letIn.workNone');
  return (
    <>
      <SectionLabel label={t('nearby.letIn.workTitle')} />
      <Group>
        <HelpRow of="nearby.letInWork">
          <Row icon="book" label={label} sub={t('nearby.letIn.workSub')} help={t('nearby.letIn.workHelp')}
            onPress={() => setOpen(true)} last />
        </HelpRow>
      </Group>
      <Sheet visible={open} title={t('nearby.letIn.workSheet')} onClose={() => setOpen(false)}>
        <Group>
          {/* A choice, not a way somewhere: a check on the chosen one, as the role's rows draw it, and none until one is chosen. */}
          <Row label={t('nearby.letIn.workNothing')} sub={t('nearby.letIn.workNothingSub')} role="radio" selected={chosen && bookId === null}
            checked={chosen && bookId === null} right={mark(chosen && bookId === null)} help={t('nearby.letIn.workHelp')} onPress={() => pick(null)} />
          {books.map((b, i) => (
            <HelpRow key={b.key} of="nearby.letInWorkBook">
              <Row label={b.name} sub={t('nearby.letIn.workRecorded', { recorded: b.recorded, total: b.total })} role="radio"
                selected={chosen && bookId === b.key} checked={chosen && bookId === b.key} right={mark(chosen && bookId === b.key)} help={t('nearby.letIn.workHelp')}
                onPress={() => pick(b.key)} last={i === books.length - 1} />
            </HelpRow>
          ))}
        </Group>
      </Sheet>
    </>
  );
}

export function LetSomeoneIn(ctx: Ctx) {
  const { whyNot, roles, state, code, secondsLeft, worn, permit, actions, daysLeft, copyReady, otherLanguages } = useLetIn(ctx);
  const apk = useCarriedApk();
  const { stage } = state;
  // The new person joins the open language, and no other: its name is under the title, and where this phone can let
  // people into another of the organization's languages, a line says how to choose it (2026-12-11).
  const language = languageName(ctx.org.state, ctx.language.languageId);
  const another = otherLanguages.some((id) => ctx.languages.some((l) => l.languageId === id));
  const books = useMemo(() => letInBooks(ctx.language.state, ctx.language.lines), [ctx.language.state, ctx.language.lines]);
  const ready = letInReady(state, books.length > 0);
  const running = stage.t === 'starting' || stage.t === 'showing' || stage.t === 'connected' || stage.t === 'copying';
  // Away while a code is up or a phone is on the line, so the code and the one tap stay in view.
  const between = whyNot !== 'not-in-build' && (whyNot !== null || stage.t === 'choose' || stage.t === 'ended' || stage.t === 'done');
  let footer: ReactNode = null;
  // Missing permissions are asked here, as Give the app asks (letInPermit, Carl 2026-11-19).
  if (whyNot === 'permissions' && permit?.t === 'explain') {
    footer = <PrimaryBtn label={t('nearby.permission.allow')} icon="arrowR" help={t('nearby.permission.allowHelp')} onPress={actions.askPermissions} />;
  } else if (whyNot === 'permissions' && permit?.t === 'settings') {
    footer = <PrimaryBtn label={t('nearby.permission.openSettings')} icon="settings" help={t('nearby.permission.openSettingsHelp')} onPress={actions.openSettings} />;
  } else if (whyNot === null && stage.t === 'asked') {
    footer = (
      <>
        <PrimaryBtn label={t('nearby.letIn.letIn', { name: stage.name })} icon="check" help={t('nearby.letIn.letInHelp')} onPress={() => actions.answer(true)} />
        <GhostBtn label={t('nearby.letIn.no')} help={t('nearby.letIn.noHelp')} onPress={() => actions.answer(false)} />
      </>
    );
  } else if (whyNot === null && (stage.t === 'choose' || stage.t === 'ended')) {
    footer = <PrimaryBtn label={stage.t === 'ended' ? t('nearby.letIn.newCode') : t('nearby.letIn.show')} icon="qr" disabled={!ready}
      help={t('nearby.letIn.showHelp')} onPress={actions.show} />;
  } else if (whyNot === null && stage.t === 'done') {
    footer = <GhostBtn label={t('nearby.letIn.another')} icon="plus" help={t('nearby.letIn.anotherHelp')} onPress={actions.newCode} />;
  }
  return (
    <Screen header={<Header title={t('screens.let_someone_in')} sub={language} onBack={ctx.back} />} footer={footer}>
      <NearbyIntro icon="people" text={t('nearby.letIn.intro')}>
        {between ? (
          <>
            {another ? (
              <View style={styles.line}>
                <Ico name="globe" size={20} color={C.muted} />
                <Text style={[txt.sm, { flex: 1 }]}>{t('nearby.letIn.otherLanguage', { language })}</Text>
              </View>
            ) : null}
            <View style={styles.line}>
              <Ico name="download" size={20} color={C.muted} />
              <Text style={[txt.sm, { flex: 1 }]}>{t('nearby.letIn.needsApp')}</Text>
            </View>
            {apk.needed !== null ? (
              <>
                <LinkBtn label={t('screens.give_app')} help={t('nearby.give.linkHelp')} onPress={() => ctx.go('give_app', { from: 'let_someone_in' })} />
                {/* Downloading needs the internet, which the field lacks: offered only while no copy is kept. */}
                {apk.kept ? null : <LinkBtn label={t('screens.get_install_file')} help={t('nearby.installFile.linkHelp')} onPress={() => ctx.go('get_install_file')} />}
              </>
            ) : null}
            <LetInCoverNote worn={worn} part="look" />
          </>
        ) : null}
      </NearbyIntro>
      {whyNot === 'permissions' ? (
        permit?.t === 'explain' ? <Banner icon="info" title={t(PERMISSION_WORDS[permit.reason])} />
          : permit?.t === 'settings' ? <Banner icon="lock" tone="amber" title={t('nearby.permission.settings')} />
            // A phone that wears a cover: its own line, in the cover's words, sends the person to Share nearby's warning.
            : <Card><LetInCoverNote worn={worn} part="permissions" /></Card>
      ) : whyNot !== null ? (
        <Card>
          <View style={styles.line}>
            {whyNot === 'loading' ? <ActivityIndicator color={C.primary} /> : <Ico name="info" size={22} color={C.muted} />}
            <Text style={[txt.body, { flex: 1 }]}>{letInWhyWords(whyNot, copyReady)}</Text>
          </View>
        </Card>
      ) : (
        <>
          {(stage.t === 'choose' || stage.t === 'ended') && roles.length > 1 ? (
            <>
              <SectionLabel label={t('nearby.letIn.role')} />
              <Group>
                {roles.map((r, i) => (
                  <HelpRow key={r.roleId} of="nearby.letInRole">
                    {/* A choice, not a way somewhere: a check on the chosen role, as other pickers draw it, and no arrow. */}
                    <Row label={r.name} role="radio" selected={state.roleId === r.roleId} checked={state.roleId === r.roleId}
                      right={state.roleId === r.roleId ? <Ico name="check" size={20} color={C.primary} strokeWidth={3} /> : <View />}
                      help={t('nearby.letIn.roleHelp')} onPress={() => actions.choose(r.roleId)} last={i === roles.length - 1} />
                  </HelpRow>
                ))}
              </Group>
            </>
          ) : null}
          {stage.t === 'choose' && roles.length === 1 ? <Text style={txt.sm}>{t('nearby.letIn.asRole', { role: roles[0]!.name })}</Text> : null}
          {stage.t === 'choose' || stage.t === 'ended' ? <WorkSetChoice books={books} bookId={state.workBook} chosen={state.workChosen} onChoose={actions.work} /> : null}
          {/* How long this phone can still let people in, and a warning under 30 days (Carl, 2026-11-24): its pass ends with its window. */}
          {(stage.t === 'choose' || stage.t === 'ended' || stage.t === 'done') && daysLeft ? (
            daysLeft.warn
              ? <Banner icon="clock" tone="amber" title={t('nearby.letIn.daysLeft', { n: daysLeft.days })} body={t('nearby.letIn.renewSoon')} />
              : <Text style={txt.smMuted}>{t('nearby.letIn.daysLeft', { n: daysLeft.days })}</Text>
          ) : null}
          {stage.t === 'starting' ? <Waiting text={t('nearby.letIn.starting')} /> : null}
          {stage.t === 'showing' && code ? (
            <Card>
              <LetInCode value={code} label={t('nearby.letIn.codeLabel')} />
              {/* On Give the app's group the new phone's LangQuest finds this phone by itself; the code is for one that does not. */}
              <Text style={txt.body}>{stage.onGiveGroup ? t('nearby.letIn.scanLineGive') : t('nearby.letIn.scanLine')}</Text>
              <Text style={txt.smMuted}>{timeLeftWords(secondsLeft, stage.onGiveGroup)}</Text>
            </Card>
          ) : null}
          {stage.t === 'connected' ? <Waiting text={t('nearby.letIn.connected')} /> : null}
          {stage.t === 'asked' ? (
            <Card>
              <Text style={[txt.h3, { textAlign: 'center' }]}>{t('nearby.letIn.ask', { name: stage.name })}</Text>
              <TwoPictures pictures={stage.pictures} />
              <Text style={txt.body}>{t('nearby.letIn.compare')}</Text>
              <Text style={txt.smMuted}>{t('nearby.letIn.whatGoes')}</Text>
            </Card>
          ) : null}
          {stage.t === 'copying' ? <Copying stage={stage} book={state.workBook ? books.find((b) => b.key === state.workBook)?.name ?? null : null} /> : null}
          {stage.t === 'done' ? (
            <Banner icon="check" tone="green" title={t('nearby.letIn.done', { name: stage.name })} body={t('nearby.letIn.doneLine')} />
          ) : null}
          {stage.t === 'ended' ? (
            <Banner icon="info" tone="amber" title={stage.why === 'versions' ? versionsWords(apk.needed) : t(LET_IN_END[stage.why])} />
          ) : null}
          {/* Once they are in, unless the link sent them: the starting copy carries guides without pictures and audio (docs/nearby-sync-plan.md 5.12, Library files). */}
          {letInGuideFilesLine(stage) ? <Text style={txt.sm}>{t('nearby.letIn.guideFiles')}</Text> : null}
          {state.turnedAway ? (
            <View style={styles.line}>
              <Ico name="warning" size={20} color={TINT.amberText} />
              <Text style={[txt.sm, { flex: 1 }]}>{t('nearby.letIn.turnedAway')}</Text>
            </View>
          ) : null}
          {running ? <Text style={txt.smMuted}>{t('nearby.letIn.stayOpen')}</Text> : null}
        </>
      )}
    </Screen>
  );
}

/** The countdown under a code: seconds for two minutes, minutes for Give the app's fifteen. */
function timeLeftWords(seconds: number, onGiveGroup: boolean): string {
  const left = codeLeft(seconds, onGiveGroup);
  return left.unit === 'minutes' ? t('nearby.letIn.minutesLeft', { n: left.n }) : t('nearby.letIn.secondsLeft', { n: left.n });
}

/** The new phone runs other versions: the file it needs, by this phone's name for it. */
function versionsWords(installFile: string | null): string {
  const w = letInVersionsWords(installFile);
  return w.key === 'nearby.letIn.end.versions' ? t(w.key, { file: w.file }) : t(w.key);
}

// ---- Get the install file (docs/nearby-sync-plan.md 14.4) --------------------------------

/**
 * Get the install file, from Share nearby and Let someone in (docs/nearby-sync-plan.md 14.4). Only
 * an Android phone lets someone in, so the screen is GetInstallFileScreen.android.tsx, and the web
 * and an iPhone, which never open it, get a plain stub, so their bundles carry none of it.
 */
export function GetInstallFile(ctx: Ctx) {
  return <GetInstallFileScreen {...ctx} />;
}

// ---- Give the app (docs/nearby-sync-plan.md 14.5) ------------------------------------------

/**
 * Give the app, from Share nearby's A new person and Let someone in. Android only: the screen is
 * GiveAppScreen.android.tsx, and the web and an iPhone get a plain stub, so their bundles carry
 * none of it.
 */
export function GiveApp(ctx: Ctx) {
  return <GiveAppScreen {...ctx} />;
}

/**
 * The starting copy as it goes (2026-11-25): a bar once this phone knows how much the new phone
 * asks for, then, once the copy is whole, a moving one while the newest work and the guides'
 * pictures and audio follow on the same link, which no bar measures, with the files sent so far:
 * the new phone counts the same files as received (2026-12-03).
 */
function Copying(props: { stage: Extract<LetInStage, { t: 'copying' }>; book: string | null }) {
  const { stage, book } = props;
  // The chosen book's guides go too, and no other's (2026-12-09).
  const rest = book ? t('nearby.letIn.copyRestBook', { name: stage.name, book, n: stage.files }) : t('nearby.letIn.copyRest', { name: stage.name, n: stage.files });
  const text = stage.rest ? rest : t('nearby.letIn.copying', { name: stage.name, n: stage.parts });
  return (
    <Card>
      <Text style={txt.body}>{text}</Text>
      {stage.rest || stage.shown === null ? <MovingBar /> : <ProgressBar value={stage.shown * 100} label={text} />}
    </Card>
  );
}

function Waiting(props: { text: string }) {
  return (
    <Card>
      <View style={styles.line}>
        <ActivityIndicator color={C.primary} />
        <Text style={[txt.body, { flex: 1 }]}>{props.text}</Text>
      </View>
    </Card>
  );
}

// ---- Joining without internet: the progress screen (docs/nearby-sync-plan.md 14.1, 3 to 5) ---

/** Why this phone cannot take a newcomer, in words. */
const NOT_EMPTY = {
  'session': 'nearby.join.notEmpty.session',
  'locks': 'nearby.join.notEmpty.others',
  'cover': 'nearby.join.notEmpty.others',
  'hand-over': 'nearby.join.notEmpty.others',
  'unsent': 'nearby.join.notEmpty.unsent',
  'local-person': 'nearby.join.notEmpty.local'
} as const satisfies Record<NotEmptyWhy, string>;

const JOIN_END = {
  'not-let-in': 'nearby.join.end.notLetIn',
  'no-answer': 'nearby.join.end.noAnswer',
  'clock': 'nearby.join.end.clock',
  'versions': 'nearby.join.end.versions',
  'refused': 'nearby.join.end.refused',
  'dropped': 'nearby.join.end.dropped',
  'failed': 'nearby.join.end.failed'
} as const satisfies Record<JoinEnd, string>;

/**
 * Joining without internet, on the new phone: after scanning a teammate's Let someone in code, the
 * person types their name and presses Join; the phone reaches the teammate's, both show the same
 * two pictures, and once the teammate lets them in a starting copy of the team's work comes. The
 * app starts as them only when the copy is whole. A guest screen: nobody is signed in yet.
 */
export function JoinOffline(ctx: Ctx) {
  const { stage, pictures, stale, actions } = useJoinOffline();
  const [name, setName] = useState('');
  const ready = joinName(name) !== null;
  let footer: ReactNode = null;
  if (stage.t === 'name') footer = <PrimaryBtn label={t('nearby.join.join')} icon="arrowR" disabled={!ready} help={t('nearby.join.joinHelp')} onPress={() => actions.join(name)} />;
  else if (stage.t === 'permission' && stage.blocked) footer = <PrimaryBtn label={t('nearby.permission.openSettings')} icon="settings" help={t('nearby.permission.openSettingsHelp')} onPress={() => { void actions.openSettings(); }} />;
  else if (stage.t === 'permission' || stage.t === 'wifi-off') footer = <PrimaryBtn label={t('nearby.join.tryAgain')} icon="arrowR" disabled={!ready} help={t('nearby.join.joinHelp')} onPress={() => actions.join(name)} />;
  else if (stage.t === 'no-code' || stage.t === 'ended') footer = <PrimaryBtn label={t('nearby.join.scan')} icon="qr" help={t('nearby.join.scanHelp')} onPress={() => { actions.again(); ctx.go('scan_qr'); }} />;
  else if (stage.t === 'unfinished') footer = <PrimaryBtn label={t('nearby.join.look')} icon="search" help={t('nearby.join.lookHelp')} onPress={actions.look} />;
  else if (stage.t === 'looking') footer = <GhostBtn label={t('nearby.join.stopLooking')} help={t('nearby.join.stopLookingHelp')} onPress={actions.stopLooking} />;
  else if (stage.t === 'not-empty' || stage.t === 'not-in-build') footer = <GhostBtn label={t('nearby.join.back')} help={t('nearby.join.backHelp')} onPress={() => ctx.go('sign_in')} />;
  // What the person needs is here, and backups follow: they may start now and leave those for later (2026-12-09).
  else if (stage.t === 'copying' && stage.ready) footer = <PrimaryBtn label={t('nearby.join.startNow')} icon="arrowR" help={t('nearby.join.startNowHelp')} onPress={actions.startNow} />;
  return (
    <Screen header={<Header title={t('screens.join_offline')} onBack={() => ctx.go('sign_in')} />} footer={footer}>
      <NearbyIntro icon="people" text={t('nearby.join.intro')} />
      {stage.t === 'checking' ? <Waiting text={t('nearby.join.checking')} /> : null}
      {stage.t === 'not-in-build' ? <Banner icon="info" title={t('nearby.join.notInBuild')} /> : null}
      {stage.t === 'not-empty' ? <Banner icon="lock" tone="amber" title={t('nearby.join.notEmpty.title')} body={t(NOT_EMPTY[stage.why])} /> : null}
      {stage.t === 'no-code' ? <Banner icon="qr" title={t('nearby.join.noCode')} /> : null}
      {stage.t === 'name' || stage.t === 'permission' || stage.t === 'wifi-off' ? (
        <Card>
          <Field label={t('nearby.join.name')} value={name} onChangeText={setName} placeholder={t('nearby.join.namePlaceholder')} help={t('nearby.join.nameHelp')}
            onSubmit={() => { if (ready && stage.t === 'name') actions.join(name); }} />
          <Text style={txt.smMuted}>{t('nearby.join.nameLine')}</Text>
          {stale ? <Text style={[txt.sm, { color: TINT.amberText }]}>{t('nearby.join.stale')}</Text> : null}
        </Card>
      ) : null}
      {stage.t === 'permission' ? <Banner icon="lock" tone="amber" title={t(stage.blocked ? 'nearby.join.permissionBlocked' : 'nearby.join.permission')} /> : null}
      {stage.t === 'wifi-off' ? <Banner icon="warning" tone="amber" title={t('nearby.join.wifiOff')} /> : null}
      {stage.t === 'connecting' ? <Waiting text={t('nearby.join.connecting')} /> : null}
      {stage.t === 'asked' ? (
        <Card>
          <Text style={[txt.h3, { textAlign: 'center' }]}>{t('nearby.join.asked')}</Text>
          {pictures ? <TwoPictures pictures={pictures} /> : null}
          <Text style={txt.body}>{t('nearby.join.compare')}</Text>
        </Card>
      ) : null}
      {stage.t === 'copying' ? (
        <Waiting text={stage.ready ? t('nearby.join.copyReady', { n: stage.files }) : stage.rest ? t('nearby.join.copyRest', { n: stage.files }) : t('nearby.join.copying', { n: stage.parts })} />
      ) : null}
      {stage.t === 'unfinished' ? <Banner icon="info" tone="amber" title={t('nearby.join.unfinished')} body={t('nearby.join.unfinishedLine')} /> : null}
      {stage.t === 'looking' ? <Waiting text={t('nearby.join.looking')} /> : null}
      {(stage.t === 'unfinished' || stage.t === 'looking') && stage.otherVersion
        ? <Banner icon="info" tone="amber" title={t('nearby.join.otherVersion')} body={t('nearby.join.otherVersionLine')} /> : null}
      {stage.t === 'whole' ? <Banner icon="check" tone="green" title={t('nearby.join.whole')} body={t('nearby.join.installFile')} /> : null}
      {/* Until the server replaces the copy, another version of the app cannot read it (2026-11-24, review item 26). */}
      {stage.t === 'whole' ? <Text style={txt.sm}>{t('nearby.copy.keepVersion')}</Text> : null}
      {/* Once the copy is left to finish or whole, unless the link brought them: the copy carries guides without pictures and audio (docs/nearby-sync-plan.md 5.12, Library files). */}
      {joinGuideFilesLine(stage) ? <Text style={txt.sm}>{t('nearby.join.guideFiles')}</Text> : null}
      {stage.t === 'ended' ? <Banner icon="info" tone="amber" title={t(JOIN_END[stage.why])} /> : null}
    </Screen>
  );
}

export const contracts = contractsFor('share_nearby', 'let_someone_in', 'join_offline', 'get_install_file', 'give_app');
