// Avatar P. Configuration: roles, reference material, key terms, review flows.
// Ports the demo's src/screens/config.tsx (RolesHomeScreen, RoleEditorScreen,
// AppliedCatalogScreen for review flows, FlowStepsInline, FlowEditorScreen,
// KindPickerSheet, ReferenceLibraryScreen, KeyTermsScreen, AddKeyTermSheet,
// KeyTermDetailScreen, AdjustKeyTermSheet) and review.tsx MaterialEditorScreen,
// with ADR-042's key word on a passage (its verses, how other languages say
// it) and note for translators on verses (simple/helps.tsx),
// with the working material editor from main (fields as registers, lock,
// new material) in the new look. Review flows and reference material are
// library items (docs/library.md): the organization's own, copies and
// followed ones, plus what other organizations share; the in-app catalog is
// no longer offered. Key terms search the team's words and every key-word
// list it uses (FIA's key words), and a word made from a list's shows the
// list's meaning (decision 172).
// Requirements ORG-3, ORG-4, ORG-8, TERM-1..6, FLOW-1..4.
// ADR-002 (one model for reference), ADR-004 (done is read from the record),
// ADR-005 (kinds arranged by the flow designer), ADR-016 (parallel kinds).
// Pure reading lives in the feature models (roles/model.ts, flows/model.ts,
// keyTerms/model.ts, reference/model.ts and materialModel.ts); the screens here lay it out. Roles
// are drawn here; the other screens hand their ctx to a body in their feature
// folder (flows/FlowsHomePage.tsx, flows/LibraryFlowEditor.tsx,
// reference/ReferenceHomePage.tsx, the material editors in reference/,
// keyTerms/KeyTermsPage.tsx, keyTerms/KeyTermDetailPage.tsx), which only this
// file imports, so they load with it.
import type { Privilege } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Banner, EmptyState, Field, GhostBtn, Group, Header, PrimaryBtn, Row, Screen, SectionLabel, SmallBtn, SwitchRow } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { useOpenDetail } from '../ui/useLayout';
import { contractsFor } from '../shell/screenContracts';
import { C, space, TINT } from '../ui/theme';
import { PassageNoteEditor } from '../helps/helps';
import { KeyWordFieldsPage } from '../keyTerms/lazyFields';
import { SharedWordPage, SharedWordsPage } from '../keyTerms/lazyShared';
import { LanguageChecks } from '../checks/LanguageChecks';
import { HelpRow } from '../helpMode/helpBadge';
import { newRoleId, defineRole } from '../config/configCommands';
import { privilegesOn, roleDefinition, roleDirty, flipSwitch, ROLE_SWITCHES, switchState, holdersOf, levelLabel, PRIVILEGE_INFO, roleRows, scopeName, viewLevelFrom } from '../roles/model';
import { FlowsHomePage } from '../flows/FlowsHomePage';
import { LibraryFlowEditor } from '../flows/LibraryFlowEditor';
import { ReferenceHomePage } from '../reference/ReferenceHomePage';
import { AppMaterialEditor } from '../reference/AppMaterialEditor';
import { LibraryMaterialEditor } from '../reference/LibraryMaterialEditor';
import { KeyTermsPage } from '../keyTerms/KeyTermsPage';
import { KeyTermDetailPage } from '../keyTerms/KeyTermDetailPage';
import { Capped, Intro } from '../config/configParts';
import { failure, listOf } from '../config/screenHelpers';

/** What a role's switch lets its people do, as help mode says it, by the first privilege it covers (roles/model.ts ROLE_SWITCHES). */
function roleSwitchHelp(privileges: readonly Privilege[]): string | undefined {
  switch (privileges[0]) {
    case 'translate': return t('config.roleEditor.recordHelp');
    case 'fill_reference': return t('config.roleEditor.addNotesHelp');
    case 'send_to_reviewers': return t('config.roleEditor.askForChecksHelp');
    case 'review': return t('config.roleEditor.checkRecordingsHelp');
    case 'view_status': return t('config.roleEditor.seeEveryonesWorkHelp');
    case 'invite_members': return t('config.roleEditor.invitePeopleHelp');
    case 'manage_structure': return t('config.roleEditor.setUpLanguagesHelp');
    case 'manage_reference': return t('config.roleEditor.chooseBiblesHelp');
    case 'manage_flows': return t('config.roleEditor.chooseWhoChecksHelp');
    case 'assign_work': return t('config.roleEditor.assignWorkHelp');
    case 'override_checkpoints': return t('config.roleEditor.overrideChecksHelp');
    case 'manage_roles': return t('config.roleEditor.manageRolesHelp');
    default: return undefined;
  }
}

// ─── Roles (ORG-3, ORG-4) ──────────────────────────────────────────────────────────

export function RolesHome(ctx: Ctx) {
  const level = viewLevelFrom(ctx.params, ctx.session.adminScope);
  const beside = useOpenDetail();
  const org = ctx.org.state;
  const rows = useMemo(() => roleRows(org, level), [org, level]);
  const canManage = ctx.session.can('manage_roles') && level === 'org';
  return (
    <Screen header={<Header title={t('config.roles.title')} sub={levelLabel(level)} onBack={ctx.back}
      action={canManage ? <SmallBtn label={t('config.roles.addRole')} icon="plus" tone="primary" help={t('config.roles.addRoleHelp')} onPress={() => ctx.go('role_editor', { roleId: 'new', level })} /> : undefined} />}>
      <Intro>{level === 'org' ? t('config.roles.introOrg') : t('config.roles.introLanguage')}</Intro>
      {!org ? <EmptyState icon="people" title={t('config.roles.loading')} /> : rows.length === 0 ? (
        <EmptyState icon="people" title={t('config.roles.empty')} sub={canManage ? t('config.roles.emptySub') : undefined} />
      ) : (
        <>
          <SectionLabel label={t('config.roles.definedAtOrg')} />
          <Group>
            {rows.map((r, i) => (
              <HelpRow key={r.roleId} of="config.role">
                <Row icon={r.inherited ? 'lock' : r.builtIn ? 'people' : 'star'}
                  iconColor={r.inherited ? TINT.grayText : C.primary} iconBg={r.inherited ? TINT.gray : undefined}
                  label={r.name} muted={r.inherited}
                  sub={r.inherited ? t('config.roles.inheritedSub')
                    : `${t('config.roles.members', { count: r.members })} · ${t('config.roles.privileges', { count: r.privileges.length })}`}
                  badge={r.inherited ? t('common.viewOnly') : undefined}
                  help={r.inherited ? t('config.roles.inheritedRoleHelp') : r.builtIn ? t('config.roles.builtInRoleHelp') : t('config.roles.ownRoleHelp')}
                  onPress={() => ctx.go('role_editor', { roleId: r.roleId, level })} last={i === rows.length - 1}
                  current={beside?.screen === 'role_editor' && beside.params['roleId'] === r.roleId} />
              </HelpRow>
            ))}
          </Group>
        </>
      )}
    </Screen>
  );
}

export function RoleEditor(ctx: Ctx) {
  const level = viewLevelFrom(ctx.params, ctx.session.adminScope);
  const requested = ctx.params['roleId'] ?? 'new';
  const isNew = requested === 'new';
  // The page that asked for a role named it, to pick it when it is made (ui/useMadeHere.ts).
  const [newId] = useState(() => { const asked = ctx.params['makeId']; return asked && !ctx.org.state?.roles[asked] ? asked : newRoleId(); });
  const roleId = isNew ? newId : requested;
  const org = ctx.org.state;
  const existing = isNew ? undefined : org?.roles[roleId];
  const inherited = !isNew && level !== 'org';
  const readOnly = inherited || !ctx.session.can('manage_roles');
  const [name, setName] = useState<string | null>(null);
  const [picked, setPicked] = useState<Privilege[] | null>(null);
  const [busy, setBusy] = useState(false);
  const label = name ?? existing?.name.value ?? '';
  const privileges = picked ?? existing?.privileges.value ?? [];
  const holders = useMemo(() => (isNew ? [] : holdersOf(org, roleId)), [isNew, org, roleId]);
  const canAssign = ctx.session.can('assign_work');
  const dirty = roleDirty(isNew, existing, label, privileges);

  if (!isNew && !existing) {
    return (
      <Screen header={<Header title={t('config.roleEditor.title')} onBack={ctx.back} />}>
        <EmptyState icon="people" title={org ? t('config.roleEditor.gone') : t('config.roleEditor.loading')} />
      </Screen>
    );
  }

  async function save() {
    if (readOnly || busy || !label.trim()) return;
    const next = roleDefinition(roleId, label, privileges);
    setBusy(true);
    try {
      await defineRole(ctx.org, next);
      ctx.toast(isNew ? t('config.roleEditor.created', { name: next.name }) : t('config.roleEditor.saved', { name: next.name }));
      ctx.back();
    } catch (e) {
      ctx.toast(t('common.notSaved', { reason: failure('save role', e) }), 'problem');
      setBusy(false);
    }
  }

  const people = new Set(holders.map((h) => h.profileId)).size;
  // The role's permissions as three groups of switches in the admin's words (decision 71, demo ADR-039).
  return (
    <Screen
      header={<Header title={label || (isNew ? t('config.roleEditor.newRole') : t('config.roleEditor.title'))} sub={isNew ? t('config.roleEditor.aNewRole') : t('config.roleEditor.people', { count: people })} onBack={ctx.back} />}
      bodyStyle={{ gap: space.sm }}
      footer={readOnly ? undefined : <PrimaryBtn label={t('common.save')} icon="check" help={t('config.roleEditor.saveHelp')} onPress={() => void save()} disabled={!label.trim() || !dirty} busy={busy} />}>
      {inherited ? <Banner icon="lock" title={t('common.viewOnly')} body={t('config.roleEditor.inheritedBody')} /> : null}
      {readOnly && !inherited ? <Banner icon="lock" title={t('common.viewOnly')} body={t('config.roleEditor.noPermission')} /> : null}
      {isNew && !readOnly ? <Field label={t('config.roleEditor.nameLabel')} value={label} onChangeText={setName} placeholder={t('config.roleEditor.namePlaceholder')} autoCapitalize="words" /> : null}
      {ROLE_SWITCHES.map((g) => (
        <View key={g.title} style={{ gap: space.sm }}>
          <SectionLabel label={g.title} />
          <Group>
            {/* help-each: each switch allows different work */}
            {g.rows.map((row, i) => {
              const state = switchState(privileges, row);
              return (
                <SwitchRow key={row.label} label={row.label} on={state !== 'off'} disabled={readOnly || busy} last={i === g.rows.length - 1} help={roleSwitchHelp(row.privileges)}
                  {...(state === 'some' ? { sub: t('config.roleEditor.onlySome', { privileges: listOf(privilegesOn(row.privileges, privileges).map((p) => PRIVILEGE_INFO[p].label)) }) } : {})}
                  onToggle={() => setPicked(flipSwitch(privileges, row))} />
              );
            })}
          </Group>
        </View>
      ))}
      {!isNew ? (
        <>
          <SectionLabel label={t('config.roleEditor.peopleSection')} />
          {canAssign ? <GhostBtn label={label ? t('config.roleEditor.inviteAs', { role: label }) : t('config.roleEditor.inviteAsThisRole')} icon="qr" help={t('config.roleEditor.inviteHelp')} onPress={() => ctx.go('invite_qr', { roleId })} /> : null}
          <Capped items={holders} empty={t('config.roleEditor.nobody')} render={(h, last) => (
            <Row key={`${h.profileId}-${JSON.stringify(h.scope)}`} icon="user"
              label={h.profileId === ctx.session.actorId ? t('common.you') : ctx.name(h.profileId)}
              sub={scopeName(h.scope, org)} help={t('config.roleEditor.personHelp')}
              onPress={canAssign ? () => ctx.go('edit_member', { memberId: h.profileId, entry: h.entry, level: h.scope.level }) : undefined} last={last} />
          )} />
          {!readOnly ? <Field label={t('config.roleEditor.itsName')} value={label} onChangeText={setName} placeholder={t('config.roleEditor.itsNamePlaceholder')} autoCapitalize="words"
            help={t('config.roleEditor.renameHelp')} /> : null}
        </>
      ) : null}
      <Text style={[txt.xs, { paddingHorizontal: space.xs }]}>{t('config.roleEditor.scopeNote')}</Text>
    </Screen>
  );
}

// ─── Review flows (FLOW-1..4) ───────────────────────────────────────────────────────

/** Review flows: the language's flow and the organization's, and others' to follow or copy (flows/FlowsHomePage.tsx). */
export function FlowsHome(ctx: Ctx) {
  return <FlowsHomePage ctx={ctx} />;
}

/**
 * The flow editor (FLOW-1..3), in the admin's simple shape (decision 71,
 * demo ADR-039 "Who checks"): the steps top to bottom, each with who usually
 * does it and a lock for a step that must pass. With `steps: 'language'` it
 * edits the open language's own checks (core `saveFlowSteps`, Undo puts
 * back the flow it had); otherwise a library flow, kept on this phone as it
 * changes, whose Done publishes a new version that the languages using it
 * move to.
 */
export function FlowEditor(ctx: Ctx) {
  // A language's own checks, or New language's before it exists (screens/checks.tsx, decision 91).
  if (ctx.params['steps'] === 'language' || ctx.params['draft'] === '1') return <LanguageChecks ctx={ctx} />;
  return <LibraryFlowEditor ctx={ctx} />;
}

// ─── Reference library (ORG-8) ─────────────────────────────────────────────────────

/** Reference material at the organization's level or a language's (reference/ReferenceHomePage.tsx). */
export function ReferenceHome(ctx: Ctx) {
  return <ReferenceHomePage ctx={ctx} />;
}

/**
 * One screen, three kinds of material: the library's (`itemId`), the
 * organization's own in the app (`materialId`, or new), and a note for
 * translators on one passage's verses, written under its text (`unitId`
 * with `note`, from What helps here; demo ADR-042).
 */
export function MaterialEditor(ctx: Ctx) {
  if (ctx.params['note'] && ctx.params['unitId']) return <PassageNoteEditor ctx={ctx} />;
  return ctx.params['itemId'] ? <LibraryMaterialEditor ctx={ctx} /> : <AppMaterialEditor ctx={ctx} />;
}

// ─── Key terms (TERM-1..6) ─────────────────────────────────────────────────────────

/** The language's key terms and the key-word lists it uses (keyTerms/KeyTermsPage.tsx). */
export function KeyTerms(ctx: Ctx) {
  return <KeyTermsPage ctx={ctx} />;
}

/** One key term, or a list's word the team has not taken (keyTerms/KeyTermDetailPage.tsx). */
export function KeyTermDetail(ctx: Ctx) {
  return <KeyTermDetailPage ctx={ctx} />;
}

/**
 * Key word fields (App only; no demo screen; docs/decisions/2026-11-30-key-word-fields.md): which fields a key word
 * holds, for every language from the organization's Reference material or for one from a language's. The screen
 * loads when opened (keyTerms/FieldParts.tsx), with the fields on a word's page.
 */
export function KeyWordFields(ctx: Ctx) {
  return <KeyWordFieldsPage ctx={ctx} />;
}

/**
 * Shared key words (App only; no demo screen; docs/decisions/2026-11-30-shared-key-words.md): the words the
 * organization shares, such as an English list and Nepali words, one section per language, which each
 * language links its own words to; and one shared word, its links and the notes on them.
 */
export function SharedKeyWords(ctx: Ctx) {
  return <SharedWordsPage ctx={ctx} />;
}

export function SharedKeyWord(ctx: Ctx) {
  return <SharedWordPage ctx={ctx} />;
}

export const contracts = contractsFor('roles_home', 'role_editor', 'reference_home', 'material_editor', 'key_terms', 'key_term_detail', 'key_word_fields', 'shared_key_words', 'shared_key_word', 'flows_home', 'flow_editor');
