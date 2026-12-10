import { isMoreOpen, mayChangeLicense, mayRenameOrg, orgLanguages, orgLicense, orgName, type License } from '@langquest-next/core';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../ui/text';
import { licenseText } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Seal } from '../verified/VerifiedSeal';
import { VerificationSheet, VerifiedSheet } from '../verified/VerificationSheet';
import { useOrgBadge } from '../verified/useOrgBadges';
import { Ico } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { failureMessage } from '../diagnostics/report';
import { LicenseSheet } from './licenseSheet';
import { ExportSheet } from './ExportSheet';
import { RemoveOrgButton } from './RemoveOrgButton';
import { canExport } from './orgExports';
import { C, space, target } from '../ui/theme';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge } from '../helpMode/helpBadge';
import { renameOrg, setOrgLicense } from './orgCommands';
import { RenameSheet } from './RenameSheet';

/**
 * The organization's name and license, beside its name at the top of its
 * home (decision 76, docs/licensing.md): a pencil renames it, for whoever
 * may (two organizations made offline can share one name); the license
 * opens to read, and an Organization Admin may open it further, never close
 * it. Every member sees both. Not in the partner demo (decision 38).
 */
export function OrgNameAndLicense(props: { ctx: Ctx }) {
  const { ctx } = props;
  const [open, setOpen] = useState<'name' | 'license' | 'verified' | 'export' | null>(null);
  const [busy, setBusy] = useState(false);
  const name = orgName(ctx.org.state) ?? '';
  const mayRename = mayRenameOrg(ctx.org.state, ctx.session.actorId);
  const current = orgLicense(ctx.org.state);
  const may = mayChangeLicense(ctx.org.state, ctx.session.actorId);
  const pencil = useHelpSpot(t('org.rename.orgTitle'), t('org.rename.rowHelp'), mayRename ? () => setOpen('name') : undefined);
  const license = useHelpSpot(licenseText(current).name, t('org.home.licenseHelp'), () => setOpen('license'));
  // The check after the name (decisions.md 173): blue once LangQuest granted it, and every member may tap it
  // to read what it means; until then grey, and only for an admin, who taps it to ask and to see how the request stands.
  const badge = useOrgBadge(ctx.language.orgId);
  // Asking for it is the admin's, as renaming is: manage_roles at the organization's level, as the server asks.
  const mayVerify = mayRename;
  const sealLabel = badge ? t('verified.sealLabelDomain', { domain: badge.domain }) : t('verified.row.ask');
  const exportSpot = useHelpSpot(t('orgExport.title'), t('orgExport.help'), () => setOpen('export'));
  const sealSpot = useHelpSpot(sealLabel, badge ? t('verified.row.verifiedHelp') : t('verified.row.askHelp'), badge || mayVerify ? () => setOpen('verified') : undefined);
  async function openTo(next: License) {
    // Someone else may have opened it further while the sheet was up.
    if (!isMoreOpen(next, orgLicense(ctx.org.state))) { setOpen(null); return; }
    setBusy(true);
    try {
      await setOrgLicense(ctx.org, next);
      setOpen(null);
      ctx.toast(t('org.license.now', { license: licenseText(next).name }));
    } catch (e) {
      ctx.toast(failureMessage('open license', e), 'problem');
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <Text style={[txt.h3, { flexShrink: 1 }]}>{name}</Text>
        {badge || mayVerify ? (
          <Pressable testID="org-verified" onPress={sealSpot.onPress} accessibilityRole="button" accessibilityLabel={sealLabel} hitSlop={{ left: 8, right: 8 }}
            style={({ pressed }) => [{ width: 32, height: target.min, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
            <Seal size={22} badge={badge} grey={!badge} />
            <HelpBadge spot={sealSpot} />
          </Pressable>
        ) : null}
        {mayRename ? (
          <Pressable testID="org-rename" onPress={pencil.onPress} accessibilityRole="button" accessibilityLabel={t('org.rename.orgTitle')} hitSlop={8}
            style={({ pressed }) => [{ width: target.min, height: target.min, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
            <Ico name="edit" size={18} color={C.primary} />
            <HelpBadge spot={pencil} />
          </Pressable>
        ) : null}
        {/* Removing it is the owner's, as its name is (decision 2026-12-03, an admin removes an organization). */}
        <RemoveOrgButton org={ctx.org} actorId={ctx.session.actorId} toast={ctx.toast} />
      </View>
      <Pressable testID="org-license" onPress={license.onPress} accessibilityRole="button"
        style={({ pressed }) => [{ alignSelf: 'flex-start', minHeight: target.min, justifyContent: 'center' }, pressed && { opacity: 0.7 }]}
        accessibilityLabel={t('shell.license.rowLabel', { name: licenseText(current).name, short: licenseText(current).short })}>
        <Text style={[txt.xs, { color: C.primary, fontWeight: '700' }]}>{licenseText(current).name} · {licenseText(current).short}</Text>
        <HelpBadge spot={license} />
      </Pressable>
      {mayRename && canExport ? (
        <>
          <Pressable testID="org-export" onPress={exportSpot.onPress} accessibilityRole="button" accessibilityLabel={t('orgExport.title')}
            style={({ pressed }) => [{ alignSelf: 'flex-start', minHeight: target.min, justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
            <Text style={[txt.xs, { color: C.primary, fontWeight: '700' }]}>{t('orgExport.title')}</Text>
            <HelpBadge spot={exportSpot} />
          </Pressable>
          <ExportSheet visible={open === 'export'} onClose={() => setOpen(null)} orgId={ctx.language.orgId} toast={ctx.toast}
            languages={orgLanguages(ctx.org.state).map((l) => ({ id: l.languageId, name: l.name }))} />
        </>
      ) : null}
      {badge ? <VerifiedSheet visible={open === 'verified'} onClose={() => setOpen(null)} orgName={name} badge={badge} />
        : mayVerify ? (
          <VerificationSheet visible={open === 'verified'} onClose={() => setOpen(null)} orgId={ctx.language.orgId} orgName={name}
            signInEmail={ctx.session.email ?? null} />
        ) : null}
      <RenameSheet ctx={ctx} visible={open === 'name'} onClose={() => setOpen(null)} current={name}
        title={t('org.rename.orgTitle')} sub={t('org.rename.orgSub')} what="rename organization" // i18n-ignore: log label
        save={(next) => renameOrg(ctx.org, next).then(() => undefined)} />
      <LicenseSheet visible={open === 'license'} mode={may ? 'open' : 'view'} current={current} busy={busy}
        onClose={() => setOpen(null)} onConfirm={(l) => void openTo(l)} />
    </View>
  );
}
