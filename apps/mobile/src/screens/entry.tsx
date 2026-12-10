// Getting in and having no organization yet. Ports the demo's
// src/screens/entry.tsx (SignInScreen, TermsPrivacyScreen, VisionScreen,
// ExploreHomeScreen, ScanQrScreen) and the no-org half of
// src/screens/onboarding.tsx (IntentChooserScreen, CreateAccountScreen,
// CreateOrgScreen, RequestAccessScreen).
// Requirements AUTH-1..6, ONB-2, ONB-6 (creating an organization), NAV-2.
// ADR-022 (terms are a line under Sign In; three Vision cards), ADR-023
// (creating an org is celebrated), ADR-028 (the invite says who it is for;
// here only what the phone knows, since a link's claims are unchecked).
import { OrgLine, OrgSeal } from '../verified/VerifiedSeal';
import { CommandError, DEFAULT_LICENSE, isLicense, LICENSE_INFO, type License } from '@langquest-next/core';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import {
  cachedListedOrganizations, cachedPublicLanguages, listedOrganizations, publicLanguages, queueAccountAction, TERMS_VERSION,
  type ListedOrganization
} from '../account/accountData';
import { firstName, outboxErrorText, VISION_STEPS } from '../account/accountText';
import { isSignInName, signInName } from '../auth/accounts';
import { globalViewerLine } from '../account/globalViewerText';
import { useGlobalViewer } from '../account/useGlobalViewer';
import { licenseText } from '../i18n/coreText';
import { t, Trans } from '../i18n';
import { formatPercent } from '../i18n/format';
import { inviteCard, scanVerdict } from '../invites/heldInvite';
import { cameraOnOpen, cameraShows } from '../invites/scanCameraModel';
import { parseKey } from '../invites/inviteCode';
import { holdJoinCode } from '../invites/heldJoinCode';
import { useLocalPerson } from '../shell/useLocalPerson';
import { useAppCovered } from '../shell/useAppCovered';
import { useHoldsPasses } from '../nearby/useHoldsPasses';
import type { Ctx } from '../shell/ctx';
import { askResetLink, createAccountWithEmail, resetPassword, signInWithEmail, signInWithKey, waitText } from '../auth/signInFlow';
import { queueJoinRequest } from '../auth/joinRequest';
import { useAuthStep } from '../auth/useSignIn';
import { createAccountReady, MIN_PASSWORD } from '../auth/model';
import { refusalWords } from '../session/firstContactWords';
import { nameNeedsFix, signInReady } from '../auth/signIn';
import { isPattern, patternSecret } from '../session/lockModel';
import { ChosenPicture, PatternPad, PictureGrid } from '../auth/patternPad';
import { signBackIn } from '../auth/signBackIn';
import { usePatternPeople } from '../auth/usePatternPeople';
import { useInvitePreview } from '../auth/useInvitePreview';
import { useOrganizationSearch } from '../auth/useOrganizationSearch';
import { useRequestOutcome } from '../invites/useInviteRequests';
import { latestRequest } from '../invites/requestOutcome';
import { Badge, Banner, Card, EmptyState, Field, GhostBtn, Group, HelpTop, Header, HelpInfo, Ico, LinkBtn, OrDivider, PrimaryBtn, ProgressBar, QuietLinks, Row, Screen, SearchField, SectionLabel, Segments, ShowMore, SmallBtn, type IconName } from '../ui/kit';
import { useHardwareBack } from '../ui/useHardwareBack';
import { txt } from '../ui/textStyles';
import { PRIVACY_URL, SUPPORT_EMAIL } from '../auth/legal';
import { holdAsk, takeHeldAsk } from '../invites/heldAsk';
import { useHeldAsk } from '../invites/useHeldAsk';
import { LicenseRow, LicenseSheet } from '../org/licenseSheet';
import { forgettingThisBrowser } from '../web/forgetBrowser';
import { noteExpected, reportError, failureMessage } from '../diagnostics/report';
import { createOrganization } from '../org/createOrg';
import { navRef } from '../shell/nav';
import { contractsFor } from '../shell/screenContracts';
import { FORGETS_ON_SIGN_OUT, forgetThisBrowser } from '../web/forgetBrowser';
import { lift } from '../ui/shadow';
import { C, TINT, radius, space, tile, type as T, withAlpha } from '../ui/theme';
import { useAccountActions, useDisplayNames } from '../account/useAccount';
import { LanguageChip } from '../account/uiLanguage';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { touches } from '../ui/touches';

/**
 * What to say when something fails (error-tracking): a command's own reason,
 * or, for a fault, a code a tester can read out, having reported it.
 */
const failure = failureMessage;

// ---- Sign In (AUTH-1) ----------------------------------------------------------------------

/**
 * Email and password; accepting the terms is the line under Sign In, with the
 * terms one tap away (ADR-022). Where to go afterwards is App's routing: a
 * first sign-in gets the welcome.
 */
export function SignIn(ctx: Ctx) {
  const [email, setEmail] = useState(ctx.isDev ? (process.env.EXPO_PUBLIC_DEV_EMAIL ?? '') : '');
  const [password, setPassword] = useState(ctx.isDev ? (process.env.EXPO_PUBLIC_DEV_PASSWORD ?? '') : '');
  const { busy, error, run } = useAuthStep();
  // "Can't sign in?" opens by itself after a second refusal (UI audit, finding 30).
  const [refusals, setRefusals] = useState(0);
  const [stuck, setStuck] = useState(false);
  const host = { acceptTerms: ctx.acceptTerms, toast: ctx.toast, isDev: ctx.isDev };
  const submit = async () => {
    const result = await run(() => signInWithEmail(email, password, host));
    if (result.kind !== 'error') return;
    setRefusals(refusals + 1);
    if (refusals + 1 >= 2) setStuck(true);
  };

  const ready = signInReady(email, password);
  const joining = ctx.invite.held?.claim.kind === 'next-account';
  // A language a guest tapped on Explore: asked about once they are in (heldAskModel.ts).
  const asking = useHeldAsk();
  const patternPeople = usePatternPeople();
  // Someone let in offline whose starting copy is not whole yet (docs/nearby-sync-plan.md 14.1): no other account signs in over them.
  const local = useLocalPerson();
  // Signing out of a browser: the page reloads once the browser has forgotten everything, so a Sign In now would be emptied.
  if (forgettingThisBrowser()) return <Screen><EmptyState icon="lock" title={t('account.signOut.signingOut')} /></Screen>;
  if (local && local.stage !== 'asking') {
    return (
      <Screen header={<HelpTop start={<LanguageChip />} />}
        footer={<PrimaryBtn label={t('entry.signIn.goOnJoining')} icon="arrowR" help={t('entry.signIn.goOnJoiningHelp')} onPress={() => ctx.go('join_offline')} />}>
        <Banner icon="people" title={t('entry.signIn.joiningTitle', { name: local.name })} body={t('entry.signIn.localHere')} />
      </Screen>
    );
  }
  // On a short phone the ways in below the fields must show, or show that they are there (UI audit, finding 27):
  // the language shares the ?'s line, the name sits beside a smaller mark, and the scroll bar shows.
  return (
    <Screen header={<HelpTop start={<LanguageChip />} />} bodyStyle={styles.signInBody} scrollBar>
      <View style={styles.brand}>
        <View style={styles.logo}><Ico name="book" size={22} color={C.white} /></View>
        {/* i18n-ignore: the app's name, the same in every language */}
        <Text style={styles.wordmark} accessibilityRole="header">LangQuest</Text>
      </View>
      {joining ? <Banner icon="people" title={t('entry.signIn.joinTitle')} body={t('entry.signIn.joinBody')} />
        : asking ? <Banner icon="people" title={t('entry.signIn.askTitle', { language: asking.languageName })} /> : null}
      {patternPeople.length > 0 ? (
        <>
          <PatternSignIn people={patternPeople} />
          <OrDivider />
        </>
      ) : null}
      {/* Two ways in that never combine (the demo's ADR-031): the fields, or a code. */}
      <Card>
        {/* In a browser the cursor starts here, so typing can start at once (LAN-138). A phone keeps its keyboard down: it would cover the other ways in. */}
        {/* The IDs are for the phone tests: on an iPhone a tap on the label above a field does not put the cursor in it. */}
        <Field label={t('entry.signIn.namePlaceholder')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" help={t('entry.signIn.nameHelp')}
          autoFocus={Platform.OS === 'web'} testID="sign-in-name" />
        {/* The button stays off until this can be an email or a sign-in name: say why. */}
        {nameNeedsFix(email) ? <Text style={txt.error}>{t('entry.signIn.nameHint')}</Text> : null}
        <Field label={t('entry.fields.password')} value={password} onChangeText={setPassword} secure autoCapitalize="none" help={t('entry.signIn.passwordHelp')}
          onSubmit={() => { if (ready && !busy) void submit(); }} testID="sign-in-password" />
        <LinkBtn label={t('entry.signIn.forgot')} help={t('entry.signIn.forgotHelp')} style={{ alignSelf: 'flex-end' }}
          onPress={() => ctx.go('forgot_password', email.trim() ? { email: email.trim() } : undefined)} />
        {error ? <Text style={txt.error} accessibilityRole="alert">{error}</Text> : null}
        <PrimaryBtn label={busy ? t('entry.shared.signingIn') : t('entry.signIn.button')} help={t('entry.signIn.buttonHelp')} onPress={() => void submit()} disabled={!ready || busy} />
        <LinkBtn label={t('entry.signIn.cantSignIn')} help={t('entry.signIn.cantSignInHelp')} expanded={stuck} onPress={() => setStuck(!stuck)}
          style={{ alignSelf: 'center' }} />
        {stuck ? <CantSignIn /> : null}
        <TermsLink ctx={ctx} i18nKey="entry.termsLine.signingIn" />
      </Card>
      <OrDivider />
      <GhostBtn label={t('entry.signIn.scanCode')} icon="qr" help={t('entry.signIn.scanCodeHelp')} onPress={() => ctx.go('scan_qr')} />
      <View style={styles.inline}>
        <Text style={txt.smMuted}>{t('entry.signIn.noAccount')}</Text>
        <LinkBtn label={t('entry.createAccount.button')} help={t('entry.signIn.createAccountHelp')} onPress={() => ctx.go('create_account')} />
      </View>
      <GhostBtn label={t('entry.signIn.browse')} icon="globe" help={t('entry.signIn.browseHelp')} onPress={() => ctx.go('explore_home')} />
      {ctx.canSwitchPersona ? (
        <LinkBtn label={t('entry.signIn.switchPersona')} color={C.muted} help={t('account.more.personaSub')} onPress={ctx.openDev} style={{ alignSelf: 'center' }} />
      ) : null}
    </Screen>
  );
}

/**
 * Can't sign in? The ways in that need no password: a code from someone on
 * their team, scanned with Scan a code below, or writing to us. A forgotten
 * password has its own link, Forgot password?, under the field.
 */
function CantSignIn() {
  return (
    <View style={styles.stuck}>
      <Banner icon="people" title={t('entry.signIn.stuckTitle')} />
      <LinkBtn label={t('entry.signIn.writeTo', { email: SUPPORT_EMAIL })} help={t('entry.signIn.writeToHelp')}
        onPress={() => void Linking.openURL(`mailto:${SUPPORT_EMAIL}`)} style={{ alignSelf: 'center' }} />
    </View>
  );
}

/**
 * Someone who signed out of this phone taps their picture, draws their
 * pattern and is back in, with no connection (decisions.md 168). Nobody is
 * named: a phone that is taken shows how many signed out here, never who.
 * `beforeSignIn` runs as the pattern is checked: Scan keeps the invite for
 * whoever signs in (LAN-197).
 */
function PatternSignIn(props: { people: { actorId: string; picture: number }[]; beforeSignIn?: () => Promise<void> }) {
  const [who, setWho] = useState<{ actorId: string; picture: number } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [padKey, setPadKey] = useState(0);
  // Too many tries: the pad is off until this time, and the screen counts down to it (UI audit, finding 32).
  const [until, setUntil] = useState(0);
  const now = useNow(until);
  const waiting = until > now;
  async function drew(dots: number[]) {
    if (!who) return;
    setBusy(true);
    setError('');
    try {
      if (isPattern(dots)) await props.beforeSignIn?.();
      const result = isPattern(dots) ? await signBackIn('pattern', patternSecret(dots), { actorId: who.actorId }) : { kind: 'wrong' as const };
      // In: App opens the app as them, and this screen goes.
      if (result.kind === 'ok') return;
      if (result.kind === 'wait') setUntil(Date.now() + result.ms);
      else setError(t('entry.lock.wrong'));
    } catch (e) {
      setError(failure('sign in with pattern', e));
    } finally {
      setBusy(false);
      setPadKey((k) => k + 1);
    }
  }
  return (
    <Card>
      {who ? (
        <>
          <ChosenPicture picture={who.picture} />
          <PatternPad onDone={(dots) => void drew(dots)} disabled={busy || waiting} error={!!error} resetKey={padKey} />
          {busy ? <Text style={[txt.smMuted, { textAlign: 'center' }]} accessibilityLiveRegion="polite">{t('entry.shared.signingIn')}</Text> : null}
          {waiting && !busy ? <Text style={[txt.error, { textAlign: 'center' }]} accessibilityRole="alert">{waitText(until - now)}</Text> : null}
          {error && !busy && !waiting ? <Text style={[txt.error, { textAlign: 'center' }]} accessibilityRole="alert">{error}</Text> : null}
          <LinkBtn label={t('entry.lock.notMe')} help={t('entry.lock.notMeHelp')} onPress={() => { setWho(null); setError(''); }} style={{ alignSelf: 'center' }} />
        </>
      ) : (
        <PictureGrid pictures={props.people.map((p) => p.picture)} onPick={(picture) => setWho(props.people.find((p) => p.picture === picture) ?? null)}
          help={t('entry.lock.pictureHelp')} />
      )}
    </Card>
  );
}

/** The time now, ticking each second until `until`, then still. */
function useNow(until: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= Date.now()) return;
    setNow(Date.now());
    const tick = setInterval(() => {
      const at = Date.now();
      setNow(at);
      if (at >= until) clearInterval(tick);
    }, 1000);
    return () => clearInterval(tick);
  }, [until]);
  return now;
}

// ---- Forgot password (docs/invites-and-accounts.md flow G, decision 200) ---------------------

/**
 * Someone who forgot their password asks for a link, sent to their own
 * email; it opens New password. The answer is the same whether or not the
 * address has an account (supabase/functions/password-reset). A looked-after
 * account has no email: its sign-in name gets the way back it already has, a
 * code from someone helping them (flow F).
 */
export function ForgotPassword(ctx: Ctx) {
  const given = ctx.params['email'] ?? '';
  const [email, setEmail] = useState(given);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [noEmail, setNoEmail] = useState(() => !given.includes('@') && isSignInName(given));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const typed = email.trim();
  const sent = sentTo !== null && sentTo === typed.toLowerCase();

  async function send() {
    setError('');
    if (!typed.includes('@')) {
      if (isSignInName(typed)) setNoEmail(true);
      else setError(t('entry.errors.badEmail'));
      return;
    }
    setBusy(true);
    try {
      const result = await askResetLink(typed);
      if (result.kind === 'error') setError(result.text);
      else setSentTo(typed.toLowerCase());
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen header={<Header title={t('entry.forgot.title')} onBack={ctx.back} />}>
      <Field label={t('entry.fields.email')} value={email} placeholder={t('entry.createAccount.emailPlaceholder')} keyboardType="email-address" autoCapitalize="none"
        help={t('entry.forgot.emailHelp')} onSubmit={() => { if (typed && !busy) void send(); }}
        onChangeText={(v) => { setEmail(v); setError(''); setNoEmail(false); }} />
      {noEmail ? (
        <>
          <Banner icon="people" title={t('entry.forgot.noEmailTitle')} body={t('entry.forgot.noEmailBody')} />
          <GhostBtn label={t('entry.signIn.scanCode')} icon="qr" help={t('entry.signIn.scanCodeHelp')} onPress={() => ctx.go('scan_qr')} />
        </>
      ) : (
        <>
          {sent ? <Banner icon="check" tone="green" title={t('entry.forgot.sentTitle')} body={t('entry.forgot.sentBody', { email: sentTo })} /> : null}
          {error ? <Text style={txt.error} accessibilityRole="alert">{error}</Text> : null}
          <PrimaryBtn label={busy ? t('entry.forgot.sending') : sent ? t('entry.forgot.sendAgain') : t('entry.forgot.send')} icon="send" help={t('entry.forgot.sendHelp')}
            busy={busy} disabled={!typed || busy} onPress={() => void send()} />
        </>
      )}
    </Screen>
  );
}

/**
 * A Forgot password link opened (useIncoming, or pasted on Scan a code):
 * type the new password, and it is set and this phone signed in. Signed in
 * already as that account, the phone stays signed in with the new password;
 * as someone else, their sign-in is left alone and only the password
 * changes. Setting it signs the account's other phones out (Supabase Auth);
 * their unsent work waits there until they sign in again. "A phone of mine
 * was lost or taken", off unless turned on, first revokes the person's
 * nearby keys (decisions.md 200, docs/nearby-sync-plan.md section 6). The
 * password is typed twice, as on Create Account and Edit Profile (LAN-304).
 */
export function NewPassword(ctx: Ctx) {
  const code = ctx.params['code'] ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [lost, setLost] = useState(false);
  const [error, setError] = useState(() => /^[0-9a-f]{64}$/.test(code) ? '' : t('entry.newPassword.expired'));
  const [expired, setExpired] = useState(() => !/^[0-9a-f]{64}$/.test(code));
  const [busy, setBusy] = useState(false);
  const [changedFor, setChangedFor] = useState<string | null>(null);
  const guest = ctx.session.isGuest;
  const holdsPasses = useHoldsPasses(guest ? null : ctx.session.actorId);
  const ready = password.length >= MIN_PASSWORD && confirm === password && !busy && !expired;

  // Opened from a link, there is nothing under this screen: Back leads where
  // the person would otherwise be, Sign In or their home (as Scan a code does).
  const alone = () => !(navRef.isReady() && navRef.canGoBack());
  const leave = () => { if (!alone()) ctx.back(); else if (guest) ctx.go('sign_in'); else ctx.home(); };

  async function choose() {
    setBusy(true);
    setError('');
    try {
      const result = await resetPassword(code, password, guest ? null : ctx.session.actorId, { acceptTerms: ctx.acceptTerms, toast: ctx.toast, isDev: ctx.isDev }, lost);
      if (result.kind === 'changed') setChangedFor(result.email);
      else if (result.kind === 'expired') { setExpired(true); setError(result.text); }
      else if (result.kind === 'error') setError(result.text);
      // Signed out, the new session starts the app over as this account; signed in, the same account carries on at home.
      else if (!guest) ctx.home();
    } finally {
      setBusy(false);
    }
  }

  if (changedFor) {
    return (
      <Screen header={<Header title={t('entry.newPassword.title')} onBack={leave} />}
        footer={<PrimaryBtn label={t('common.done')} icon="check" help={t('entry.newPassword.doneHelp')} onPress={() => ctx.home()} />}>
        <Banner icon="check" tone="green" title={t('entry.newPassword.changedTitle')} body={t('entry.newPassword.changedBody', { email: changedFor })} />
      </Screen>
    );
  }
  return (
    <Screen header={<Header title={t('entry.newPassword.title')} onBack={leave} />}>
      <Field value={password} onChangeText={setPassword} placeholder={t('entry.createAccount.passwordPlaceholder')}
        secure autoCapitalize="none" help={t('entry.newPassword.fieldHelp')} onSubmit={() => { if (ready) void choose(); }} />
      <Field value={confirm} onChangeText={setConfirm} placeholder={t('entry.createAccount.confirmPlaceholder')} accessibilityLabel={t('entry.createAccount.confirmLabel')}
        secure autoCapitalize="none" help={t('entry.createAccount.confirmHelp')} onSubmit={() => { if (ready) void choose(); }} />
      {/* The placeholder that says so is gone once typing starts: say why the button stays off. */}
      {password.length > 0 && password.length < MIN_PASSWORD ? <Text style={txt.error}>{t('entry.createAccount.tooShort')}</Text> : null}
      {confirm.length > 0 && password !== confirm ? <Text style={txt.error}>{t('entry.createAccount.mismatch')}</Text> : null}
      {!expired ? (
        <Group>
          <Row icon="phone" label={t('entry.newPassword.lost')} sub={t('entry.newPassword.lostSub')} role="switch" checked={lost} disabled={busy}
            onPress={() => setLost((on) => !on)} last />
        </Group>
      ) : null}
      {/* A lost phone's revoked key strands newcomers let in from it whose first contact has not happened (docs/nearby-sync-plan.md 14.3). */}
      {!expired && lost && holdsPasses ? <Banner icon="warning" tone="amber" title={t('entry.newPassword.lostLetIn')} /> : null}
      {error ? <Text style={txt.error} accessibilityRole="alert">{error}</Text> : null}
      {expired ? (
        <GhostBtn label={t('entry.newPassword.newLink')} icon="send" help={t('entry.newPassword.newLinkHelp')} onPress={() => ctx.go('forgot_password')} />
      ) : (
        <PrimaryBtn label={busy ? (guest ? t('entry.shared.signingIn') : t('entry.newPassword.changing')) : guest ? t('entry.newPassword.button') : t('entry.newPassword.changeButton')} icon="check"
          help={guest ? t('entry.newPassword.buttonHelp') : t('entry.newPassword.changeHelp')} busy={busy} disabled={!ready} onPress={() => void choose()} />
      )}
      {guest && !expired ? <TermsLink ctx={ctx} i18nKey="entry.termsLine.signingIn" /> : null}
    </Screen>
  );
}

/** The line that says doing this accepts the terms, with the terms one tap away (ADR-022). */
function TermsLink(props: { ctx: Ctx; i18nKey: 'entry.termsLine.signingIn' | 'entry.termsLine.joining' | 'entry.termsLine.creating' }) {
  const spot = useHelpSpot(t('entry.terms.title'), t('entry.termsLine.readHelp'), () => props.ctx.go('terms_privacy'));
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="link" style={({ pressed }) => [styles.termsLine, pressed && { opacity: 0.7 }]}>
      <Text style={[txt.xs, { textAlign: 'center' }]}>
        <Trans i18nKey={props.i18nKey} components={{ b: <Text style={styles.termsLink} /> }} />
      </Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

// ---- Terms & Privacy (AUTH-1) ----------------------------------------------------------------

/**
 * What is not allowed, as the terms list it. Google Play asks that terms
 * forbid objectionable content and are accepted before anyone posts
 * (decisions.md 48); signing in accepts them (TERMS_VERSION).
 */
function notAllowed(): string[] {
  return [
    t('entry.terms.rules.hate'),
    t('entry.terms.rules.harassment'),
    t('entry.terms.rules.sexual'),
    t('entry.terms.rules.violence'),
    t('entry.terms.rules.illegal'),
    t('entry.terms.rules.privateInfo'),
    t('entry.terms.rules.impersonation'),
    t('entry.terms.rules.spam'),
    t('entry.terms.rules.hacking')
  ];
}

/** A page to read; accepting is the line under Sign In (ADR-022). */
export function TermsPrivacy(ctx: Ctx) {
  return (
    <Screen header={<Header title={t('entry.terms.title')} onBack={ctx.back} />}>
      <Card>
        <Text style={txt.h3}>{t('entry.terms.termsTitle')}</Text>
        <Text style={txt.xs}>{t('entry.terms.updated', { date: TERMS_VERSION })}</Text>
        <Text style={txt.bodyMuted}>{t('entry.terms.intro')}</Text>
        <Text style={txt.bodyMuted}>{t('entry.terms.yourWork')}</Text>
        <Text style={txt.bodyMuted}>{t('entry.terms.licenses')}</Text>
      </Card>
      <Card>
        <Text style={txt.h3}>{t('entry.terms.notAllowedTitle')}</Text>
        <Text style={txt.bodyMuted}>{t('entry.terms.notAllowedLead')}</Text>
        {notAllowed().map((rule) => (
          <View key={rule} style={styles.rule}>
            <Text style={txt.bodyMuted}>{'\u2022'}</Text>
            <Text style={[txt.bodyMuted, { flex: 1 }]}>{rule}</Text>
          </View>
        ))}
      </Card>
      <Card>
        <Text style={txt.h3}>{t('entry.terms.reportingTitle')}</Text>
        <Text style={txt.bodyMuted}>{t('entry.terms.reporting')}</Text>
        <Text style={txt.bodyMuted}>{t('entry.terms.enforcement')}</Text>
      </Card>
      <Card>
        <Text style={txt.h3}>{t('entry.terms.privacyTitle')}</Text>
        <Text style={txt.bodyMuted}>{t('entry.terms.privacy')}</Text>
        <LinkBtn label={t('entry.terms.readFull')} help={t('entry.terms.readFullHelp')} onPress={() => void Linking.openURL(PRIVACY_URL)} />
      </Card>
    </Screen>
  );
}

// ---- What is LangQuest? (ONB-2) ---------------------------------------------------------------

/**
 * Three cards of one sentence each, reached from the welcome or Settings;
 * Done goes back to whichever. No Listen button: there is no text-to-speech
 * here, and the real app will play prompts recorded in the team's language.
 */
export function Vision(ctx: Ctx) {
  const [step, setStep] = useState(0);
  const current = VISION_STEPS[step]!;
  const last = step === VISION_STEPS.length - 1;
  // A phone's Back goes back a card, as the header's arrow does (decision 137).
  useHardwareBack(step > 0, () => setStep(step - 1));
  return (
    <Screen page={String(step)}
      header={<Header title={t('entry.vision.title')} sub={t('entry.vision.step', { current: step + 1, total: VISION_STEPS.length })} onBack={step === 0 ? ctx.back : () => setStep(step - 1)}
        {...(step > 0 ? { backHelp: t('entry.vision.backHelp') } : {})} />}
      footer={<PrimaryBtn label={last ? t('common.done') : t('common.next')} help={last ? t('help.details.done') : t('entry.vision.nextHelp')}
        onPress={last ? ctx.back : () => setStep(step + 1)} />}
      bodyStyle={styles.visionBody}
    >
      <HelpInfo label={t('entry.vision.step', { current: step + 1, total: VISION_STEPS.length })} detail={t('entry.vision.segmentsHelp')}>
        <Segments total={VISION_STEPS.length} done={(i) => i < step} current={step} />
      </HelpInfo>
      <View style={styles.visionCard}>
        <View style={styles.visionIcon}><Ico name={current.icon} size={48} color={C.primary} /></View>
        <Text style={[txt.h2, { textAlign: 'center' }]} accessibilityRole="header">{current.title}</Text>
        <Text style={[txt.bodyMuted, { textAlign: 'center' }]}>{current.body}</Text>
      </View>
    </Screen>
  );
}

// ---- Explore (AUTH-6) --------------------------------------------------------------------

const EXPLORE_STEP = 25;

/** Where a refreshed list is: still loading, refreshed (or not asked), or showing what was saved. */
type Refresh = 'loading' | 'fresh' | 'stale';

/** What to say over a refreshed list: loading, or that it could not refresh. */
function refreshMessage(r: Refresh): string {
  return r === 'loading' ? t('common.loading') : r === 'stale' ? t('entry.explore.stale') : '';
}

/**
 * A server list shown at once from what this device saved, then refreshed.
 * The state says what to say over it (refreshMessage); `reload` asks again.
 */
function useRefreshed<T>(where: string, cached: () => Promise<T[]>, fresh: () => Promise<T[]>, enabled = true): [T[], Refresh, () => void] {
  const [rows, setRows] = useState<T[]>([]);
  const [message, setMessage] = useState<Refresh>(enabled ? 'loading' : 'fresh');
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void (async () => {
      const saved = await cached().catch((e: unknown) => { reportError(`${where} cache`, e); return []; });
      if (active) setRows(saved);
      try {
        const latest = await fresh();
        if (active) { setRows(latest); setMessage('fresh'); }
      } catch (e) {
        // Offline or the server is away: expected, and said on screen.
        noteExpected(`${where} refresh`, e);
        if (active) setMessage('stale');
      }
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The loaders are module functions; only whether to load, and asking again, can change
  }, [enabled, asked]);
  const reload = () => { setMessage('loading'); setAsked((n) => n + 1); };
  return [rows, message, reload];
}

/**
 * Organizations that list their work publicly, without an account: name,
 * languages, progress. Each card says what tapping it does (UI audit,
 * finding 33): a member asks to join; a guest signs in first, and the
 * language waits on this device so they are not asked to find it again.
 */
export function ExploreHome(ctx: Ctx) {
  const [listed, refresh] = useRefreshed('explore', cachedPublicLanguages, publicLanguages);
  const guest = ctx.session.isGuest;
  // A card names its organization, so the screen that asks it is no surprise (UI audit, finding 65).
  // Organizations are listed to signed-in people only (decisions.md 66), so a guest sees languages alone.
  // i18n-ignore: 'explore organizations' is the log label for this list's failures
  const [orgs] = useRefreshed('explore organizations', cachedListedOrganizations, listedOrganizations, !guest);
  const orgName = (orgId: string) => orgs.find((o) => o.org_id === orgId)?.name;
  const message = refreshMessage(refresh);
  const [shown, setShown] = useState(EXPLORE_STEP);
  const ask = (p: { org_id: string; name: string }) => {
    if (guest) { void holdAsk({ orgId: p.org_id, languageName: p.name }).then(() => ctx.go('sign_in')); return; }
    const name = orgName(p.org_id);
    ctx.go('request_access', { orgId: p.org_id, languageName: p.name, ...(name ? { orgName: name } : {}) });
  };
  return (
    <Screen header={<Header title={t('entry.explore.title')} onBack={ctx.back}
      action={guest ? <SmallBtn label={t('entry.signIn.button')} tone="primary" help={t('entry.explore.signInHelp')} onPress={() => ctx.go('sign_in')} /> : undefined} />}>
      {message ? <Banner icon="cloud" title={message} /> : null}
      {listed.length ? <SectionLabel label={t('entry.explore.listed')} /> : null}
      {listed.slice(0, shown).map((p) => {
        const pct = Math.round(p.translated_pct);
        // A license this build does not know yet is simply not shown.
        const license = isLicense(p.license) ? { ...licenseText(p.license), terms: LICENSE_INFO[p.license].terms } : null;
        const sub = [p.code, orgName(p.org_id)].filter(Boolean).join(' · ');
        return (
          <HelpRow key={`${p.org_id}:${p.language_id}`} of="entry.listedLanguage">
            <Card accessibilityLabel={t('entry.explore.cardLabel', { name: p.name, percent: formatPercent(pct) })}
              help={guest ? t('entry.explore.cardGuestHelp') : t('entry.explore.cardHelp')} onPress={() => ask(p)}>
              <View style={{ gap: 2 }}>
                <Text style={txt.h3}>{p.name}</Text>
                {sub ? <Text style={txt.smMuted}>{sub}</Text> : null}
              </View>
              {license ? <View style={{ flexDirection: 'row' }}><Badge label={`${license.name} · ${license.short}`} tone={license.terms.outsidersMayView ? 'green' : 'default'} /></View> : null}
              <ProgressBar value={pct} />
              <View style={styles.between}>
                <Text style={txt.xs}>{t('entry.explore.recorded')}</Text>
                <Text style={[txt.xsStrong, { color: C.primary }]}>{formatPercent(pct)}</Text>
              </View>
              {/* What tapping does, drawn as the card's own button: the whole card is the one control. */}
              <View style={styles.cardAction}>
                <Text style={[txt.link, { fontSize: 16 }]}>{guest ? t('entry.explore.signInToAsk') : t('entry.request.askToJoin')}</Text>
                <Ico name="right" size={18} color={C.primary} />
              </View>
            </Card>
          </HelpRow>
        );
      })}
      <ShowMore remaining={listed.length - shown} step={EXPLORE_STEP} onMore={() => setShown(shown + EXPLORE_STEP)} />
      {!listed.length && !message ? <EmptyState icon="globe" title={t('entry.explore.emptyTitle')} sub={t('entry.explore.emptySub')} /> : null}
    </Screen>
  );
}

// ---- Create Account (AUTH-2) ------------------------------------------------------------------------

export function CreateAccount(ctx: Ctx) {
  // Joining by invite as a new person, when the invite needs a name (a group invite).
  if (ctx.params['as'] === 'new') return <NewPerson {...ctx} />;
  return <EmailAccount {...ctx} />;
}

/**
 * A new person joining by an invite that does not name them (a group invite,
 * or an older one): their name, and nothing else. No email, no password: the
 * invite makes the account and the phone stays signed in (decisions.md 59).
 */
function NewPerson(ctx: Ctx) {
  const [name, setName] = useState(ctx.params['name'] ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function join() {
    setBusy(true);
    setError('');
    // Joining accepts the terms, as creating an account does (AUTH-1).
    const refused = await ctx.invite.joinAsNew(name.trim(), (id) => ctx.acceptTerms(id));
    // Signed in: the session starts the app over as this account.
    if (refused) { setError(refused.message); setBusy(false); }
  }

  return (
    <Screen
      header={<Header title={t('entry.newPerson.title')} onBack={ctx.back} />}
      footer={<PrimaryBtn label={busy ? t('entry.shared.joining') : t('entry.shared.join')} icon="check" help={t('entry.newPerson.joinHelp')}
        onPress={() => void join()} disabled={!name.trim() || busy} />}
    >
      <Text style={txt.bodyMuted}>{t('entry.newPerson.intro')}</Text>
      <Field label={t('entry.fields.yourName')} value={name} onChangeText={setName} placeholder={t('entry.fields.yourName')} autoCapitalize="words"
        help={t('entry.newPerson.nameHelp')} />
      {error ? <Text style={txt.error} accessibilityRole="alert">{error}</Text> : null}
      <TermsLink ctx={ctx} i18nKey="entry.termsLine.joining" />
    </Screen>
  );
}

/**
 * An account with an email, or an invite instead: two doors that never
 * combine (the demo's ADR-031). The fields and their button come first, then
 * "or", then the scanner. Scanning takes nothing typed above it.
 */
function EmailAccount(ctx: Ctx) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const { busy, error, checkEmail, run } = useAuthStep();
  const ready = createAccountReady(email, password, confirm);
  const create = () => run(() => createAccountWithEmail(email, password, { acceptTerms: ctx.acceptTerms, toast: ctx.toast, isDev: ctx.isDev }));
  // Come from a scanned invite (LAN-137): it is kept, and joins this account once it is signed in.
  const joining = ctx.invite.held?.claim.kind === 'next-account';

  if (checkEmail) {
    return (
      <Screen header={<Header title={t('entry.createAccount.title')} onBack={ctx.back} />}>
        <EmptyState icon="check" title={t('entry.createAccount.createdTitle')}
          sub={t(joining ? 'entry.createAccount.createdSubJoining' : 'entry.createAccount.createdSub', { email: email.trim() })} />
      </Screen>
    );
  }

  return (
    <Screen header={<Header title={t('entry.createAccount.title')} onBack={ctx.back} />}>
      {joining ? <Banner icon="people" title={t('entry.createAccount.joinTitle')} body={t('entry.createAccount.joinBody')} /> : null}
      <Field label={t('entry.fields.email')} value={email} onChangeText={setEmail} placeholder={t('entry.createAccount.emailPlaceholder')} keyboardType="email-address" autoCapitalize="none"
        help={t('entry.createAccount.emailHelp')} />
      <Field label={t('entry.fields.password')} value={password} onChangeText={setPassword} placeholder={t('entry.createAccount.passwordPlaceholder')} secure autoCapitalize="none"
        help={t('entry.createAccount.passwordHelp')} />
      <Field label={t('entry.createAccount.confirmLabel')} value={confirm} onChangeText={setConfirm} placeholder={t('entry.createAccount.confirmPlaceholder')} secure autoCapitalize="none"
        help={t('entry.createAccount.confirmHelp')} />
      {/* The placeholder that says so is gone once typing starts: say why the button stays off. */}
      {password.length > 0 && password.length < MIN_PASSWORD ? <Text style={txt.error}>{t('entry.createAccount.tooShort')}</Text> : null}
      {confirm.length > 0 && password !== confirm ? <Text style={txt.error}>{t('entry.createAccount.mismatch')}</Text> : null}
      {error ? <Text style={txt.error} accessibilityRole="alert">{error}</Text> : null}
      <PrimaryBtn label={busy ? t('entry.shared.creating') : t('entry.createAccount.button')} help={t('entry.createAccount.buttonHelp')} onPress={() => void create()} disabled={!ready || busy} />
      <TermsLink ctx={ctx} i18nKey="entry.termsLine.creating" />
      {/* With an invite already kept, scanning one is not the other way in. */}
      {joining ? null : (
        <>
          <OrDivider />
          <GhostBtn label={t('entry.createAccount.scanInvite')} icon="qr" help={t('entry.createAccount.scanInviteHelp')} onPress={() => ctx.go('scan_qr')} />
          <Text style={[txt.xs, { textAlign: 'center' }]}>{t('entry.createAccount.scanHint')}</Text>
        </>
      )}
    </Screen>
  );
}

// ---- Scan QR (AUTH-3, ADR-028) -------------------------------------------------------------------------

/**
 * The one scanner (docs/invites-and-accounts.md). It reads both kinds of
 * key: an invite, which it holds and then asks who is joining, and a helper's
 * sign-in key, which signs the person straight in (decisions.md 59). It never
 * remembers an invite itself: the held invite (ctx.invite) survives this
 * screen, sign-up and restarts. What the card says comes from the server's
 * preview only. On a phone the camera starts by itself.
 */
export function ScanQr(ctx: Ctx) {
  const { invite } = ctx;
  const [signinCode, setSigninCode] = useState<string | null>(() => {
    const k = parseKey(ctx.params['code'] ?? '');
    return k?.kind === 'signin' ? k.code : null;
  });
  const [text, setText] = useState('');
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const scanned = useRef(false);
  const autoStarted = useRef(false);
  // A disguised phone's cover in front of this screen: no camera behind it (scanCameraModel.ts, decisions.md 171).
  const { covered } = useAppCovered();
  // A Let someone in link opened from outside the app by someone already on this phone (routingModel `joinLinkRoute`).
  const [error, setError] = useState(() => (parseKey(ctx.params['code'] ?? '')?.kind === 'join' && !ctx.session.isGuest ? t('entry.scan.joinNotGuest') : ''));
  const [localBusy, setLocalBusy] = useState(false);
  const [localDone, setLocalDone] = useState('');
  const guest = ctx.session.isGuest;
  const held = ctx.session.isLocal ? null : invite.held ?? null;

  // A link opens this screen on its own (flow D), with nothing under it to go
  // back to: Back then leads where the person would otherwise be, Sign In or
  // their home, and the held invite stays held. Android's Back does the same
  // on any screen with nothing under it (shell/useRootBack.ts).
  const alone = () => !(navRef.isReady() && navRef.canGoBack());
  const leave = () => { if (!alone()) ctx.back(); else if (guest) ctx.go('sign_in'); else ctx.home(); };

  // What the server says about the held key; null when it cannot be asked.
  const { preview, asked } = useInvitePreview(invite);

  // Nothing read yet: open the camera, so pointing it is the only step; under a cover, once the code lifts it.
  useEffect(() => {
    const step = cameraOnOpen({ decided: autoStarted.current, web: Platform.OS === 'web', covered, permission, held: !!held, signinCode: !!signinCode });
    if (step === 'later') return;
    autoStarted.current = true;
    if (step === 'start') setScanning(true);
    else if (step === 'ask') void requestPermission().then((r) => { if (r.granted) setScanning(true); });
  }, [permission, held, signinCode, requestPermission, covered]);

  async function read(value: string) {
    const key = parseKey(value);
    if (!key) { setError(t('entry.scan.notCode')); return false; }
    setError('');
    if (key.kind === 'signin') { setSigninCode(key.code); return true; }
    if (key.kind === 'reset') { ctx.go('new_password', { code: key.code }); return true; }
    setSigninCode(null);
    // A teammate's Let someone in code (docs/nearby-sync-plan.md 14.1, 3) is no invite: it is held for joining their phone.
    if (key.kind === 'join') {
      holdJoinCode(key);
      if (guest) ctx.go('join_offline');
      else setError(t('entry.scan.joinNotGuest'));
      return true;
    }
    // Someone let in offline whose join was refused: an invite from someone with Invite lets this same id in (14.1, 6 "After").
    if (ctx.session.isLocal) {
      setLocalBusy(true);
      try {
        const status = await ctx.firstContact.joinWithToken(key.token);
        setLocalDone(status.kind === 'refused' ? t(refusalWords(status.status)) : status.kind === 'needsCode' ? t('account.me.local.needsCode', { name: status.signInName })
          : t('entry.scan.localJoined'));
      } finally {
        setLocalBusy(false);
      }
      return true;
    }
    await invite.scan(key);
    return true;
  }

  function toggleCamera() {
    if (scanning) { setScanning(false); return; }
    void (async () => {
      const result = permission?.granted ? permission : await requestPermission();
      if (result.granted) { scanned.current = false; setError(''); setScanning(true); }
      else setError(t('entry.scan.cameraOff'));
    })();
  }

  const card = inviteCard(preview);
  const { dead, alreadyIn, named } = scanVerdict(preview, invite.status);
  const claimedHere = held?.claim.kind === 'next-account';
  const me = useDisplayNames(ctx.session.actorId)[ctx.session.actorId]
    ?? signInName(ctx.session.email) ?? ctx.session.email?.split('@')[0] ?? null;
  const joining = invite.status.kind === 'joining';
  // People who signed out of this phone join with their own account: a picture and its pattern (LAN-197).
  const people = usePatternPeople();
  const choosing = guest && !!held && !dead && !alreadyIn && !signinCode && people.length > 0;

  async function joinNamed() {
    setError('');
    const refused = await invite.joinAsNew(undefined, (id) => ctx.acceptTerms(id));
    if (!refused) return; // signed in: the session starts the app over as this account
    if (refused.needsName) ctx.go('create_account', { as: 'new', name: '' });
    else setError(refused.message);
  }

  // A new person joins through the server: with no connection the button says it waits for one, and stays
  // off, rather than taking their name and then refusing it (UI audit, finding 28; invites-and-accounts.md flow E).
  // The preview is asked again by itself, so the button comes on when a connection does.
  const offline = guest && !!held && asked && !preview;
  let footer: ReactNode = null;
  if (signinCode) footer = null;
  else if (held && !dead && !alreadyIn) {
    footer = guest ? (
      <>
        {offline ? (
          <PrimaryBtn label={t('entry.scan.joinWhenConnected')} icon="cloud" disabled help={t('entry.scan.joinWhenConnectedHelp')} onPress={() => {}} />
        ) : named ? (
          <PrimaryBtn label={joining ? t('entry.shared.joining') : t('entry.shared.joinAs', { name: firstName(named) || named })} icon="check" busy={joining} disabled={joining}
            help={t('entry.scan.joinAsHelp')} onPress={() => void joinNamed()} />
        ) : (
          <PrimaryBtn label={choosing ? t('entry.scan.someoneNew') : t('entry.shared.join')} icon={choosing ? 'plus' : 'check'} disabled={joining}
            help={choosing ? t('entry.scan.someoneNewHelp') : t('entry.scan.joinHelp')}
            // A group invite's label names the group, not the person: they type their own name
            // (an empty name, so no earlier visit's name carries over).
            onPress={() => ctx.go('create_account', { as: 'new', name: '' })} />
        )}
        <GhostBtn label={t('entry.scan.haveAccount')} disabled={joining} help={t('entry.scan.haveAccountHelp')} onPress={() => void invite.choose('next-account').then(() => ctx.go('sign_in'))} />
        {/* A new account with an email and password, then the invite joins it, as it does an account already made (LAN-137). */}
        <GhostBtn label={t('entry.scan.emailAccount')} disabled={joining} help={t('entry.scan.emailAccountHelp')} onPress={() => void invite.choose('next-account').then(() => ctx.go('create_account'))} />
      </>
    ) : (
      <>
        <PrimaryBtn label={joining ? t('entry.shared.joining') : me ? t('entry.shared.joinAs', { name: me }) : t('entry.scan.joinAsYou')} icon="check"
          busy={joining} disabled={invite.status.kind !== 'idle' && invite.status.kind !== 'dead'}
          help={t('entry.scan.joinAsMeHelp')} onPress={() => void invite.choose('me')} />
        <GhostBtn label={me ? t('entry.scan.notMe', { name: me }) : t('entry.scan.notYou')} help={t('entry.scan.notMeHelp')} onPress={() => ctx.go('sign_out_confirm')} />
      </>
    );
  }

  return (
    <Screen
      header={<Header title={t('entry.scan.title')} sub={signinCode ? t('entry.scan.subSignIn') : guest ? t('entry.scan.subGuest') : t('entry.scan.subMember')} onBack={leave} />}
      footer={footer}
    >
      {signinCode ? <SignInKey ctx={ctx} code={signinCode} onCancel={() => setSigninCode(null)} /> : (
        <>
          <View style={styles.viewfinder}>
            {cameraShows(scanning, !!permission?.granted, covered) ? (
              <CameraView style={StyleSheet.absoluteFill} facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={({ data }) => {
                  if (scanned.current) return;
                  if (!parseKey(data)) { setError(t('entry.scan.notQr')); return; }
                  scanned.current = true;
                  setScanning(false);
                  void read(data);
                }} />
            ) : (
              <Ico name={held ? 'check' : 'qr'} size={72} color={held ? C.green : C.faint} />
            )}
            {(['tl', 'tr', 'bl', 'br'] as const).map((k) => (
              <View key={k} style={[touches.none, styles.corner, {
                borderColor: held ? C.soft : C.white,
                ...(k[0] === 't' ? { top: 16, borderTopWidth: 3 } : { bottom: 16, borderBottomWidth: 3 }),
                ...(k[1] === 'l' ? { left: 16, borderLeftWidth: 3 } : { right: 16, borderRightWidth: 3 })
              }]} />
            ))}
            <Text style={styles.viewfinderHint}>
              {scanning ? t('entry.scan.hintPoint') : held ? t('entry.scan.hintRead') : t('entry.scan.hintTap')}
            </Text>
          </View>
          {held ? (
            <Card>
              <View style={styles.optionRow}>
                <View style={styles.tile}><Ico name="people" size={24} color={C.primary} /></View>
                <View style={{ flex: 1 }}>
                  {/* Whoever scans sees the blue check of the organization they are joining (decisions.md 173). */}
                  <OrgLine text={card.title} orgName={preview?.orgName} orgId={preview?.orgId} style={[txt.body, { fontWeight: '700' }]} />
                  {card.detail ? <OrgLine text={card.detail} orgName={preview?.orgName} orgId={preview?.orgId} style={txt.smMuted} /> : null}
                  {card.from ? <Text style={txt.xs}>{t('entry.scan.from', { name: card.from })}</Text> : null}
                  {!preview ? <Text style={txt.xs}>{t('entry.scan.roleWhenConnected')}</Text> : null}
                </View>
              </View>
            </Card>
          ) : null}
          {choosing ? (
            <>
              <SectionLabel label={t('entry.scan.whoJoins')} />
              <PatternSignIn people={people} beforeSignIn={() => invite.choose('next-account')} />
            </>
          ) : null}
          {/* A new person joins through the server, so say so before they type a name (docs/invites-and-accounts.md flow E). */}
          {offline ? <Banner icon="cloud" title={t('entry.invite.needsConnection')} /> : null}
          {dead ? <Banner icon="flag" tone="amber" title={t('entry.scan.deadTitle')} body={dead} /> : null}
          {alreadyIn ? <Banner icon="check" tone="green" title={t('entry.scan.alreadyTitle')} body={t('entry.scan.alreadyBody')} /> : null}
          {invite.status.kind === 'waiting' ? (
            <Banner icon="cloud" title={t('entry.shared.savedOnDevice')} body={t('entry.scan.waitingBody')} />
          ) : null}
          {guest && claimedHere && !joining ? (
            <Text style={txt.xs}>{t('entry.scan.savedForSignIn')}</Text>
          ) : null}
          {guest && held && !dead && !alreadyIn ? <TermsLink ctx={ctx} i18nKey="entry.termsLine.joining" /> : null}
          <GhostBtn label={scanning ? t('entry.scan.stopCamera') : held ? t('entry.scan.scanDifferent') : t('entry.scan.scanQr')} icon="camera"
            help={scanning ? t('entry.scan.stopCameraHelp') : held ? t('entry.scan.scanDifferentHelp') : t('entry.scan.scanQrHelp')} onPress={toggleCamera} />
          <Field label={t('entry.scan.pasteLabel')} value={text} autoCapitalize="none" placeholder={t('entry.scan.pastePlaceholder')} help={t('entry.scan.pasteHelp')}
            onChangeText={(v) => {
              // More than one character at once is a paste (or a scanner typing): say when it is not a code.
              const pasted = v.trim().length - text.trim().length > 1;
              setText(v);
              setError('');
              if (parseKey(v)) void read(v).then((ok) => { if (ok) setText(''); });
              else if (pasted) setError(t('entry.scan.notCode'));
            }} />
          {held && (dead || alreadyIn) ? <LinkBtn label={t('entry.scan.clearInvite')} color={C.muted} help={t('entry.scan.clearInviteHelp')} onPress={() => void invite.drop()} style={{ alignSelf: 'center' }} /> : null}
          {held && !dead && !alreadyIn && !guest ? <LinkBtn label={t('common.notNow')} color={C.muted} help={t('entry.scan.notNowHelp')} onPress={() => void invite.drop().then(ctx.home)} style={{ alignSelf: 'center' }} /> : null}
          {localBusy ? <Text style={txt.sm}>{t('entry.shared.joining')}</Text> : null}
          {localDone ? <Banner icon="info" title={localDone} /> : null}
          {error ? <Text style={txt.error} accessibilityRole="alert">{error}</Text> : null}
        </>
      )}
    </Screen>
  );
}

/**
 * A helper's sign-in key (flow F, decisions.md 59): it signs the person
 * straight in, with nothing to type, and Settings later says who helped.
 * Only for someone signed out; a signed-in phone would otherwise hand its
 * own session over by surprise.
 */
function SignInKey(props: { ctx: Ctx; code: string; onCancel: () => void }) {
  const { ctx } = props;
  const { busy, error, run } = useAuthStep();
  // Someone let in offline whose key sign-in is over signs in with a helper's code made for them (docs/nearby-sync-plan.md 14.1, 6).
  if (!ctx.session.isGuest && !ctx.session.isLocal) {
    // The way out it asks for, on the screen that asks (UI audit, finding 34): the helper's code is still there to scan after.
    return (
      <>
        <Banner icon="lock" title={t('entry.signInKey.notGuestTitle')} body={t('entry.signInKey.notGuestBody')} />
        <GhostBtn label={t('entry.scan.notYou')} help={t('entry.signInKey.signOutHelp')} onPress={() => ctx.go('sign_out_confirm')} />
        <LinkBtn label={t('entry.signInKey.scanElse')} help={t('entry.signInKey.scanElseHelp')} onPress={props.onCancel} style={{ alignSelf: 'center' }} />
      </>
    );
  }
  const go = () => run(() => signInWithKey(props.code, { acceptTerms: ctx.acceptTerms, toast: ctx.toast, isDev: ctx.isDev }));
  return (
    <>
      <Banner icon="lock" title={t('entry.signInKey.title')} body={t('entry.signInKey.body')} />
      {error ? <Text style={txt.error} accessibilityRole="alert">{error}</Text> : null}
      <PrimaryBtn label={busy ? t('entry.shared.signingIn') : t('entry.signInKey.button')} icon="check" busy={busy} disabled={busy} help={t('entry.signInKey.buttonHelp')} onPress={() => void go()} />
      <LinkBtn label={t('common.cancel')} color={C.muted} help={t('entry.signInKey.cancelHelp')} onPress={props.onCancel} style={{ alignSelf: 'center' }} />
    </>
  );
}

// ---- What brings you here? (AUTH-4, AUTH-5) ---------------------------------------------------------

// Join your team (demo ADR-040): scanning a teammate's code first, the way most people arrive;
// finding a listed organization (decision 66); starting a new one; looking around last.
function intents(): { to: 'create_org' | 'request_access' | 'scan_qr' | 'explore_home'; icon: IconName; label: string; sub: string; help?: string }[] {
  return [
    { to: 'scan_qr', icon: 'qr', label: t('entry.intent.scanTitle'), sub: t('entry.intent.scanSub'), help: t('entry.intent.scanHelp') },
    { to: 'request_access', icon: 'search', label: t('entry.intent.findTitle'), sub: t('entry.intent.findSub'), help: t('entry.intent.findHelp') },
    { to: 'create_org', icon: 'building', label: t('entry.intent.startTitle'), sub: t('entry.intent.startSub'), help: t('entry.intent.startHelp') },
    { to: 'explore_home', icon: 'globe', label: t('entry.intent.lookTitle'), sub: t('entry.intent.lookSub') }
  ];
}

/**
 * Someone with no organization lands here (NAV-2). After asking to join
 * one, it says who they are waiting for (AUTH-5) and keeps the other ways
 * in underneath.
 */
export function IntentChooser(ctx: Ctx) {
  const actions = useAccountActions(ctx.session.actorId);
  const waiting = latestRequest(actions);
  // The name Explore knew, else a neutral phrase: never the org's id.
  const waitingFor = waiting && typeof waiting.payload.orgName === 'string' ? waiting.payload.orgName : null;
  const askedLine = waitingFor ? t('entry.shared.askedOrg', { org: waitingFor }) : t('entry.shared.askedUnknown');
  const [error, setError] = useState('');
  // Once the server has it, watch for the answer: admitted opens the
  // organization; turned away says so (useRequestOutcome).
  const sentTo = waiting?.status === 'sent' && typeof waiting.payload.orgId === 'string'
    ? { id: waiting.id, orgId: waiting.payload.orgId } : null;
  const outcome = useRequestOutcome(ctx.session.actorId, sentTo);
  const joinedOrg = outcome.kind === 'joined' ? outcome.orgId : null;
  const declined = outcome.kind === 'declined';
  const { openOrganization } = ctx;
  useEffect(() => {
    if (!joinedOrg) return;
    openOrganization(joinedOrg).catch((e: unknown) => setError(failureMessage('open joined organization', e)));
  }, [joinedOrg, openOrganization]);
  // Sign out goes through the same confirmation as Me: it says what waits, and a
  // phone hands it over (NOORG-004, decision 60).
  const me = useDisplayNames(ctx.session.actorId)[ctx.session.actorId];
  const first = me?.split(/\s+/)[0];
  // A Global Viewer's way in comes first; they may join or start an organization too (decisions.md 158).
  const globalViewer = useGlobalViewer(ctx.session.actorId, !ctx.session.isGuest).access;
  const gvActive = globalViewer !== null && globalViewer !== 'revoked';
  const lead = !waiting && !gvActive;
  const main = intents().filter((o) => o.to !== 'explore_home');
  // A language tapped on Explore before signing in: ask its organization now (heldAskModel.ts). Once, as the screen opens.
  const { go } = ctx;
  const tookAsk = useRef(false);
  useEffect(() => {
    if (tookAsk.current) return;
    tookAsk.current = true;
    void takeHeldAsk().then((ask) => { if (ask && !waiting) go('request_access', { orgId: ask.orgId, languageName: ask.languageName }); });
  }, [go, waiting]);
  return (
    <Screen header={<Header title={waiting && !declined ? askedLine : t('entry.intent.title')} {...(first && !waiting ? { sub: t('entry.welcome.greeting', { name: first }) } : {})} />}
      footer={<QuietLinks items={[{ label: t('entry.intent.lookTitle'), icon: 'globe', help: t('entry.intent.lookHelp'), onPress: () => ctx.go('explore_home') }]} />}>
      {/* An invite being used right now, or waiting for a connection (docs/invites-and-accounts.md). */}
      {/* A revoked Global Viewer account is an ordinary one (decisions.md 158): say why Global Viewer is gone. */}
      {globalViewer === 'revoked' ? <Banner icon="eye" title={t('globalViewer.revokedTitle')} /> : null}
      {ctx.invite.status.kind === 'joining' ? <Banner icon="people" title={t('entry.intent.joiningInvite')} /> : null}
      {ctx.invite.status.kind === 'waiting' ? (
        <Banner icon="cloud" title={t('entry.intent.inviteSavedTitle')} body={t('entry.intent.inviteSavedBody')} />
      ) : null}
      {ctx.invite.status.kind === 'dead' ? <Banner icon="flag" tone="amber" title={t('entry.intent.inviteDeadTitle')} body={ctx.invite.status.message} /> : null}
      {waiting ? (
        <>
          {/* Asked, and waiting (demo a-waiting): the answer comes by itself. */}
          <View style={styles.hero}>
            <View style={[styles.heroCircle, declined && { backgroundColor: TINT.amber }]}><Ico name={declined ? 'flag' : 'clock'} size={40} color={declined ? TINT.amberText : C.primary} /></View>
            <Text style={[txt.h2, { textAlign: 'center', fontWeight: '800' }]}>
              {declined ? (waitingFor ? t('entry.intent.declinedOrg', { org: waitingFor }) : t('entry.intent.declinedUnknown')) : askedLine}
            </Text>
            <Text style={[txt.bodyMuted, { textAlign: 'center' }]}>
              {declined
                ? t('entry.intent.declinedBody')
                : waiting.status === 'sent'
                  ? t('entry.shared.sentBody')
                  : t('entry.intent.savedBody')}
            </Text>
          </View>
          <SectionLabel label={t('entry.intent.meanwhile')} />
        </>
      ) : null}
      {/* A Global Viewer's own way on comes first (decisions.md 158). */}
      {gvActive ? (
        <Card onPress={() => ctx.go('global_viewer')} accessibilityLabel={t('globalViewer.title')} help={t('globalViewer.wayInHelp')} lead>
          <View style={styles.optionRow}>
            <View style={[styles.tile, { backgroundColor: C.primary }]}><Ico name="eye" size={24} color={C.white} /></View>
            <View style={{ flex: 1 }}>
              <Text style={[txt.body, { fontWeight: '700', fontSize: 19 }]}>{t('globalViewer.title')}</Text>
              <Text style={txt.smMuted}>{globalViewerLine(globalViewer)}</Text>
            </View>
            <Ico name="right" size={22} color={C.muted} />
          </View>
        </Card>
      ) : null}
      {/* help-each: each choice goes somewhere different */}
      {main.map((o, i) => (
        // The usual way in is drawn first and filled, but is not said as chosen (UI audit, finding 68).
        <Card key={o.to} onPress={() => ctx.go(o.to)} accessibilityLabel={o.label} help={o.help} lead={i === 0 && lead}>
          <View style={styles.optionRow}>
            <View style={[styles.tile, i === 0 && lead && { backgroundColor: C.primary }]}><Ico name={o.icon} size={24} color={i === 0 && lead ? C.white : C.primary} /></View>
            <View style={{ flex: 1 }}>
              <Text style={[txt.body, { fontWeight: '700', fontSize: 19 }]}>{o.label}</Text>
              <Text style={txt.smMuted}>{o.sub}</Text>
            </View>
            <Ico name="right" size={22} color={C.muted} />
          </View>
        </Card>
      ))}
      {error ? <Text style={txt.error} accessibilityRole="alert">{error}</Text> : null}
      {!ctx.session.isGuest ? (
        <QuietLinks items={[
          { label: t('entry.intent.signOut'), icon: 'user', help: t('entry.intent.signOutHelp'), onPress: () => ctx.go('sign_out_confirm') },
          { label: t('entry.intent.deleteAccount'), icon: 'trash', help: t('entry.intent.deleteAccountHelp'), onPress: () => ctx.go('delete_account') }
        ]} />
      ) : null}
    </Screen>
  );
}

// ---- Create Organization (ONB-6, ADR-023) ----------------------------------------------------------------

/**
 * Creating an organization starts a new one under a fresh id
 * (`createOrganization`): the org, the seed roles with their privilege sets,
 * you as Organization Admin at org scope, and its license. Its languages,
 * each with how its passages get checked (decision 63), are added next
 * from My Work's Getting started (ONB-5), so nothing here is sample content.
 */
export function CreateOrg(ctx: Ctx) {
  const [name, setName] = useState('');
  const names = useDisplayNames(ctx.session.actorId);
  // Closed until the creator chooses otherwise; it can only open later (docs/licensing.md).
  const [license, setLicense] = useState<License>(DEFAULT_LICENSE);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function create() {
    const orgName = name.trim();
    if (!orgName) return;
    setBusy(true);
    setError('');
    try {
      const orgId = await createOrganization({ actorId: ctx.session.actorId, name: orgName, license });
      // Members see the creator by their profile name; give them one if they
      // have none yet, from their email, as the log used to (decisions.md 47).
      if (!names[ctx.session.actorId] && ctx.session.email) {
        await queueAccountAction(ctx.session.actorId, 'profile', { displayName: ctx.session.email.split('@')[0]! })
          .catch((e: unknown) => { reportError('create org profile', e); });
      }
      // The creator needs no "who invited you" welcome; My Work's Getting
      // started is their first day (ADR-022).
      // The org exists by now, so a failure here is reported, not shown as
      // "not created"; the worst case is seeing the welcome once more.
      await ctx.markWelcomed().catch((e: unknown) => { reportError('create org welcomed', e); });
      ctx.toast(t('entry.createOrg.ready', { name: orgName }));
      // Opening it replaces this screen with the new organization's home.
      await ctx.openOrganization(orgId);
    } catch (e) {
      setError(failure('create org', e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Screen
      header={<Header title={t('entry.createOrg.title')} onBack={ctx.back} />}
      footer={<PrimaryBtn label={busy ? t('entry.shared.creating') : t('entry.createOrg.button')} help={t('entry.createOrg.buttonHelp')} onPress={() => void create()} disabled={!name.trim() || busy} />}
    >
      <View style={styles.hero}>
        <View style={[styles.tile, styles.heroTile]}><Ico name="building" size={32} color={C.primary} /></View>
        <Text style={[txt.h2, { textAlign: 'center' }]}>{t('entry.createOrg.heroTitle')}</Text>
        <Text style={[txt.bodyMuted, { textAlign: 'center' }]}>{t('entry.createOrg.heroBody')}</Text>
      </View>
      <Field label={t('entry.createOrg.nameLabel')} value={name} onChangeText={setName} placeholder={t('entry.createOrg.namePlaceholder')} autoCapitalize="words"
        help={t('entry.createOrg.nameHelp')} />
      <View>
        <SectionLabel label={t('entry.createOrg.licenseLabel')} />
        <Group><LicenseRow license={license} onPress={() => setChoosing(true)} last /></Group>
      </View>
      <LicenseSheet visible={choosing} mode="choose" current={license} onClose={() => setChoosing(false)}
        onConfirm={(l) => { setLicense(l); setChoosing(false); }} />
      <Banner icon="sparkle" title={t('entry.createOrg.readyTitle')} body={t('entry.createOrg.readyBody')} />
      {error ? <Text style={txt.error} accessibilityRole="alert">{error}</Text> : null}
    </Screen>
  );
}

// ---- Request Access (AUTH-5) -----------------------------------------------------------------------------

const FIND_FROM = 8;

/**
 * Ask an organization to let you in. The request is saved on this phone and
 * sent when there is a connection; until an admin accepts, you see nothing
 * of theirs. Explore names the organization; otherwise the person picks one
 * of those listing their work, as in the demo (decisions.md 66). Either way
 * the same form follows: who is asked, a message if they like, and one Ask to
 * join, so a slip on a list row sends nothing (UI audit, finding 63). One
 * that lists nothing is joined by invite.
 */
export function RequestAccess(ctx: Ctx) {
  const given = ctx.params['orgId'] ?? '';
  // i18n-ignore: 'request access' is the log label for this list's failures
  const [listed, refresh, reload] = useRefreshed('request access', cachedListedOrganizations, listedOrganizations);
  const loadMessage = refreshMessage(refresh);
  const [picked, setPicked] = useState<ListedOrganization | null>(null);
  const [find, setFind] = useState('');
  const [shown, setShown] = useState(EXPLORE_STEP);
  const [message, setMessage] = useState('');
  const [requestId, setRequestId] = useState<string | null>(null);
  const actions = useAccountActions(ctx.session.actorId);
  const request = actions.find((a) => a.id === requestId);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Found on Explore, which names the organization when it knows it (finding 65); else the listed name, never
  // the language's; unknown, a neutral phrase. Picked from the list, its own row.
  const target = given
    ? { orgId: given, orgName: ctx.params['orgName'] || listed.find((o) => o.org_id === given)?.name, languageName: ctx.params['languageName'] }
    : picked ? { orgId: picked.org_id, orgName: picked.name, languageName: undefined } : null;
  // The list on the phone is the first 500 by name: online, the server searches
  // them all, and what it finds joins what the phone has (offline, the phone's alone).
  const matches = useOrganizationSearch(listed, find.trim().toLowerCase());
  // Back from the form picked off the list is back to the list.
  useHardwareBack(!given && !!picked && !requestId, () => setPicked(null));

  async function send() {
    if (!target) return;
    setBusy(true);
    setError('');
    try {
      setRequestId(await queueJoinRequest(ctx.session.actorId, { orgId: target.orgId, message, orgName: target.orgName }));
    } catch (e) {
      setError(failure('request access', e));
    } finally {
      setBusy(false);
    }
  }

  if (requestId) {
    const failed = request?.status === 'failed';
    const orgName = target?.orgName;
    // Someone already in an organization asked from Switch Organization goes back there (LAN-197).
    const done = () => (ctx.params['from'] === 'org_switcher' ? ctx.go('org_switcher') : ctx.go('intent_chooser'));
    return (
      <Screen page="asked"
        header={<Header title={failed ? t('entry.request.notSent') : t('entry.request.asked')} onBack={done} />}
        footer={failed ? <GhostBtn label={t('common.back')} help={t('entry.request.backHelp')} onPress={done} />
          : <PrimaryBtn label={t('common.done')} help={t('entry.request.doneHelp')} onPress={done} />}
      >
        <EmptyState icon={failed ? 'close' : 'clock'}
          title={failed ? t('entry.request.requestNotSent') : orgName ? t('entry.shared.askedOrg', { org: orgName }) : t('entry.shared.askedUnknown')}
          sub={failed ? outboxErrorText(request?.error, t('entry.request.couldNotTake'))
            : request?.status === 'sent' ? t('entry.shared.sentBody')
            : t('entry.request.savedBody')} />
      </Screen>
    );
  }

  // One organization, and a message if they like.
  if (target) {
    return (
      <Screen page="ask"
        header={<Header title={target.orgName ? t('entry.request.askOrg', { org: target.orgName }) : t('entry.request.askUnknown')}
          {...(target.languageName ? { sub: target.languageName } : {})}
          onBack={given ? ctx.back : () => { setPicked(null); setError(''); }} />}
        footer={<PrimaryBtn label={t('entry.request.askToJoin')} icon="arrowR" help={t('entry.request.askHelp')} onPress={() => void send()} disabled={busy} busy={busy} />}
      >
        <Text style={txt.bodyMuted}>{t('entry.request.askIntro')}</Text>
        <Field label={t('entry.request.messageLabel')} value={message} onChangeText={setMessage} placeholder={t('entry.request.messagePlaceholder')} multiline
          help={t('entry.request.messageHelp')} />
        {error ? <Text style={txt.error} accessibilityRole="alert">{error}</Text> : null}
      </Screen>
    );
  }
  // Never loaded, and no connection to load it: say that, not that nothing is listed (UI audit, finding 64).
  const unloaded = refresh === 'stale' && listed.length === 0;
  // Find your organization (demo a-findOrg): the listed ones, each opening the form to ask it.
  return (
    <Screen page="find" header={<Header title={t('entry.intent.findTitle')} onBack={ctx.back} />}>
      {unloaded ? (
        <EmptyState icon="cloud" title={t('entry.request.loadFailedTitle')} sub={t('entry.request.loadFailedSub')}>
          <GhostBtn label={t('common.tryAgain')} icon="restart" help={t('entry.request.tryAgainHelp')} onPress={reload} />
          <ScanTheirCode ctx={ctx} />
        </EmptyState>
      ) : (
        <>
          <SearchField value={find} onChangeText={(v) => { setFind(v); setShown(EXPLORE_STEP); }} placeholder={t('entry.request.searchPlaceholder')} />
          {loadMessage ? <Banner icon="cloud" title={loadMessage} /> : null}
          {matches.length > 0 ? (
            <Group>
              {matches.slice(0, shown).map((o, i, all) => (
                <HelpRow key={o.org_id} of="entry.organization">
                  <Row label={o.name} afterLabel={<OrgSeal orgId={o.org_id} />} sub={o.languages.join(' · ')} help={t('entry.request.rowHelp')} last={i === all.length - 1}
                    testID={`listed-${o.org_id}`} onPress={() => { setPicked(o); setMessage(''); setError(''); }} />
                </HelpRow>
              ))}
            </Group>
          ) : null}
          <ShowMore remaining={matches.length - shown} step={EXPLORE_STEP} onMore={() => setShown(shown + EXPLORE_STEP)} />
          {listed.length && !matches.length ? <Text style={txt.smMuted}>{t('entry.request.noMatch', { query: find.trim() })}</Text> : null}
          {refresh === 'loading' ? null : (
            <>
              {listed.length ? null : <Text style={txt.smMuted}>{t('entry.request.noneListed')}</Text>}
              <ScanTheirCode ctx={ctx} notHere={listed.length > 0} />
            </>
          )}
        </>
      )}
      {error ? <Text style={txt.error} accessibilityRole="alert">{error}</Text> : null}
    </Screen>
  );
}

/** Not on the list: the scanner, one tap away, where the need comes up (UI audit, finding 69). */
function ScanTheirCode(props: { ctx: Ctx; notHere?: boolean }) {
  return (
    <LinkBtn label={props.notHere ? t('entry.request.notHere') : t('entry.intent.scanTitle')} help={t('entry.intent.scanHelp')}
      onPress={() => props.ctx.go('scan_qr')} style={{ alignSelf: 'center' }} />
  );
}

const styles = StyleSheet.create({
  rule: { flexDirection: 'row', gap: space.sm },
  signInBody: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: space.xl, gap: space.lg },
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md },
  logo: { width: 40, height: 40, borderRadius: 14, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center',
    ...lift({ color: C.primary, opacity: 0.25, radius: 8, y: 4, elevation: 3 }) },
  stuck: { gap: space.sm },
  cardAction: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.xs, minHeight: 32 },
  wordmark: { fontSize: T.display, fontWeight: '800', color: C.dark, letterSpacing: -0.5 },
  termsLine: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space.sm },
  termsLink: { fontWeight: '700', textDecorationLine: 'underline', color: C.muted },
  inline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs, flexWrap: 'wrap' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  tile: { width: tile.md, height: tile.md, borderRadius: 16, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  visionBody: { flexGrow: 1 },
  visionCard: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, paddingHorizontal: space.lg, paddingVertical: space.xxl },
  visionIcon: { width: 96, height: 96, borderRadius: 32, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  viewfinder: { height: 280, borderRadius: radius.sheet, backgroundColor: C.dark, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  corner: { position: 'absolute', width: 32, height: 32 },
  viewfinderHint: { position: 'absolute', bottom: 18, left: 0, right: 0, textAlign: 'center', fontSize: T.xs, fontWeight: '600', color: withAlpha(C.white, 0.75) },
  waiting: { backgroundColor: C.card, borderRadius: radius.xl, borderWidth: 1.5, borderColor: C.primary, padding: space.lg, gap: space.sm },
  hero: { alignItems: 'center', gap: space.md, paddingVertical: space.md },
  heroCircle: { width: 96, height: 96, borderRadius: 48, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  heroTile: { width: 64, height: 64, borderRadius: 24 }
});

export const contracts = contractsFor('sign_in', 'create_account', 'terms_privacy', 'vision', 'intent_chooser', 'create_org', 'explore_home', 'request_access', 'scan_qr', 'forgot_password', 'new_password');
