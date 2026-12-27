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
import { apkStep, letInVersionsWords } from '../nearby/carriedApkModel';
import { joinGuideFilesLine, joinName, type JoinEnd, type NotEmptyWhy } from '../nearby/joinOfflineModel';
import { codeLeft, letInBooks, letInGuideFilesLine, letInReady, type LetInCopyReady, type LetInEnd, type LetInWhyNot } from '../nearby/letInModel';
import { useJoinOffline } from '../nearby/useJoinOffline';
import { useCarriedApk } from '../nearby/useCarriedApk';
import { useLetIn } from '../nearby/useLetIn';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { useNearby, useQuietUntil } from '../nearby/useNearby';
import type { NearbyActions, NearbyView } from '../nearby/nearbyRunModel';
import { PERMISSION_WORDS, phoneWords, setUpNeedOf, stageOf, type NearbyStage } from '../nearby/shareNearbyModel';
import type { Ctx } from '../shell/ctx';
import { LetInCoverNote } from '../shell/LetInCoverNote';
import { contractsFor } from '../shell/screenContracts';
import { Banner, Card, Field, GhostBtn, Group, Header, Ico, LinkBtn, PrimaryBtn, Row, Screen, SectionLabel, type IconName } from '../ui/kit';
import { usePerson } from '../ui/usePerson';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space, TINT } from '../ui/theme';
import { Cards, CarryCard, Job, JoinRows, SetUp, ShareUnderWay, StageCard, Teammates, Warnings } from '../nearby/shareParts';
import { Copying, TwoPictures, Waiting, WorkSetChoice } from '../nearby/letInParts';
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
      {/* What recordings need of this iPhone, as the switch is turned on and not once they wait (2026-12-22). */}
      <SetUp need={setUpNeedOf(view)} actions={actions} />
      {view.switchOn ? <Cards cards={view.cards} iphone={view.iphone} actions={actions} who={who} /> : null}
      <StageCard stage={stage} view={view} actions={actions} who={who} />
      <Warnings ctx={ctx} view={view} />
      <Teammates view={view} actions={actions} who={who} look={look} quiet={quiet} keeps={view.switchOn ? view.cards : []} />
      {view.whyNot === null ? <CarryCard carry={view.carry} holding={view.holding} who={who} /> : null}
      <JoinRows ctx={ctx} needed={apk.needed} apkOld={apk.stale && ctx.language.online === true} apkNewer={apk.behind && ctx.language.online === true}
        apkStep={apkStep({ needed: apk.needed, opened: apk.opened, kept: apk.kept, canGive: apk.canGive, right: apk.right })} />
    </Screen>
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

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md }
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
  'not-kept': 'nearby.letIn.end.notKept',
  'dropped-docs': 'nearby.letIn.end.droppedDocs',
  'used-up': 'nearby.letIn.why.usedUp',
  'stopped': 'nearby.letIn.end.stopped',
  'no-certificate': 'nearby.letIn.end.noCertificate',
  'failed': 'nearby.letIn.end.failed'
} as const satisfies Record<LetInEnd, string>;

/**
 * Let someone in: an inviter with a pass for this language shows a code that holds only how to
 * reach this phone, a secret and a pin; a new phone scans it, asks with the name its person typed,
 * and one tap here, after both people compare the two pictures, lets them in under the role chosen.
 * Then this phone sends them a starting copy. Nothing runs until Show the code is pressed. While
 * Give the app serves, the code runs on its Wi-Fi, which the new phone is still on after installing,
 * and its LangQuest finds this phone by itself (docs/nearby-sync-plan.md 14.5).
 */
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
      {/* The fault is on this phone: no teammate can finish the copy until it is put right, so nobody is waited for (2026-12-23). */}
      {stage.t === 'unfinished' && stage.notKept ? <Banner icon="warning" tone="amber" title={t('nearby.join.notKept')} body={t('nearby.join.notKeptLine')} /> : null}
      {stage.t === 'unfinished' && !stage.notKept ? <Banner icon="info" tone="amber" title={t('nearby.join.unfinished')} body={t('nearby.join.unfinishedLine')} /> : null}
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
