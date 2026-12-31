// Invite by QR: the screen's body (screens/org.tsx InviteQr).
import { languageName } from '@langquest-next/core';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import QRCode from 'react-native-qrcode-svg';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatDayYear, formatNumber } from '../i18n/format';
import { inviteUri, issueInvite, type NewInvite } from './invites';
import { APP_URL } from '../web/appUrl';
import { Banner, Card, Field, GhostBtn, Header, PrimaryBtn, Screen, Segments, Sheet, SmallBtn, DashedRow } from '../ui/kit';
import { useHardwareBack } from '../ui/useHardwareBack';
import { txt } from '../ui/textStyles';
import { inviteScope, levelLabel, parseLevel } from '../org/orgAdmin';
import { noteExpected } from '../diagnostics/report';
import { shareText } from '../ui/share';
import { C, space } from '../ui/theme';
import { inviteFailureText } from './inviteText';
import { grantableRoles } from '../org/permissionsModel';
import { Choices } from './MemberForm';

/** Invite by QR's three steps, as the step line names them. */
function qrStep(step: number): string {
  return step === 0 ? t('org.qr.steps.role') : step === 1 ? t('org.qr.steps.name') : t('org.qr.steps.code');
}
const QR_STEP_COUNT = 3;
/** How many people a group code admits (the server allows up to 50). */
const GROUP_USES = 30;

export function InviteQrPage({ ctx }: { ctx: Ctx }) {
  const level = parseLevel(ctx.params['level'] ?? ctx.session.adminScope?.level);
  const me = ctx.session.actorId;
  // The language chosen on Invite someone, not just the open one.
  const scope = inviteScope(ctx.org.state, me, level, ctx.params['languageId'], ctx.language.languageId);
  /** Where the code applies, by name, so a wrong language shows. */
  const where = scope.level === 'org' ? ctx.org.state?.org?.value.name || levelLabel('org') : languageName(ctx.org.state, scope.languageId);
  // Only roles this person may grant there: nobody invites to more than they hold (decisions.md 75).
  const roles = grantableRoles(ctx.org.state, me, scope);
  // Started from a role ("Invite someone as …"), the role is already chosen: start at the name.
  const preferred = ctx.params['roleId'];
  const [step, setStep] = useState(preferred && roles.some((r) => r.id === preferred) ? 1 : 0);
  const [roleId, setRoleId] = useState(preferred ?? '');
  const [name, setName] = useState('');
  // One person, or a group (a workshop table) that shares one code.
  const [audience, setAudience] = useState<'one' | 'group'>('one');
  const [invite, setInvite] = useState<NewInvite | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Counts the codes asked for: only the newest one may show.
  const asked = useRef(0);
  const role = roles.find((r) => r.id === roleId) ?? null;
  const canAdvance = step === 0 ? !!role : step === 1 ? name.trim().length > 0 : true;
  // The code is shown once: Back from it asks first (UI audit, finding 96). Done is the way out once they have scanned.
  const [leaving, setLeaving] = useState(false);
  const shown = step === 2 && !!invite;
  // A phone's Back from the name goes back to the role, as the header's arrow does (decision 137); from the code, it asks.
  useHardwareBack((step === 1 && !invite) || shown, () => (shown ? setLeaving(true) : toRole()));
  /** A code still being made is for the old choices: drop it, so no code shows under a role or a name it was not made for (LAN-627). */
  function dropAsked() {
    asked.current += 1;
    setBusy(false);
  }
  function toRole() {
    dropAsked();
    setStep(0);
  }
  async function next() {
    if (step === 0) return setStep(1);
    const ask = ++asked.current;
    const dropped = () => ask !== asked.current;
    setBusy(true);
    setError('');
    try {
      // A role made a moment ago must be on the server before an invite names it.
      await ctx.org.sync();
      if (dropped()) return;
      // The name goes to the server with the invite, so the person scanning
      // sees whom it is for (docs/invites-and-accounts.md section 4).
      const made = await issueInvite(ctx.language.orgId, roleId, scope, { label: name, maxUses: audience === 'group' ? GROUP_USES : 1 });
      if (dropped()) return;
      setInvite(made);
      setStep(2);
    } catch (e) {
      // Offline or refused by the server.
      noteExpected('issue invite', e);
      if (!dropped()) setError(inviteFailureText(e));
    } finally {
      if (!dropped()) setBusy(false);
    }
  }
  const params = { level, ...(ctx.params['languageId'] ? { languageId: ctx.params['languageId'] } : {}) };
  // The link carries the org and the token only: a scanner shows nothing a
  // forwarded link could have altered. The name stays on this screen.
  const uri = invite ? inviteUri(ctx.language.orgId, invite.token, APP_URL) : '';
  return (
    <Screen page={String(step)} header={<Header title={t('org.qr.title')} sub={role ? role.name : t('org.qr.sub')}
      onBack={step === 1 && !invite ? toRole : shown ? () => setLeaving(true) : ctx.back} />}
      footer={step < 2
        ? <PrimaryBtn label={t('org.continue')} disabled={!canAdvance} busy={busy} help={step === 0 ? t('org.qr.toNameHelp') : t('org.qr.makeCodeHelp')} onPress={() => void next()} />
        : <PrimaryBtn label={t('common.done')} icon="check" help={t('org.qr.doneHelp')} onPress={() => ctx.go('members_list', params)} />}>
      <View style={{ gap: space.xs }}>
        <Segments total={QR_STEP_COUNT} current={step} done={(i) => i < step} />
        <Text style={[txt.xs, { textAlign: 'center' }]}>
          {t('org.qr.step', { step: formatNumber(step + 1), total: formatNumber(QR_STEP_COUNT), name: qrStep(step) })}
        </Text>
      </View>
      {step === 0 ? (
        <>
          <Text style={txt.xs}>{t('org.qr.pickRole')}</Text>
          {/* A new invite for someone already on the team makes a second account (decisions.md 59). */}
          <Banner icon="lock" title={t('org.qr.alreadyTitle')} body={t('org.qr.alreadyBody')} />
          {ctx.session.can('manage_roles') ? (
            <DashedRow icon="plus" label={t('org.qr.createRole')} detail={t('admin.invite.newRoleHelp')} onPress={() => ctx.go('role_editor', { roleId: 'new' })} />
          ) : null}
          <Choices items={roles.map((r) => ({ id: r.id, label: r.name, sub: t('org.qr.privileges', { count: r.privileges }), help: t('admin.invite.pickRoleHelp') }))} value={roleId} onChoose={setRoleId}
            empty={t('org.qr.noRoles')} of="qr.role" />
        </>
      ) : null}
      {step === 1 ? (
        <>
          <Choices items={[
            { id: 'one', label: t('org.qr.one'), sub: t('org.qr.oneSub') },
            { id: 'group', label: t('org.qr.group'), sub: t('org.qr.groupSub', { count: GROUP_USES }) }
          ]} value={audience} onChoose={(id) => { dropAsked(); setAudience(id as 'one' | 'group'); }} />
          <Text style={txt.xs}>{audience === 'one' ? t('org.qr.nameHelpOne') : t('org.qr.nameHelpGroup')}</Text>
          <Field label={audience === 'one' ? t('org.qr.nameLabel') : t('org.qr.groupNameLabel')} value={name} onChangeText={(v) => { dropAsked(); setName(v); }}
            placeholder={audience === 'one' ? t('org.qr.namePlaceholder') : t('org.qr.groupNamePlaceholder')} autoCapitalize="words"
            help={audience === 'one' ? t('org.qr.nameFieldHelp') : t('org.qr.groupNameFieldHelp')} />
        </>
      ) : null}
      {step === 2 && invite && role ? (
        <>
          <Card style={{ alignItems: 'center' }}>
            <QRCode value={uri} size={220} backgroundColor={C.white} color={C.dark} />
            <View style={{ alignItems: 'center', gap: 2 }}>
              <Text style={txt.h3}>{name.trim()}</Text>
              <Text style={txt.smMuted}>{role.name} · {where}</Text>
            </View>
            <Text style={[txt.xs, { textAlign: 'center' }]}>{t('org.qr.holdUp')}</Text>
          </Card>
          <Card>
            <Text style={txt.xsStrong}>{t('org.qr.orType')}</Text>
            {/* i18n-ignore: a font's name */}
            <Text selectable style={[txt.sm, { fontFamily: 'Courier' }]}>{invite.token}</Text>
            <Text style={txt.xs}>{audience === 'group'
              ? t('org.qr.shownOnceGroup', { count: GROUP_USES, date: formatDayYear(invite.expiresAt) })
              : t('org.qr.shownOnceOne', { date: formatDayYear(invite.expiresAt) })}</Text>
            <SmallBtn label={t('org.qr.share')} icon="share" help={t('org.qr.shareHelp')} onPress={() => void shareText(uri).then((r) => {
              if (r === 'copied') ctx.toast(t('admin.invite.linkCopied'));
              else if (r === 'failed') ctx.toast(t('org.qr.couldNotShare'), 'problem');
            })} />
          </Card>
        </>
      ) : null}
      {error ? <Banner icon="flag" tone="amber" title={t('org.noCode')} body={error} /> : null}
      <Sheet visible={leaving} title={t('org.qr.leaveAsk')} onClose={() => setLeaving(false)}
        footer={<>
          <PrimaryBtn label={t('org.qr.stay')} icon="qr" help={t('org.qr.stayHelp')} onPress={() => setLeaving(false)} />
          <GhostBtn label={t('org.qr.leave')} tone="red" help={t('org.qr.leaveHelp')} onPress={() => { setLeaving(false); ctx.back(); }} />
        </>}>
        <Text style={txt.body}>{t('org.qr.leaveBody', { name: name.trim() })}</Text>
      </Sheet>
    </Screen>
  );
}
