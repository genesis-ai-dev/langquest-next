/**
 * Single authority for navigation, ported from the UX demo's `flow.ts`
 * (ng-langquest-ux, vendored as test/spec-flow.json). Every screen id and
 * every edge below is the demo's, in the demo's order, with its nav mode and
 * permission gate; `test/specParity.test.ts` holds this file to it edge by
 * edge. `go()` refuses undeclared transitions, so the app and the demo's
 * screen map cannot drift. `home_hub` resolves to the session's home at
 * runtime (session.ts). App-only edges sit at the end, each with a reason in
 * the parity test's drift log. The demo's project level (Project Home, New
 * Project) is not here: an organization holds languages directly
 * (docs/decisions.md 63), and the parity test lists what that drops.
 */
import { t } from '../i18n';

export const SCREEN_IDS = [
  // 1 Getting in
  'sign_in', 'terms_privacy', 'explore_home', 'create_account', 'scan_qr', 'welcome', 'welcome_back', 'vision',
  // 2 No organization yet
  'intent_chooser', 'create_org', 'request_access',
  // 3 Home and finding passages
  'my_work', 'status_home', 'map_home', 'book_map',
  // 4 A passage
  'passage_record', 'version_detail', 'review_detail', 'ask_someone', 'guest_review', 'add_record',
  // 5 Doing the work
  'study_guide', 'study_step', 'workspace', 'review_capture', 'back_translation', 'key_terms', 'key_term_detail',
  // 6 Account (Inbox and Settings tabs)
  'inbox_home', 'settings_home', 'profile_edit', 'org_switcher', 'sign_out_confirm',
  // 7 Running the organization (Manage tab)
  'org_home', 'language_home', 'new_language', 'members_list', 'invite_member',
  'invite_qr', 'edit_member', 'roles_home', 'role_editor',
  // 8 Method and content
  'flows_home', 'flow_editor', 'templates_home', 'template_editor', 'book_structure',
  'reference_home', 'material_editor',
  // App only: the local log, realtime state and transfers; account deletion (store rules);
  // the Reports section on wide windows (docs/decisions.md 57)
  'sync_status', 'delete_account', 'reports_home', 'reports_language',
  // App only: reference material by level, its coverage and one passage's (docs/reference-material.md)
  'reference_bibles', 'reference_source', 'reference_guides', 'reference_coverage', 'passage_reference',
  // App only: the guide editor (docs/reference-material.md)
  'guide_editor',
  // App only: exploring Bibles beside a passage (docs/reference-material.md)
  'bible_explore',
  // App only: the simple redesign (decision 71): microphone setup by ear, and getting a language ready
  'get_ready',
  // App only: one of a language's checks, with its people, questions and helps (decision 91)
  'check_editor',
  // App only: a cluster of languages, a name the organization puts on them (decision 108, demo ADR-045)
  'cluster_home',
  // App only: LangQuest support's authenticator and every organization, read-only (decision 158)
  'global_viewer',
  // App only: Forgot password, and the new password its emailed link opens (decision 200)
  'forgot_password', 'new_password',
  // App only: phones near each other bring each other up to date with no internet (docs/nearby-sync-plan.md 5.8)
  'share_nearby',
  // App only: a teammate's phone lets a new person in with no internet, and the new phone's progress (docs/nearby-sync-plan.md 14.1)
  'let_someone_in', 'join_offline',
  // App only: getting and checking the install file a new phone needs, online before a trip (docs/nearby-sync-plan.md 14.4)
  'get_install_file', 'give_app',
  // App only: the fields a key word holds, chosen at the organization and in a language (docs/decisions/2026-11-30-key-word-fields.md)
  'key_word_fields',
  // App only: the organization's shared key words, which each language links its own words to (docs/decisions/2026-11-30-shared-key-words.md)
  'shared_key_words', 'shared_key_word',
  // App only: an organization's files become its guides, notes and key words, on a computer (docs/own-content.md)
  'own_content'
] as const;

export type ScreenId = (typeof SCREEN_IDS)[number];

/**
 * Demo screens the app leaves out on purpose, with the reason. Every demo
 * edge to or from one of them goes with it; the parity tests hold the rest.
 */
export const DROPPED_SCREENS: Record<string, string> = {
  // i18n-ignore: reasons for developers, read by the parity tests
  project_home: 'no project level (docs/decisions.md 63): an organization holds languages directly',
  // i18n-ignore: reasons for developers, read by the parity tests
  new_project: 'no project level (docs/decisions.md 63): languages are added from the organization (New Language)',
  // i18n-ignore: reasons for developers, read by the parity tests
  review_teams: 'no review teams (docs/decisions.md 91): people are put on a check, on the check itself (check_editor)',
  // i18n-ignore: reasons for developers, read by the parity tests
  review_team_editor: 'no review teams (docs/decisions.md 91): people are put on a check, on the check itself (check_editor)',
  // i18n-ignore: reasons for developers, read by the parity tests
  template_picker: "a language's Content template page lists the other templates under the one it uses (docs/decisions.md 138)"
};
/**
 * Demo edges the app leaves out on purpose, with the reason. The parity test
 * holds every other demo edge.
 */
export const DROPPED_EDGES: Record<string, string> = {
  // i18n-ignore: reasons for developers, read by the parity tests
  'intent_chooser->sign_in': '"Join your team" has no Back: a signed-in person with no organization leaves only by Sign out, which confirms first (NOORG-003, decided 2026-10-13)'
};

export type NodeId = ScreenId | 'home_hub';

export type Mode = 'push' | 'replace' | 'back' | 'reset' | 'popTo';

/**
 * Who may traverse an edge (demo `EdgeGate`). Gates are permissions (who
 * MAY act), never the method (ADR-006). Omitted = anyone who can reach the
 * from-screen. `session.ts` maps each onto privileges (`edgeAllowed`).
 *  - guest: only while signed out
 *  - home: role dispatch; relevant iff `to` is this session's home
 *  - translator: Translate · reviewer: Review · contributor: Translate or Review
 *  - asker: Ask for Reviews or Assign Work · assigner: Assign Work
 *  - manageTemplates / manageReference / manageFlows: the matching Manage permission
 *  - shapeTemplates: Shape Content Templates (or Manage Content Templates)
 */
type Gate =
  | 'guest' | 'home'
  | 'translator' | 'reviewer' | 'contributor' | 'asker' | 'assigner'
  | 'manageTemplates' | 'manageReference' | 'manageFlows' | 'shapeTemplates';

export interface Edge {
  from: NodeId;
  to: NodeId;
  mode?: Mode;
  when?: Gate;
}

const e = (from: NodeId, to: NodeId, mode?: Mode, when?: Gate): Edge => ({
  from,
  to,
  ...(mode ? { mode } : {}),
  ...(when ? { when } : {})
});

export const EDGES: Edge[] = [
  e('sign_in', 'welcome', 'replace'), // Sign In · email contains “first”
  e('sign_in', 'welcome_back', 'replace'), // Sign In · a LangQuest v2 account
  e('sign_in', 'terms_privacy', undefined, 'guest'), // tap Terms & Privacy
  e('sign_in', 'home_hub', 'replace'), // Sign In
  e('sign_in', 'create_account', undefined, 'guest'), // tap Create Account
  e('sign_in', 'explore_home', undefined, 'guest'), // tap Browse public projects
  e('sign_in', 'scan_qr', undefined, 'guest'), // tap Scan a code
  e('create_account', 'scan_qr', undefined, 'guest'), // tap Scan an invite
  e('create_account', 'home_hub', 'replace'), // tap Create Account
  e('create_account', 'sign_in', 'back', 'guest'), // tap Back
  e('scan_qr', 'welcome', 'replace'), // tap Join as …
  e('scan_qr', 'home_hub', 'replace'), // tap Sign in as … (a helper's sign-in code)
  e('scan_qr', 'sign_in', 'reset', 'guest'), // tap I already have an account (guest only)
  e('scan_qr', 'sign_in', 'back', 'guest'), // tap Back (from sign-in)
  e('scan_qr', 'create_account', 'back', 'guest'), // tap Back (from create account)
  e('scan_qr', 'intent_chooser', 'back'), // tap Back (from intent)
  e('terms_privacy', 'sign_in', 'back', 'guest'), // tap Back
  e('welcome', 'passage_record', 'reset', 'contributor'), // tap Show me how · practice passage
  e('welcome', 'home_hub', 'replace'), // tap Skip for now / Get started
  e('welcome', 'vision'), // tap What is LangQuest?
  e('welcome_back', 'passage_record', 'reset'), // tap Keep going on {passage}
  e('welcome_back', 'home_hub', 'replace'), // tap Go to My Work
  e('vision', 'welcome', 'back'), // tap Back / Done (from welcome)
  e('explore_home', 'sign_in', 'reset', 'guest'), // tap Sign In (guest only)
  e('explore_home', 'sign_in', 'back', 'guest'), // tap Back (from sign-in)
  e('home_hub', 'intent_chooser', 'replace', 'home'), // route · no-org
  e('home_hub', 'my_work', 'replace', 'home'), // route · trans / review / admin-*
  e('home_hub', 'status_home', 'replace', 'home'), // route · view-*
  e('my_work', 'workspace', undefined, 'translator'), // tap Record / Continue
  e('my_work', 'review_capture', undefined, 'reviewer'), // tap Review
  e('my_work', 'back_translation', undefined, 'reviewer'), // tap Start (back translation)
  e('my_work', 'passage_record'), // tap Respond / waiting / recent passage
  e('my_work', 'passage_record', undefined, 'contributor'), // tap a practice row (Getting started)
  e('my_work', 'new_language', undefined, 'assigner'), // tap Add a language (Getting started · admin)
  e('my_work', 'flows_home', undefined, 'manageFlows'), // tap Choose its review flow (Getting started · admin)
  e('my_work', 'invite_member', undefined, 'assigner'), // tap Invite your team (Getting started · admin)
  e('my_work', 'roles_home', undefined, 'assigner'), // tap See the roles (Getting started · admin)
  e('roles_home', 'my_work', 'back'), // tap Back (from My Work)
  e('new_language', 'my_work', 'back'), // tap Create Language (from My Work)
  e('flows_home', 'my_work', 'back'), // tap Back (from My Work)
  e('invite_member', 'my_work', 'back'), // tap Send invite (from My Work)
  e('invite_qr', 'my_work', 'popTo'), // tap Done (from My Work)
  e('passage_record', 'my_work', 'back'), // tap Back (from My Work)
  e('my_work', 'templates_home', undefined, 'shapeTemplates'), // tap Open on a content template task
  e('my_work', 'book_structure', undefined, 'manageTemplates'), // tap Divide Romans (a book waiting to be divided)
  e('book_structure', 'my_work', 'back'), // tap Back (from My Work)
  e('intent_chooser', 'create_org'), // tap Create an organization
  e('intent_chooser', 'request_access'), // tap Join an existing org
  e('intent_chooser', 'scan_qr'), // tap Join with QR code
  e('intent_chooser', 'explore_home'), // tap Explore projects
  e('create_org', 'my_work', 'replace'), // tap Create Organization → org-admin
  e('create_org', 'intent_chooser', 'back'), // tap Back
  e('request_access', 'intent_chooser', 'replace'), // tap Send request · shown sent
  e('request_access', 'intent_chooser', 'back'), // tap Back
  e('status_home', 'map_home'), // tap language
  e('map_home', 'status_home', 'back'), // tap Back
  e('language_home', 'map_home'), // tap Passage map
  e('map_home', 'passage_record'), // tap search result
  e('map_home', 'book_map'), // tap book
  e('book_map', 'map_home', 'back'), // tap Back
  e('book_map', 'passage_record'), // tap chapter
  e('passage_record', 'book_map', 'back'), // tap Back
  e('passage_record', 'map_home', 'back'), // tap Back
  e('passage_record', 'workspace', undefined, 'translator'), // tap Record it / Record a fix / New version
  e('passage_record', 'review_capture', undefined, 'reviewer'), // tap Review it now
  e('passage_record', 'back_translation', undefined, 'reviewer'), // tap Back-translate it
  e('passage_record', 'ask_someone', undefined, 'asker'), // tap Ask someone
  e('passage_record', 'add_record', undefined, 'contributor'), // tap Already happened (on a step)
  e('passage_record', 'study_guide'), // tap Start / Continue the study
  e('passage_record', 'study_step'), // tap a study step (Details)
  e('passage_record', 'version_detail'), // tap version
  e('passage_record', 'review_detail'), // tap review
  e('version_detail', 'passage_record', 'popTo'), // tap passage name (top)
  e('version_detail', 'passage_record', 'back'), // tap Back
  e('version_detail', 'review_detail'), // tap review of this version
  e('version_detail', 'key_term_detail'), // tap tied key term
  e('review_detail', 'passage_record', 'popTo'), // tap passage name (top)
  e('review_detail', 'passage_record', 'back'), // tap Back
  e('review_detail', 'version_detail'), // tap reviewed version
  e('review_detail', 'workspace', undefined, 'translator'), // tap Record a fix
  e('ask_someone', 'passage_record', 'popTo'), // tap Send request
  e('ask_someone', 'passage_record', 'back'), // tap Back
  e('ask_someone', 'guest_review'), // they open the link · no account
  e('add_record', 'passage_record', 'popTo'), // tap Looks good / Needs changes / Save to the record
  e('add_record', 'passage_record', 'back'), // tap Back
  e('add_record', 'key_term_detail'), // tap key term
  e('add_record', 'study_guide'), // tap Open the study
  e('add_record', 'study_step'), // tap a study step
  e('study_guide', 'study_step'), // tap a step / Continue
  e('study_guide', 'workspace', undefined, 'translator'), // tap Record it
  e('study_guide', 'passage_record', 'popTo'), // tap passage name (top)
  e('study_guide', 'passage_record', 'back'), // tap Back (from record)
  e('study_guide', 'workspace', 'back'), // tap Back (from workspace)
  e('study_guide', 'review_capture', 'back'), // tap Back (from review)
  e('study_step', 'study_guide', 'popTo'), // tap Done (last step) / All steps / study name (top)
  e('study_step', 'passage_record', 'popTo'), // tap passage name (top)
  e('study_step', 'key_term_detail'), // tap FIA key term
  e('study_step', 'workspace', undefined, 'translator'), // tap Record the first draft
  e('study_step', 'study_guide', 'back'), // tap Back
  e('study_step', 'passage_record', 'back'), // tap Back (from record)
  e('study_step', 'review_capture', 'back'), // tap Back (from review)
  e('study_step', 'workspace', 'back'), // tap Back (from workspace)
  e('key_term_detail', 'study_step', 'back'), // tap Back (from study)
  e('workspace', 'passage_record', 'popTo'), // tap Publish → confirm
  e('workspace', 'key_term_detail'), // tap key term
  e('workspace', 'key_terms'), // tap All key terms
  e('workspace', 'study_step'), // tap a step in the Study tray
  e('workspace', 'study_guide'), // tap Open the study
  e('workspace', 'passage_record', 'back'), // tap Back (from record)
  e('workspace', 'my_work', 'back'), // tap Back (from My Work)
  e('workspace', 'review_detail', 'back'), // tap Back (from review)
  e('review_capture', 'passage_record', 'popTo'), // tap Looks good / Needs changes
  e('review_capture', 'key_term_detail'), // tap key term
  e('review_capture', 'study_guide'), // tap Open the study
  e('review_capture', 'study_step'), // tap a study step
  e('review_capture', 'passage_record', 'back'), // tap Back (from record)
  e('review_capture', 'my_work', 'back'), // tap Back (from My Work)
  e('back_translation', 'passage_record', 'popTo'), // tap Save back translation
  e('back_translation', 'passage_record', 'back'), // tap Back (from record)
  e('back_translation', 'my_work', 'back'), // tap Back (from My Work)
  e('org_home', 'members_list'), // tap Members
  e('org_home', 'roles_home'), // tap Setup, then Roles
  e('org_home', 'templates_home', undefined, 'manageTemplates'), // tap Setup, then Content Templates
  e('org_home', 'reference_home', undefined, 'manageReference'), // tap Setup, then Reference Material
  e('org_home', 'flows_home', undefined, 'manageFlows'), // tap Setup, then Review Flows
  e('language_home', 'members_list'), // tap Members
  e('language_home', 'roles_home'), // tap Setup, then Roles
  e('language_home', 'org_home', 'popTo'), // tap org breadcrumb
  e('language_home', 'templates_home', undefined, 'manageTemplates'), // tap Setup, then Content Templates
  e('language_home', 'reference_home', undefined, 'manageReference'), // tap Setup, then Reference Material
  e('language_home', 'flows_home', undefined, 'manageFlows'), // tap Setup, then Review Flows
  e('members_list', 'invite_member'), // tap Invite
  e('org_home', 'invite_member', undefined, 'assigner'), // tap Invite people
  e('members_list', 'edit_member'), // tap Edit on an editable member
  e('edit_member', 'members_list', 'back'), // tap Save Assignment
  e('inbox_home', 'edit_member', undefined, 'assigner'), // tap Accept join request
  e('edit_member', 'inbox_home', 'back'), // tap Assign Role · from inbox
  e('invite_member', 'invite_qr'), // tap Invite by QR code
  e('invite_qr', 'role_editor'), // tap Create a new role
  e('invite_qr', 'members_list', 'popTo'), // tap Done
  e('invite_qr', 'invite_member', 'back'), // tap Back
  e('roles_home', 'role_editor'), // tap role / New Role
  e('role_editor', 'invite_qr', undefined, 'assigner'), // tap Invite someone as … (assigner)
  e('invite_qr', 'role_editor', 'back'), // tap Back (from a role)
  e('role_editor', 'edit_member', undefined, 'assigner'), // tap member with this role
  e('templates_home', 'template_editor', undefined, 'manageTemplates'), // tap Edit levels / a template / New template
  e('template_editor', 'templates_home', 'back'), // tap Save / Back
  e('templates_home', 'book_structure', undefined, 'shapeTemplates'), // tap a book / Open the outline
  e('book_structure', 'templates_home', 'back'), // tap Back
  e('book_map', 'book_structure', undefined, 'shapeTemplates'), // tap Edit passages
  e('book_structure', 'book_map', 'back'), // tap Back (from the map)
  e('reference_home', 'material_editor', undefined, 'manageReference'), // tap material
  e('material_editor', 'reference_home', 'back'), // tap Save / Back
  e('flows_home', 'flow_editor', undefined, 'manageFlows'), // tap flow / New flow
  e('flow_editor', 'flows_home', 'back'), // tap Save / Back
  e('reference_home', 'key_terms'), // tap Key Terms
  e('key_terms', 'reference_home', 'back'), // tap Back
  e('key_terms', 'workspace', 'back'), // tap Back (from workspace)
  e('key_terms', 'key_term_detail'), // tap term
  e('key_term_detail', 'key_terms', 'back'), // tap Back
  e('key_term_detail', 'version_detail'), // tap where it's used
  e('key_term_detail', 'passage_record'), // tap a passage not recorded yet
  e('inbox_home', 'passage_record'), // tap update about a passage
  e('my_work', 'inbox_home'), // tap the bell (updates)
  e('settings_home', 'inbox_home'), // App only: the bell on Me too (2026-11-30)
  e('settings_home', 'profile_edit'), // tap Edit Profile (the account card, opening Edit Account)
  e('settings_home', 'org_switcher'), // tap Switch Organization
  e('org_switcher', 'create_org'), // App only: tap New organization
  e('create_org', 'org_switcher', 'back'),
  e('settings_home', 'my_work', 'reset'), // tap Getting started
  e('settings_home', 'vision'), // tap What is LangQuest?
  e('vision', 'settings_home', 'back'), // tap Back / Done (from Settings)
  e('settings_home', 'sign_out_confirm'), // tap Sign Out
  e('sign_out_confirm', 'sign_in', 'reset'), // tap Confirm
  e('sign_out_confirm', 'settings_home', 'back'), // tap Cancel

  // ---- app only (reasons in test/specParity.test.ts) ----
  e('settings_home', 'sync_status'),
  e('my_work', 'sync_status'),
  e('sync_status', 'passage_record'), // tap a change waiting or refused: the passage it is about
  e('sync_status', 'settings_home', 'back'),
  e('scan_qr', 'create_account', undefined, 'guest'),
  e('create_account', 'welcome', 'replace'),
  e('scan_qr', 'sign_out_confirm'),
  e('explore_home', 'request_access'),
  e('request_access', 'scan_qr'), // Not here? Scan their code (UI audit, finding 69)
  e('org_switcher', 'scan_qr'), // Scan their code: join another organization or language with this account (LAN-197)
  e('scan_qr', 'org_switcher', 'back'),
  e('org_switcher', 'request_access'), // Find your organization, with this account (LAN-197)
  e('request_access', 'org_switcher', 'back'),
  e('inbox_home', 'members_list', undefined, 'assigner'),
  e('create_account', 'terms_privacy', undefined, 'guest'),
  e('scan_qr', 'terms_privacy', undefined, 'guest'),
  e('org_home', 'new_language'),
  e('org_home', 'language_home'),
  e('new_language', 'org_home', 'back'),
  e('profile_edit', 'delete_account'), // Edit Account's Delete account (decision 71, amended 2026-12-01)
  e('intent_chooser', 'delete_account'),
  e('delete_account', 'sign_in', 'reset'),
  e('delete_account', 'profile_edit', 'back'),
  e('delete_account', 'intent_chooser', 'back'),
  e('reports_home', 'reports_language'),
  e('reports_language', 'map_home'), // tap Feedback to answer / Open requests: the map, filtered to them
  e('reports_language', 'reports_home', 'back'),
  e('reference_home', 'reference_bibles', undefined, 'manageReference'),
  e('reference_bibles', 'reference_home', 'back'),
  e('reference_bibles', 'reference_source', undefined, 'manageReference'),
  e('reference_source', 'reference_bibles', 'back'),
  e('reference_home', 'reference_guides', undefined, 'manageReference'),
  e('reference_guides', 'reference_home', 'back'),
  e('reference_guides', 'material_editor', undefined, 'manageReference'),
  e('material_editor', 'reference_guides', 'back'),
  e('reference_home', 'reference_coverage', undefined, 'manageReference'),
  e('reference_coverage', 'reference_home', 'back'),
  e('reference_coverage', 'passage_reference', undefined, 'manageReference'),
  e('passage_reference', 'reference_coverage', 'back'),
  e('passage_record', 'passage_reference'),
  e('passage_reference', 'passage_record', 'back'),
  // What helps here (demo ADR-042): Add a help writes a note for translators under the passage's text,
  // and a key word in these verses opens with its verses and how other languages say it.
  e('passage_reference', 'material_editor', undefined, 'manageReference'),
  e('material_editor', 'passage_reference', 'back'),
  e('passage_reference', 'key_term_detail'),
  e('key_term_detail', 'passage_reference', 'back'),
  e('reference_home', 'guide_editor', undefined, 'manageReference'),
  e('guide_editor', 'reference_home', 'back'),
  e('study_guide', 'guide_editor', undefined, 'manageReference'),
  e('guide_editor', 'study_guide', 'back'),
  e('reference_guides', 'guide_editor', undefined, 'manageReference'),
  e('guide_editor', 'reference_guides', 'back'),
  // More Bibles, from the source reader beside a passage (docs/reference-material.md).
  e('workspace', 'bible_explore'),
  e('study_guide', 'bible_explore'),
  e('study_step', 'bible_explore'),
  e('review_capture', 'bible_explore'),
  e('add_record', 'bible_explore'),
  e('bible_explore', 'workspace', 'back'),
  e('bible_explore', 'study_guide', 'back'),
  e('bible_explore', 'study_step', 'back'),
  e('bible_explore', 'review_capture', 'back'),
  e('bible_explore', 'add_record', 'back'),
  // App only: getting a language ready from My Work (demo ADR-039)
  e('my_work', 'reference_home', undefined, 'manageReference'),
  e('my_work', 'invite_qr', undefined, 'assigner'),
  // App only: a new role while inviting or admitting someone (demo ADR-039, amended 2026-10-08)
  e('invite_member', 'role_editor'),
  e('edit_member', 'role_editor'),
  // App only: the simple redesign (decision 71)
  // The study is one reader for both nodes (decision 71, demo ADR-035): its key words and glossary open a key term from either,
  // and the guide editor is offered from either (the steps sheet).
  e('study_guide', 'key_term_detail'),
  e('key_term_detail', 'study_guide', 'back'),
  e('study_step', 'guide_editor', undefined, 'manageReference'),
  e('guide_editor', 'study_step', 'back'),
  e('my_work', 'get_ready', undefined, 'assigner'),
  e('get_ready', 'my_work', 'back'),
  e('language_home', 'get_ready'),
  e('get_ready', 'language_home', 'back'),
  // App only: the simple redesign's Home and Me (decision 71, demo ADR-032)
  e('my_work', 'edit_member', undefined, 'assigner'),
  e('edit_member', 'my_work', 'back'),
  // App only: the four questions, one screen each, and where each answer is made in full (decision 71, demo ADR-039)
  e('get_ready', 'get_ready'),
  e('get_ready', 'template_editor', undefined, 'manageTemplates'),
  e('get_ready', 'templates_home', undefined, 'manageTemplates'),
  e('get_ready', 'reference_bibles', undefined, 'manageReference'),
  e('get_ready', 'bible_explore'), // a Bible's play button opens it to hear (UI audit, finding 57)
  e('bible_explore', 'get_ready', 'back'),
  e('get_ready', 'reference_guides', undefined, 'manageReference'),
  e('get_ready', 'reference_home', undefined, 'manageReference'),
  e('get_ready', 'material_editor', undefined, 'manageReference'),
  e('get_ready', 'key_terms'),
  e('get_ready', 'flow_editor', undefined, 'manageFlows'),
  e('get_ready', 'flows_home', undefined, 'manageFlows'),
  e('get_ready', 'role_editor'),
  e('new_language', 'role_editor'), // Invite its translators: Something else, make a new role
  // App only: New language's questions make their own answer where none fits (decision 71):
  // an outline for something other than the Bible; and its checks open on their own pages before it exists (decision 146)
  e('new_language', 'template_editor', undefined, 'manageTemplates'),
  e('new_language', 'check_editor', undefined, 'manageFlows'),
  // App only: a ready language's page (decision 71, demo ADR-039): letting someone in. Its checks open from its Review flow (decision 138).
  e('language_home', 'edit_member', undefined, 'assigner'),
  // A language's checks (decision 91): one check, and a help a reviewer opens from it.
  e('flow_editor', 'check_editor'),
  // App only: a check's people, questions and each help with choices are pages of their own (decision 130)
  e('check_editor', 'check_editor'),
  e('review_capture', 'material_editor'),
  // A check's questions, from where asking shows them, for whoever sets up the checks (LAN-85)
  e('passage_record', 'check_editor', undefined, 'manageFlows'),
  e('ask_someone', 'check_editor', undefined, 'manageFlows'),
  // App only: Content Templates' "By language" rows open that language's own template view (TPL-1, SETUP-032)
  e('templates_home', 'templates_home', undefined, 'manageTemplates'),
  // App only: signing out of "Join your team" goes through the same confirmation as Me (NOORG-004, decision 60)
  e('intent_chooser', 'sign_out_confirm'),
  e('sign_out_confirm', 'intent_chooser', 'back'),
  // App only: a cluster's page (decision 108, demo ADR-045): its languages, a new one already in it,
  // and New language opening the cluster it made of languages already here
  e('org_home', 'cluster_home'),
  e('cluster_home', 'language_home'),
  e('cluster_home', 'new_language'),
  e('cluster_home', 'org_home', 'back'),
  e('new_language', 'cluster_home', 'replace'),
  e('new_language', 'cluster_home', 'back'),
  // App only: a version's page edits it into a new draft, as the Versions page does (LAN-83)
  e('version_detail', 'workspace', undefined, 'translator'),
  // App only: a Global Viewer's authenticator and every organization (decision 158). A Global Viewer
  // account belongs to no organization, so it lands on What brings you here?; inside one, the link in
  // every header opens it, as chrome does (decision 71 amended).
  e('intent_chooser', 'global_viewer'),
  e('global_viewer', 'intent_chooser', 'back'),
  // App only: a check asked of you opens from the Inbox as it does from My Work (decision 93; UI audit, finding 111)
  e('inbox_home', 'review_capture', undefined, 'reviewer'),
  e('inbox_home', 'back_translation', undefined, 'reviewer'),
  // App only: a browser's sign-out held back by unsent work shows what is waiting (UI audit, finding 115)
  e('sign_out_confirm', 'sync_status'),
  // App only: Forgot password (decision 200, docs/invites-and-accounts.md flow G). Sign In asks for a link;
  // the link (or pasting it on Scan a code) opens New password, signed in or not.
  e('sign_in', 'forgot_password', undefined, 'guest'), // tap Forgot password?
  e('forgot_password', 'sign_in', 'back', 'guest'), // tap Back
  e('forgot_password', 'scan_qr', undefined, 'guest'), // a sign-in name has no email: tap Scan a code
  e('scan_qr', 'new_password'), // paste or scan a Forgot password link
  e('new_password', 'forgot_password'), // the link expired: tap Send a new link
  e('new_password', 'terms_privacy', undefined, 'guest'), // tap the terms line
  e('new_password', 'sign_in', 'reset', 'guest'), // tap Back with nothing under it
  e('new_password', 'home_hub', 'reset'), // tap Back with nothing under it, or Done
  // App only: Share nearby, from Sync where this phone may share (docs/nearby-sync-plan.md 5.8, experimental). Every
  // header also opens it, and Sync and offline, as chrome (docs/decisions/2026-11-30-share-nearby-in-every-header.md).
  e('sync_status', 'share_nearby'),
  e('share_nearby', 'sync_status', 'back'),
  // App only: joining without internet (docs/nearby-sync-plan.md 14.1, experimental)
  e('share_nearby', 'let_someone_in'), // tap Let someone in
  e('let_someone_in', 'share_nearby', 'back'),
  // App only: the install file, got and checked online before a trip (docs/nearby-sync-plan.md 14.4, experimental)
  e('share_nearby', 'get_install_file'), // tap Get the install file, or the line saying the file got is too old
  e('get_install_file', 'share_nearby', 'back'),
  e('let_someone_in', 'get_install_file'), // tap Get the install file under the new phone needing the app first
  e('get_install_file', 'let_someone_in', 'back'),
  e('share_nearby', 'give_app'), // tap Give the app under A new person
  e('give_app', 'share_nearby', 'back'),
  e('let_someone_in', 'give_app'), // tap Give the app under the new phone needing the app first
  e('give_app', 'let_someone_in', 'back'),
  e('give_app', 'get_install_file'), // no kept file yet: get it first
  e('get_install_file', 'give_app', 'back'),
  e('give_app', 'let_someone_in'), // sent: tap Let them in
  e('sync_status', 'get_install_file'), // tap Get the install file on Ready for offline's list
  e('get_install_file', 'sync_status', 'back'),
  e('scan_qr', 'join_offline', undefined, 'guest'), // scan a teammate's Let someone in code
  e('join_offline', 'scan_qr', undefined, 'guest'), // tap Scan a new code
  e('join_offline', 'sign_in', 'back', 'guest'), // tap Back
  e('sign_in', 'join_offline', undefined, 'guest'), // a copy left unfinished: tap Go on joining
  e('settings_home', 'scan_qr'), // someone let in offline and refused, or needing a helper's code: tap Scan a code
  e('scan_qr', 'settings_home', 'back'),
  // App only: Key word fields, from Reference material at the organization or in a language (docs/decisions/2026-11-30-key-word-fields.md)
  e('reference_home', 'key_word_fields', undefined, 'manageReference'), // tap Key word fields
  e('key_word_fields', 'reference_home', 'back'), // tap Back
  e('get_ready', 'key_word_fields', undefined, 'manageReference'), // tap Key word fields, beside the team's key words
  e('key_word_fields', 'get_ready', 'back'), // tap Back
  // App only: Bring in our own content, from the organization's Reference material (docs/own-content.md)
  e('reference_home', 'own_content', undefined, 'manageReference'), // tap Bring in our own content
  e('own_content', 'reference_home', 'back'), // tap Back, or Done
  e('inbox_home', 'own_content', undefined, 'manageReference'), // tap LangQuest's answer about the organization's content
  e('own_content', 'inbox_home', 'back'), // tap Back
  // App only: Shared key words, from Reference material and a language's key words, and a word's links (docs/decisions/2026-11-30-shared-key-words.md)
  e('reference_home', 'shared_key_words'), // tap Shared key words
  e('shared_key_words', 'reference_home', 'back'), // tap Back
  e('get_ready', 'shared_key_words'), // tap Shared key words, beside the team's key words
  e('shared_key_words', 'get_ready', 'back'), // tap Back
  e('shared_key_words', 'shared_key_word'), // tap a shared word
  e('shared_key_word', 'shared_key_words', 'back'), // tap Back
  e('key_term_detail', 'shared_key_word'), // a link's sheet: tap Open
  e('shared_key_word', 'key_term_detail', 'back'), // tap Back
  // App only: Key Words in two columns, a language's own word as a pill (docs/decisions/2026-12-01-key-words-in-two-columns.md)
  e('shared_key_words', 'key_term_detail'), // tap a word of the language
  e('key_term_detail', 'shared_key_words', 'back'), // tap Back
  // App only: a review's note opens what it is on (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md)
  e('review_detail', 'key_term_detail'), // tap a note's key word
  e('key_term_detail', 'review_detail', 'back'), // tap Back
  e('review_detail', 'study_step'), // tap a note's study step
  e('study_step', 'review_detail', 'back') // tap Back
];

/**
 * Screens that keep the tab bar. A book and a passage record sit under the
 * Map tab, and screens you read under a passage keep the bar too; task
 * screens (recording, reviewing, asking, logging) hide it and close with ✕
 * (ADR-021, NAV-4, NAV-5).
 */
export const MAP_SCREENS: ScreenId[] = ['map_home', 'status_home', 'book_map', 'passage_record'];
// The study left this list with the simple redesign (decision 71, demo ADR-035): it is a task, closed with ✕.
export const PASSAGE_READING: ScreenId[] = ['version_detail', 'review_detail', 'passage_reference'];
const MANAGE_HOMES: ScreenId[] = ['org_home', 'cluster_home', 'language_home'];
export const TAB_SCREENS: ScreenId[] = [
  'my_work', ...MAP_SCREENS, ...PASSAGE_READING, 'inbox_home', 'settings_home', ...MANAGE_HOMES, 'intent_chooser'
];

/** First forward edge from -> to, falling back to a back edge (demo `findEdge`). */
export function edgeFor(from: NodeId, to: NodeId): Edge | undefined {
  return EDGES.find((x) => x.from === from && x.to === to && x.mode !== 'back') ?? EDGES.find((x) => x.from === from && x.to === to);
}

/** A screen's name, for the browser tab and headers that name a screen (the demo's titles), in the language showing. */
export function screenTitle(id: ScreenId): string {
  return t(`screens.${id}`);
}

/** A screen's name as the web app's tab shows it (web/webPaths.ts names its address). */
export function titleFor(screen: ScreenId): string {
  return titleOf(screenTitle(screen));
}

/** The browser tab's title for a screen of this name. */
export function titleOf(name: string): string {
  return `${name} · LangQuest`;
}
