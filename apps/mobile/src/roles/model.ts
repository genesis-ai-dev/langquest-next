// Roles in plain words and what the role editor decides and writes (ORG-3,
// ORG-4, demo ADR-039): the four plain choices of what someone will do and
// the role each gives, a role's permissions as switches, a fixed role's name,
// whether the form differs from the stored role, the role definitions a save
// and its Undo append, who holds a role at which level, and what each
// permission lets them do. Pure: no React, so it is tested
// (test/rolesModel.test.ts, test/adminModel.test.ts, test/configModel.test.ts).
import {
  languageName, PRIVILEGES, SEED_ROLES, type OrgState, type Privilege, type Role, type Scope
} from '@langquest-next/core';
import { t } from '../i18n';

/** A role as the organization stores it. */
type StoredRole = OrgState['roles'][string];

/** The payload of `v1.RoleDefined`. */
interface RoleDefinition { roleId: string; name: string; privileges: Privilege[] }

/**
 * Whether Save has something to write: a new role needs a name; an existing
 * one needs its name or its set of privileges to differ (order does not count).
 */
export function roleDirty(isNew: boolean, existing: StoredRole | undefined, label: string, privileges: Privilege[]): boolean {
  if (isNew) return label.trim() !== '';
  if (!existing) return false;
  return label.trim() !== existing.name.value
    || privileges.length !== existing.privileges.value.length || privileges.some((p) => !existing.privileges.value.includes(p));
}

/**
 * The role editor's header. A new role's second line says "A new role" under the name as it is typed. Before that the
 * title says "New role", and in a language with no word for "a" the two are the same words: then the title stands alone.
 */
export function roleHeading(isNew: boolean, label: string, people: number): { title: string; sub?: string } {
  if (!isNew) return { title: label || t('config.roleEditor.title'), sub: t('config.roleEditor.people', { count: people }) };
  const title = label || t('config.roleEditor.newRole');
  const sub = t('config.roleEditor.aNewRole');
  return sub === title ? { title } : { title, sub };
}

/** What Save appends: the trimmed name and the privileges in the catalog's order. */
export function roleDefinition(roleId: string, label: string, privileges: Privilege[]): RoleDefinition {
  return { roleId, name: label.trim(), privileges: PRIVILEGES.filter((p) => privileges.includes(p)) };
}

/** The privileges of a switch that are on, for a switch that is only partly on. */
export function privilegesOn(rowPrivileges: readonly Privilege[], privileges: readonly Privilege[]): Privilege[] {
  return rowPrivileges.filter((p) => privileges.includes(p));
}

/** A fixed role's name ("Organization Admin" for owner), for when the organization's own role has not synced yet. */
export function roleWords(role: Role): string {
  return t(`entry.welcome.roles.${role}`);
}

// ---- what will they do (roles, in plain words) ------------------------------------------

export type PlainRoleId = 'translate' | 'check' | 'backtranslate' | 'lead';

const PLAIN_ROLES: { id: PlainRoleId; icon: 'mic' | 'check' | 'globe' | 'people' }[] = [
  { id: 'translate', icon: 'mic' },
  { id: 'check', icon: 'check' },
  { id: 'backtranslate', icon: 'globe' },
  { id: 'lead', icon: 'people' }
];

/** A plain choice as a row says it ("Check recordings") and as a chip ("Check"). */
function plainRoleWords(id: PlainRoleId): { label: string; chip: string } {
  switch (id) {
    case 'translate': return { label: t('admin.roles.translate'), chip: t('admin.roles.translateChip') };
    case 'check': return { label: t('admin.roles.check'), chip: t('admin.roles.checkChip') };
    case 'backtranslate': return { label: t('admin.roles.backtranslate'), chip: t('admin.roles.backtranslateChip') };
    case 'lead': return { label: t('admin.roles.lead'), chip: t('admin.roles.leadChip') };
  }
}

export interface RoleInfo {
  id: string;
  name: string;
  privileges: readonly Privilege[];
}

/** Running the team: what makes a role more than doing or checking the work. */
const RUNS: readonly Privilege[] = ['invite_members', 'manage_roles', 'manage_structure', 'manage_templates', 'shape_templates',
  'manage_reference', 'manage_flows', 'manage_teams', 'assign_work', 'override_checkpoints'];
const runs = (r: RoleInfo) => r.privileges.some((p) => RUNS.includes(p));
const has = (r: RoleInfo, p: Privilege) => r.privileges.includes(p);
const fewest = (list: RoleInfo[]) => [...list].sort((a, b) => a.privileges.length - b.privileges.length || a.name.localeCompare(b.name))[0];

/**
 * The four plain choices and the role each one gives, from the roles the
 * organization has: the seed role when it is there, else the closest one.
 * Back-translating is checking work (a back translation is a kind of
 * review), so without a role of its own it gives the checking role. A
 * choice with no role to give is left out. `others` are the roles no
 * choice gives, offered one tap deeper.
 */
export function plainRoleChoices(roles: readonly RoleInfo[]): { choices: { id: PlainRoleId; label: string; chip: string; icon: string; roleId: string }[]; others: RoleInfo[] } {
  const byId = (id: string) => roles.find((r) => r.id === id);
  const translate = byId('translator') ?? fewest(roles.filter((r) => has(r, 'translate') && !has(r, 'review') && !runs(r)));
  const check = byId('reviewer') ?? fewest(roles.filter((r) => has(r, 'review') && !has(r, 'translate') && !runs(r)));
  // Since decision 91 the Translator role reviews too: the role Translate gives is never also Back-translate's.
  const back = roles.find((r) => /back.?transl/i.test(r.name) && has(r, 'review'))
    ?? fewest(roles.filter((r) => r.id !== translate?.id && has(r, 'review') && has(r, 'translate') && !runs(r))) ?? check;
  const lead = byId('coordinator') ?? fewest(roles.filter((r) => has(r, 'assign_work') && !has(r, 'manage_roles')));
  const given: Record<PlainRoleId, RoleInfo | undefined> = { translate, check, backtranslate: back, lead };
  const choices = PLAIN_ROLES.flatMap((c) => (given[c.id] ? [{ ...c, ...plainRoleWords(c.id), roleId: given[c.id]!.id }] : []));
  const used = new Set(choices.map((c) => c.roleId));
  return { choices, others: roles.filter((r) => !used.has(r.id)) };
}

/** What help mode says picking one of the plain choices means (`id` a PlainRoleId); any other role, what a role is. */
export function plainRoleHelp(id: string): string {
  switch (id) {
    case 'translate': return t('admin.roles.translateHelp');
    case 'check': return t('admin.roles.checkHelp');
    case 'backtranslate': return t('admin.roles.backtranslateHelp');
    case 'lead': return t('admin.roles.leadHelp');
    default: return t('admin.invite.pickRoleHelp');
  }
}

// ---- a role's switches --------------------------------------------------------------

/**
 * A role's permissions as three groups of switches (demo ADR-039). A few
 * permissions share one switch: setting up a language covers its passages
 * and how they divide; choosing who checks covers the review groups. Every
 * permission is under exactly one switch (tested). Titles and labels are
 * read when shown, in the language showing (getters, never at load).
 */
export const ROLE_SWITCHES: { readonly title: string; rows: { readonly label: string; privileges: Privilege[] }[] }[] = [
  { get title() { return t('admin.switches.doTheWork'); }, rows: [
    { get label() { return t('admin.switches.record'); }, privileges: ['translate'] },
    { get label() { return t('admin.switches.addNotes'); }, privileges: ['fill_reference'] },
    { get label() { return t('admin.switches.askForChecks'); }, privileges: ['send_to_reviewers'] }
  ] },
  { get title() { return t('admin.switches.checkTheWork'); }, rows: [
    { get label() { return t('admin.switches.checkRecordings'); }, privileges: ['review'] },
    { get label() { return t('admin.switches.seeEveryonesWork'); }, privileges: ['view_status'] }
  ] },
  { get title() { return t('admin.switches.runTheTeam'); }, rows: [
    { get label() { return t('admin.switches.invitePeople'); }, privileges: ['invite_members'] },
    { get label() { return t('admin.switches.setUpLanguages'); }, privileges: ['manage_structure', 'manage_templates', 'shape_templates'] },
    { get label() { return t('admin.switches.chooseBibles'); }, privileges: ['manage_reference'] },
    { get label() { return t('admin.switches.chooseWhoChecks'); }, privileges: ['manage_flows', 'manage_teams'] },
    { get label() { return t('admin.switches.assignWork'); }, privileges: ['assign_work'] },
    { get label() { return t('admin.switches.overrideChecks'); }, privileges: ['override_checkpoints'] },
    { get label() { return t('admin.switches.manageRoles'); }, privileges: ['manage_roles'] }
  ] }
];

/** On, off, or only some of what the switch covers (a role made before the switches). */
export function switchState(privileges: readonly Privilege[], row: { privileges: readonly Privilege[] }): 'on' | 'off' | 'some' {
  const n = row.privileges.filter((p) => privileges.includes(p)).length;
  return n === 0 ? 'off' : n === row.privileges.length ? 'on' : 'some';
}

/** Flip a switch: all of what it covers on (from off or some), or all off. In the canonical order. */
export function flipSwitch(privileges: readonly Privilege[], row: { privileges: readonly Privilege[] }): Privilege[] {
  const on = switchState(privileges, row) !== 'on';
  const next = new Set(privileges.filter((p) => !row.privileges.includes(p)));
  if (on) for (const p of row.privileges) next.add(p);
  return PRIVILEGES.filter((p) => next.has(p));
}

// ---- who holds a role, and what each permission lets them do (ORG-3, ORG-4) ----------

/** The demo's permission names and what each one lets someone do (data.ts PRIVILEGE_DESC), in the language showing. */
function privilegeInfo(p: Privilege): { label: string; desc: string } {
  switch (p) {
    case 'manage_structure': return { label: t('config.privileges.manageStructure.label'), desc: t('config.privileges.manageStructure.desc') };
    case 'invite_members': return { label: t('config.privileges.inviteMembers.label'), desc: t('config.privileges.inviteMembers.desc') };
    case 'manage_roles': return { label: t('config.privileges.manageRoles.label'), desc: t('config.privileges.manageRoles.desc') };
    case 'manage_templates': return { label: t('config.privileges.manageTemplates.label'), desc: t('config.privileges.manageTemplates.desc') };
    case 'shape_templates': return { label: t('config.privileges.shapeTemplates.label'), desc: t('config.privileges.shapeTemplates.desc') };
    case 'manage_reference': return { label: t('config.privileges.manageReference.label'), desc: t('config.privileges.manageReference.desc') };
    case 'manage_flows': return { label: t('config.privileges.manageFlows.label'), desc: t('config.privileges.manageFlows.desc') };
    case 'manage_teams': return { label: t('config.privileges.manageTeams.label'), desc: t('config.privileges.manageTeams.desc') };
    case 'assign_work': return { label: t('config.privileges.assignWork.label'), desc: t('config.privileges.assignWork.desc') };
    case 'override_checkpoints': return { label: t('config.privileges.overrideCheckpoints.label'), desc: t('config.privileges.overrideCheckpoints.desc') };
    case 'translate': return { label: t('config.privileges.translate.label'), desc: t('config.privileges.translate.desc') };
    case 'fill_reference': return { label: t('config.privileges.fillReference.label'), desc: t('config.privileges.fillReference.desc') };
    case 'send_to_reviewers': return { label: t('config.privileges.sendToReviewers.label'), desc: t('config.privileges.sendToReviewers.desc') };
    case 'review': return { label: t('config.privileges.review.label'), desc: t('config.privileges.review.desc') };
    case 'view_status': return { label: t('config.privileges.viewStatus.label'), desc: t('config.privileges.viewStatus.desc') };
  }
}

/** Each permission's name and what it lets someone do, read when shown (so in the language showing). */
export const PRIVILEGE_INFO = Object.fromEntries(PRIVILEGES.map((p) => [p, {
  get label() { return privilegeInfo(p).label; },
  get desc() { return privilegeInfo(p).desc; }
}])) as Record<Privilege, { readonly label: string; readonly desc: string }>;

type ViewLevel = Scope['level'];
/** The level the roles are seen from, by name. */
export function levelLabel(level: ViewLevel): string {
  return level === 'org' ? t('config.levels.org') : t('config.levels.language');
}

/**
 * Which home the roles screens are seen from (demo `roleViewLevel`): an
 * explicit `level` param, a language when a `languageId` came along, else the
 * highest scope this person manages.
 */
export function viewLevelFrom(params: Record<string, string>, adminScope: Scope | null): ViewLevel {
  const level = params['level'];
  if (level === 'org' || level === 'language') return level;
  if (params['languageId']) return 'language';
  return adminScope?.level === 'language' ? 'language' : 'org';
}

interface RoleRow {
  roleId: string;
  name: string;
  privileges: Privilege[];
  members: number;
  /** Ships with every organization (the five fixed roles). */
  builtIn: boolean;
  /**
   * Defined above the level it is seen from, so view only there (ORG-3).
   * Every role lives in the organization, so seen from a language every
   * role is inherited.
   */
  inherited: boolean;
}

interface RoleHolder {
  profileId: string;
  scope: Scope;
  /** The membership itself, as Edit member opens it (`memberEntries` keys; UI audit, finding 97). */
  entry: string;
}

/** Everyone holding a role, at any scope. */
export function holdersOf(org: OrgState | null, roleId: string): RoleHolder[] {
  const out: RoleHolder[] = [];
  for (const [profileId, byScope] of Object.entries(org?.members ?? {})) {
    for (const [key, m] of Object.entries(byScope)) {
      if (m.removed.value || m.roleId.value !== roleId) continue;
      out.push({ profileId, scope: m.scope, entry: `${profileId}|${key}` });
    }
  }
  return out;
}

/** The roles as the Roles screen lists them: the shipped ones first, in their order, then the organization's own by name. */
export function roleRows(org: OrgState | null, level: ViewLevel): RoleRow[] {
  const seedOrder = SEED_ROLES.map((r) => r.roleId);
  return Object.entries(org?.roles ?? {})
    .filter(([, r]) => !r.retired && r.name.hlc !== '')
    .map(([roleId, r]) => ({
      roleId,
      name: r.name.value,
      privileges: r.privileges.value ?? [],
      members: holdersOf(org, roleId).length,
      builtIn: seedOrder.includes(roleId),
      inherited: level !== 'org'
    }))
    .sort((a, b) => {
      const ia = seedOrder.indexOf(a.roleId), ib = seedOrder.indexOf(b.roleId);
      if (ia !== ib) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      return a.name.localeCompare(b.name);
    });
}

/** The organization's name, or the language's name. */
export function scopeName(scope: Scope, org: OrgState | null): string {
  if (scope.level === 'org') return org?.org?.value.name ?? t('config.unnamedOrg');
  return languageName(org, scope.languageId);
}
