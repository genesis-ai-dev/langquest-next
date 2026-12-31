import { privilegeAllows, privilegeFor, type AnyEvent, type EventType } from '@langquest-next/core';
import { SCREEN_IDS, type ScreenId } from './flow';
import type { Session } from './session';

type ScreenEvent = EventType | 'v1.TermsAccepted' | 'v1.VisionSeen' | 'v1.WalkthroughDone' | 'v1.LanguagesKnownSet';
interface ScreenContract {
  emits: readonly ScreenEvent[];
  reads: readonly string[];
  /** Writes outside the member-only event log have an explicit RPC contract. */
  rpcs: readonly string[];
}
/**
 * The flag on someone else's note, version, review or request (reportSheet.tsx,
 * decisions.md 48): a report or block goes through the account outbox, and a
 * moderator's removal straight to the server.
 */
const REPORTS = ['report_content', 'set_blocked', 'remove_content'] as const;
const declarations: Partial<Record<ScreenId, Partial<ScreenContract>>> = {
  sign_in: { emits:['v1.TermsAccepted'],rpcs:['record_user_event'] },
  create_account: { emits:['v1.TermsAccepted'],rpcs:['record_user_event','save_profile'] },
  welcome: { emits:['v1.VisionSeen'],rpcs:['record_user_event'] },
  // What came over from v2 and what is on its way (welcomeBack.ts, demo ADR-043).
  welcome_back: { emits:['v1.VisionSeen'],rpcs:['record_user_event','v2_welcome'],reads:['highlightsOf'] },
  // A new organization's stream (createOrg.ts) and the welcome it skips
  // (markWelcomed). Its languages are added afterwards from Getting started
  // (ONB-5), each with a stream of its own (decisions.md 63).
  create_org: { emits:['v1.OrgCreated','v1.RoleDefined','v1.MemberAdded','v1.LicenseSet','v1.VisionSeen'],rpcs:['record_user_event','save_profile'],reads:['profiles'] },
  // A sent request is watched for its answer (useRequestOutcome).
  intent_chooser: { rpcs:['my_organizations_v2'],reads:['join_requests'] },
  request_access: { rpcs:['create_join_request','listed_organizations','listed_organizations_search'] },
  scan_qr: { emits:['v1.TermsAccepted'],rpcs:['preview_invite','redeem_invite_v2','my_organizations_v2','record_user_event'] },
  // Forgot password goes through the password-reset Edge Function only (decision 200); a new password signs in and accepts the terms.
  // "A phone of mine was lost or taken" is `lost` on that same call, which revokes the person's nearby keys first.
  new_password: { emits:['v1.TermsAccepted'],rpcs:['record_user_event'] },
  explore_home: { reads:['public_languages'] },
  // People asking to join show under a coordinator's Get ready card (decision 71). The lists are read off each
  // passage's line (decisions.md 143), the Get ready card as the language page reads it (useReadySummary).
  my_work: { reads:['highlightsOf','waitingOf','upNextOf','recommendedFor','deriveFlow','join_requests','profiles','notifications'] },
  status_home: { reads:['languageProgress'] },
  // A section whose divisions changed since it was recorded is marked (earlier.tsx, decision 80):
  // the numberings come from the library.
  // Whoever may edit templates changes the open language's folders, lessons and books here, as its own copy of the template
  // (LAN-239), and whoever fills in the team's words titles them, typed or said (LAN-48).
  map_home: { emits:['v1.TemplateSelected','v1.UnitAdded','v1.UnitHidden','v1.UnitRenamed','v1.UnitPlaced','v1.UnitTitleSet','v1.UnitTitleRecordingSet',
    'v1.LibraryItemDefined','v1.LibraryVersionPublished','v1.LibrarySubscribed','v1.LibraryPinned'],
    reads:['derivePassage','unitPlace','languageProgress','earlierSections','library'],
    rpcs:['library_shared_items','library_get_documents','library_adopt','library_put_document','library_template_users'] },
  book_map: { reads:['derivePassage','unitPlace','earlierSections','library'],rpcs:['library_get_documents'] },
  // Send to … (ADR-029) asks the usual reviewer or review team in one tap.
  // Versions deletes a draft; its Undo composes it again (decisions.md 83).
  // Your own review or note is taken back from its check or the history (decisions.md 111).
  passage_record: { emits:['v1.DepartureRecorded','v1.DepartureUndone','v1.RequestMade','v2.RequestMade','v1.RequestWithdrawn','v1.NoteAdded','v1.NoteWithdrawn','v1.ReviewWithdrawn','v1.TakeArchived','v1.TakeComposed','v1.KeyTermUseKept'],
    reads:['derivePassage','recordTimeline','reviewGrid','studyMarksFor','earlierSections','library'],rpcs:[...REPORTS,'library_get_documents'] },
  version_detail: { reads:['derivePassage','keyTermLinksFor'],rpcs:REPORTS },
  review_detail: { emits:['v1.DepartureRecorded','v1.DepartureUndone','v1.ReviewWithdrawn'],reads:['derivePassage','questionsForKind'],rpcs:REPORTS },
  ask_someone: { emits:['v1.RequestMade','v2.RequestMade','v1.RequestWithdrawn'],reads:['derivePassage','questionsForKind'] },
  // Background's Bible takes a note on a verse (simple/review.tsx); a note at a moment of the version is a review artifact.
  review_capture: { emits:['v1.ReviewRecorded','v1.ReviewWithdrawn','v1.ReferencesUsed','v1.NoteAdded','v1.NoteWithdrawn'],reads:['derivePassage','questionsForKind','recommendedFor'],rpcs:REPORTS },
  add_record: { emits:['v1.ReviewRecorded','v1.ReviewWithdrawn','v1.ReferencesUsed','v1.NoteAdded'],reads:['derivePassage','questionsForKind','recommendedFor'] },
  // What was offered and used goes on the record with the version (docs/reference-material.md).
  // Key words grow during the work (decision 71): say yours, add a word.
  workspace: { emits:['v1.RecordingAdded','v1.TakeComposed','v1.TakeArchived','v1.TakeSubmitted',
    'v1.ResponseRecorded','v1.CardVerseSet','v1.NoteAdded','v1.NoteWithdrawn','v1.KeyTermLinked','v1.KeyTermDefined','v1.KeyTermRenderingAdded','v1.KeyTermAdjusted','v1.ReferencesUsed'],
    reads:['derivePassage','keyTermsForUnit','recommendedFor','studyMarksFor'],rpcs:[...REPORTS,'library_get_documents','library_shared_items'] },
  // Its parts are the review's artifacts, not recordings (docs/decisions.md 30).
  back_translation: { emits:['v1.ReviewRecorded','v1.ReviewWithdrawn'],reads:['derivePassage'],rpcs:REPORTS },
  // One reader for both nodes (decision 71): steps, the Bible, key words and notes.
  study_guide: { emits:['v1.StudyStepMarked','v1.NoteAdded','v1.NoteWithdrawn','v1.KeyTermDefined','v1.KeyTermRenderingAdded','v1.KeyTermAdjusted'],
    reads:['studyMarksFor','studyNotesFor','keyTermsForUnit'],rpcs:REPORTS },
  study_step: { emits:['v1.StudyStepMarked','v1.NoteAdded','v1.NoteWithdrawn','v1.KeyTermDefined','v1.KeyTermRenderingAdded','v1.KeyTermAdjusted'],
    reads:['studyMarksFor','studyNotesFor','keyTermsForUnit'],rpcs:REPORTS },
  // Publishes a study@2 guide as a library version; its files go to the organization's guide files (guides/files.ts).
  guide_editor: { emits:['v1.LibraryItemDefined','v1.LibraryVersionPublished','v1.LibrarySubscribed','v1.LibraryPinned'],reads:['library'],
    rpcs:['library_shared_items','library_get_documents','library_adopt','library_put_document'] },
  invite_qr: { rpcs:['issue_invite_v3'],reads:['org.roles'] },
  // A code may put whoever joins on checks of its language, whose teams are named first (decisions.md 146).
  invite_member: { emits:['v1.ReviewTeamDefined','v1.ReviewTeamKindSet'],rpcs:['issue_invite_v3','issue_invite_v4'],reads:['org.roles'] },
  members_list: { rpcs:['decide_join_request_v2'],reads:['org.members','join_requests','profiles'] },
  // A new role at the same scope is another MemberAdded (one role per scope).
  edit_member: { emits:['v1.MemberAdded','v1.MemberRemoved'],rpcs:['decide_join_request_v2','can_help_sign_in','sign_in_name_for','issue_sign_in_code'] },
  role_editor: { emits:['v1.RoleDefined'],reads:['org.roles'] },
  roles_home: { reads:['org.roles'] },
  // Adds the language to the organization's stream, then gives its own
  // stream a template and a flow, which it needs (decisions.md 63).
  // And what its team is offered from the start (decision 71), and its first group invite code.
  // Its name is looked up in the language list as it is typed (docs/languoids.md).
  // One language or a cluster of several, and the cluster it joins (decision 108).
  // Its checks as set up on their own pages before it exists (its draft, decisions.md 146), and codes that put people on them.
  new_language: { emits:['v1.LanguageAdded','v1.LanguageCodeSet','v1.TemplateSelected','v1.UnitAdded','v1.UnitHidden','v1.UnitRenamed','v1.UnitPlaced','v1.FlowSelected','v1.FlowStepSet','v1.FlowStepRemoved','v1.ReviewKindDefined','v1.LibrarySubscribed','v1.LibraryPinned',
    'v1.LibraryItemDefined','v1.LibraryVersionPublished','v1.ReferenceSet','v1.ReferenceLanguageAdded','v1.ClusterNamed','v1.LanguageClusterSet',
    'v1.CheckShowsSet','v1.CheckHelpSet','v1.ReviewTeamDefined','v1.ReviewTeamKindSet','v1.ReviewTeamMemberSet','v1.MaterialDefined','v1.MaterialFieldSet'],
    rpcs:['library_shared_items','library_get_documents','library_adopt','library_updates','library_put_document','issue_invite_v3','issue_invite_v4','library_template_users','search_languoids','languoid_request_send'] },
  // The public listing is per language (docs/streams-and-languages.md).
  // Opening the organization's license (docs/licensing.md).
  // A language linked to one LangQuest merged or declined is linked again or unlinked (docs/languoids.md).
  org_home: { emits:['v1.LicenseSet','v1.OrgRenamed','v1.OrgRemoved','v1.LanguageRemoved','v1.LanguageCodeSet'],rpcs:['set_language_visibility','languoid_states'],reads:['language_visibility','orgLicense'] },
  // A language's page reads the four questions from the record, and who is waiting to be let in (decision 71).
  // A cluster's page (decision 108): adding languages already here, renaming it, ungrouping it.
  cluster_home: { emits:['v1.ClusterNamed','v1.LanguageClusterSet'],reads:['orgClusters','languageProgress'] },
  language_home: { emits:['v1.LanguageRenamed','v1.LanguageRemoved','v1.LanguageCodeSet','v1.ClusterNamed','v1.LanguageClusterSet'],rpcs:['set_language_visibility','search_languoids','languoid_request_send','languoid_states'],reads:['languoid','language_visibility','join_requests','recommendedFor','deriveFlow','org.members'] },
  // One check (decision 91): its people (one review team per check), its questions (a question set for the kind),
  // its helps, and its place in the language's steps.
  check_editor: { emits:['v1.ReviewTeamDefined','v1.ReviewTeamMemberSet','v1.ReviewTeamKindSet','v1.CheckHelpSet','v1.CheckShowsSet','v1.MaterialDefined','v1.MaterialFieldSet',
    'v1.FlowSelected','v1.FlowStepSet','v1.FlowStepRemoved','v1.ReviewKindDefined'],reads:['checkPeople','checkHelps','checkShows','questionsForKind','deriveFlow','library'] },
  // The organization's template library and a language's template (docs/library.md).
  templates_home: { emits:['v1.LibraryItemDefined','v1.LibraryVersionPublished','v1.LibrarySharingSet','v1.LibraryItemArchived','v1.LibrarySubscribed','v1.LibraryPinned'],reads:['library'],rpcs:['library_shared_items','library_get_documents','library_adopt','library_updates','library_put_document'] },
  // Publishes template versions; languages move to them by themselves (library/follow.ts).
  template_editor: { emits:['v1.LibraryItemDefined','v1.LibraryVersionPublished','v1.LibrarySubscribed','v1.LibraryPinned'],reads:['library'],rpcs:['library_shared_items','library_get_documents','library_adopt','library_updates','library_put_document'] },
  // Library items (docs/library.md): the organization's, and what others share.
  reference_home: { emits:['v1.LibrarySubscribed','v1.LibraryPinned','v1.LibraryItemDefined','v1.LibraryVersionPublished','v1.OrgContentTypeOffered','v1.ContentTypeOffered'],
    reads:['materialsFor','library','recommendedFor'],rpcs:['library_shared_items','library_get_documents','library_adopt','library_put_document'] },
  // Reference material by level (docs/reference-material.md). Bible Brain is read through the Worker's /api/bible routes.
  reference_bibles: { emits:['v1.ReferenceRecommended','v1.ReferenceSet','v1.LibraryItemDefined','v1.LibraryVersionPublished','v1.LibrarySubscribed','v1.LibraryPinned'],
    reads:['library','recommendedFor','sourceOffers'],rpcs:['library_shared_items','library_get_documents','library_adopt','library_put_document'] },
  // Publishing a timing job's results is the source's next version (reference/timings.ts).
  reference_source: { emits:['v1.ReferenceRecommended','v1.ReferenceSet','v1.LibraryItemDefined','v1.LibraryVersionPublished'],
    reads:['library','recommendedFor','sourceOffers'],rpcs:['library_get_documents','library_put_document','request_timings','timing_jobs_for','timing_job_results'] },
  reference_guides: { emits:['v1.ReferenceRecommended','v1.ReferenceSet'],reads:['library','recommendedFor','materialsFor'],rpcs:['library_get_documents'] },
  reference_coverage: { reads:['library','recommendedFor','passageLink','languagePassages'],rpcs:['library_get_documents'] },
  // The passage's text (its Bibles), its notes and key words beside each help (demo ADR-042).
  passage_reference: { emits:['v1.PassageReferenceLinked'],reads:['library','recommendedFor','passageLink','linkedTo','materialsFor','derivePassage','keyTermsForUnit'],rpcs:['library_get_documents'] },
  key_terms: { emits:['v1.KeyTermDefined','v1.KeyTermRenderingAdded','v1.KeyTermAdjusted'],reads:['keyTermsFor'] },
  // On a passage: its verses with the word, and other languages' words for it from their logs on this phone (demo ADR-042).
  // A word said instead of an older one, and "Ask to record again" (docs/decisions/2026-12-02-key-word-change-flags.md).
  key_term_detail: { emits:['v1.KeyTermAdjusted','v1.KeyTermLinked','v1.KeyTermRenderingAdded','v1.KeyTermAudioRenderingAdded','v1.KeyTermValueSet','v1.KeyTermItemSet','v1.KeyTermRowJoined','v1.KeyTermRowNoted','v1.KeyTermWordReplaced','v1.RequestMade'],reads:['keyTermView','keyTermsFor','keyTermFieldsFor','keyTermRows','rowNotesOf'] },
  // Which fields a key word holds (docs/decisions/2026-11-30-key-word-fields.md): the organization's in its stream, a language's in its own.
  // The organization's shared key words, the links between them and notes (its stream); a language's links to them and notes (its own).
  // Key Words in two columns: links made from + and words added there (docs/decisions/2026-12-01-key-words-in-two-columns.md).
  shared_key_words: { emits:['v1.OrgKeyTermDefined','v1.OrgKeyTermLanguageNamed','v1.OrgKeyTermRecordingSet','v1.OrgKeyTermRowJoined','v1.KeyTermRowJoined','v1.KeyTermDefined','v1.KeyTermRenderingAdded','v1.KeyTermAdjusted'],reads:['sharedKeyTerms','sharedKeyTerm','keyTermsFor','keyTermFieldsFor','keyTermRows'] },
  shared_key_word: { emits:['v1.OrgKeyTermDefined','v1.OrgKeyTermLanguageNamed','v1.OrgKeyTermRecordingSet','v1.OrgKeyTermArchived','v1.OrgKeyTermRowJoined','v1.OrgKeyTermRowNoted','v1.KeyTermRowJoined','v1.KeyTermRowNoted'],reads:['sharedKeyTerm','keyTermRows','rowNotesOf'] },
  key_word_fields: { emits:['v1.OrgKeyTermFieldDefined','v1.OrgKeyTermFieldOptionSet','v1.OrgKeyTermFieldShown','v1.KeyTermFieldDefined','v1.KeyTermFieldOptionSet','v1.KeyTermFieldShown'],reads:['keyTermFieldsFor'] },
  // Publishes what an organization's files became; the rules that made it are kept for the next upload (docs/own-content.md).
  own_content: { emits:['v1.LibraryItemDefined','v1.LibraryVersionPublished','v1.LibrarySharingSet','v1.ReferenceRecommended'],reads:['library'],
    rpcs:['content_rules_for','content_rules_save','content_rules_remove','library_put_documents','library_get_documents','library_shared_items'] },
  // Using a library flow for a language; Undo restores the flow and steps it had.
  flows_home: { emits:['v1.FlowSelected','v1.ReviewKindDefined','v1.FlowStepSet','v1.FlowStepRemoved',
    'v1.LibrarySubscribed','v1.LibraryPinned','v1.LibraryItemDefined','v1.LibraryVersionPublished'],
    reads:['deriveFlow','library'],rpcs:['library_shared_items','library_get_documents','library_adopt','library_updates','library_put_document'] },
  // Publishes flow versions; languages move to them by themselves (library/follow.ts).
  // With `steps: 'language'` it saves the open language's own checks (core saveFlowSteps, decision 71).
  flow_editor: { emits:['v1.FlowSelected','v1.FlowStepSet','v1.FlowStepRemoved','v1.ReviewKindDefined','v1.LibraryItemDefined','v1.LibraryVersionPublished','v1.LibrarySharingSet','v1.LibraryItemArchived','v1.LibrarySubscribed','v1.LibraryPinned'],
    reads:['deriveKinds','library'],rpcs:['library_get_documents','library_adopt','library_updates','library_put_document'] },
  // A note for translators on a passage's verses, written under its text, is a passage note (demo ADR-042).
  material_editor: { emits:['v1.MaterialDefined','v1.MaterialFieldSet','v1.MaterialLocked','v1.ReferenceRecommended','v1.LibraryItemDefined','v1.LibraryVersionPublished','v1.LibrarySharingSet','v1.LibraryItemArchived','v1.LibrarySubscribed','v1.LibraryPinned','v1.NoteAdded'],
    reads:['materialView','library'],rpcs:['library_shared_items','library_get_documents','library_adopt','library_updates','library_put_document'] },
  inbox_home: { reads:['updatesFor','notifications','join_requests','profiles'],
    rpcs:['decide_join_request_v2','org_content_reports','remove_content','dismiss_reports'] },
  // Its email goes through the change-email Edge Function and its password through Auth, no RPC (LAN-304).
  profile_edit: { rpcs:['save_profile'],reads:['profiles'] },
  org_switcher: { rpcs:['my_organizations_v2','restore_organization','remove_organization'] },
  // A Global Viewer's tab (decision 158): their access, and every organization.
  global_viewer: { rpcs:['get_user_state','global_viewer_organizations'] },
  // Me holds every setting (decision 71, amended 2026-12-01): notifications, Blocked people and Switch Organization.
  // Languages I know: kept in the person's own stream, read back on a new phone (2026-12-04-each-person-sees-their-languages-first).
  settings_home: { emits:['v1.LanguagesKnownSet'],reads:['offlineSummary','user_blocks'],rpcs:['my_organizations_v2','register_push_token','set_blocked','record_user_event','get_user_state'] },
  // What Settings had beyond Me's five rows (decision 71). Its lost-phone row asks password-reset for a link, no RPC (decision 200).
  sign_out_confirm: { rpcs:['unregister_push_token'] },
  // Share nearby (docs/nearby-sync-plan.md 5.8): no event, no call; it reads who is on the language for Ready to carry.
  share_nearby: { reads:['org.members'] },
  // Let someone in and the new phone's progress (docs/nearby-sync-plan.md 14.1): no event and no call; membership comes at first contact.
  let_someone_in: { reads:['org.roles'] },
  join_offline: {},
  // Get the install file (docs/nearby-sync-plan.md 14.4), from Share nearby, Let someone in and Sync's Ready for offline card: no event,
  // no call; the browser gets the file, and the name is kept in a meta row.
  get_install_file: {},
  // Give the app (docs/nearby-sync-plan.md 14.5): no event, no call to the server; the phone's own Wi-Fi serves the kept file.
  give_app: {},
  delete_account: { rpcs:['delete_my_account'] },
  // Read from the app's Worker, not the local fold (decisions.md 44, 57).
  // A language's country and target go straight to the organization's
  // stream on the server, so the report can catch up with them at once.
  reports_home: { reads:['orgReports'] },
  reports_language: { emits:['v1.LanguageCountrySet','v1.LanguageTargetSet'],reads:['orgReports'] },
  // Bible Brain through the Worker (docs/reference-material.md); My Bibles are kept on the phone.
  bible_explore: { reads:['bibleBrain','library'],rpcs:['library_get_documents'] },
  // Get a language ready (decision 71), and a ready language's three picks (decision 138): what they record (a template, as its Content template page applies it, and its update), what helps
  // them (recommendations, as reference_bibles and reference_guides write them), who checks (a flow, as flows_home
  // chooses it), and a group invite code (as invite_qr issues it).
  get_ready: { emits:['v1.TemplateSelected','v1.UnitAdded','v1.UnitHidden','v1.UnitRenamed','v1.UnitPlaced','v1.FlowSelected','v1.FlowStepSet','v1.FlowStepRemoved','v1.ReviewKindDefined',
    'v1.ReferenceRecommended','v1.ReferenceSet','v1.ReferenceLanguageSet','v1.LibrarySubscribed','v1.LibraryPinned','v1.LibraryItemDefined','v1.LibraryVersionPublished',
    'v1.ContentTypeOffered'],
    reads:['library','recommendedFor','deriveFlow','org.roles','join_requests','bibleBrain'],
    rpcs:['issue_invite_v3','library_shared_items','library_get_documents','library_adopt','library_put_document','library_template_users','library_updates'] },
  // Breaking up a book (decision 74): the language's template moves to its next version, or to a copy split off for the
  // languages chosen (each moved there by its own TemplateSelected); and what the language calls the book, offered
  // from what its Bibles and the organization's other languages call it (demo ADR-042).
  book_structure: { emits:['v1.TemplateSelected','v1.UnitAdded','v1.UnitHidden','v1.UnitRenamed','v1.UnitPlaced','v1.BookNameSet','v1.LibraryItemDefined','v1.LibraryVersionPublished','v1.LibrarySubscribed','v1.LibraryPinned'],
    reads:['library','derivePassage','recommendedFor'],
    rpcs:['library_shared_items','library_get_documents','library_adopt','library_put_document','library_template_users','language_book_names'] }
};
export const SCREEN_CONTRACTS = Object.fromEntries(SCREEN_IDS.map((id) => [id, {
  emits:[],reads:[],rpcs:[],...declarations[id]
}])) as Record<ScreenId, ScreenContract>;
export function contractsFor(...ids: ScreenId[]) {
  return Object.fromEntries(ids.map((id) => [id,SCREEN_CONTRACTS[id]]));
}
/** Mirrors the privilege branch of may_emit; bootstrap stays a server rule. */
export function screenMayEmit(screen: ScreenId, session: Session, event: AnyEvent): boolean {
  if (!SCREEN_CONTRACTS[screen].emits.includes(event.type) || session.isGuest) return false;
  const privilege = privilegeFor(event);
  // Creating an organization, by its creator.
  if (privilege === 'bootstrap') return screen === 'create_org';
  return privilegeAllows(privilege, session.privileges);
}
