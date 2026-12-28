import { DROPPED_EDGES, DROPPED_SCREENS as DROPPED, EDGES, SCREEN_IDS, type Edge } from '../src/shell/flow';
import { AUTH_SCREENS, GUEST_SCREENS, deriveSession, edgeAllowed, homeScreenFor, manageHomeFor, postSignInScreen } from '../src/shell/session';
import spec from './spec-flow.json';
import { ORG, roleSession } from './sessions';


/**
 * Proof that the app's flow machine is the UX spec's flow machine.
 *
 * `spec-flow.json` is vendored from ng-langquest-ux/src/flow.ts by
 * `scripts/extractSpecFlow.ts`. The spec declares that file as the single
 * authority for screens, transitions, nav modes, and role gates; this test
 * holds the app to it edge by edge. Spec edges with mode "back" document
 * the stack-pop Back button and are not machine edges in either repo.
 *
 * Every app-only edge must be listed below with a reason. That list is
 * the drift log: empty means the app has nothing the spec does not.
 */
const APP_ONLY: Record<string, string> = {
  'study_guide->key_term_detail': 'the study is one reader for both nodes; its key words and glossary open a key term (decision 71, demo ADR-035)',
  'study_step->guide_editor': 'the steps sheet offers the guide editor from either study node (decision 71)',
  'my_work->book_structure': "a book waiting to be divided is on the admin's My Work; the row opens that book in the open language (decision 80)",
  'my_work->get_ready': "a coordinator's My Work leads with getting the language ready (decision 71, demo ADR-039)",
  'language_home->get_ready': 'the language page opens the four questions to get it ready (decision 71, demo ADR-039)',
  'get_ready->get_ready': 'each of the four questions is its own screen, opened from the checklist (decision 71, demo ADR-039)',
  'get_ready->template_editor': 'What will they record?: Make your own (decision 71, demo ADR-039)',
  'get_ready->templates_home': "A ready language's Content template: Each book's passages, and All content templates (decisions 71 and 138)",
  'get_ready->reference_bibles': 'What will help them?: Find another Bible, and Add more (decision 71, demo ADR-039)',
  'get_ready->bible_explore': "What will help them?: a Bible's play button opens it to hear, in the Bible reader (decision 71, demo ADR-039; UI audit, finding 57)",
  'get_ready->reference_guides': 'Reference material: Add more, a study guide (decisions 71 and 138)',
  'get_ready->reference_home': "A ready language's Reference material ends with All reference material, the organization's shelf (decision 138)",
  'get_ready->material_editor': 'Reference material: Add more, a note for translators, or open one written here (decisions 71 and 138)',
  'get_ready->key_terms': 'Reference material: key words (decisions 71 and 138)',
  'get_ready->flow_editor': "Who checks the recordings?: I'll choose the steps (decision 71, demo ADR-039)",
  'get_ready->flows_home': "A ready language's Review flow ends with All review flows, the organization's shelf (decision 138)",
  'get_ready->role_editor': 'Invite your translators: Something else, make a new role (decision 71, demo ADR-039, amended 2026-10-08)',
  'new_language->template_editor': 'New language, what they translate: Something else, Make your own (decision 71, amended 2026-10-11)',
  'new_language->role_editor': 'New language, invite its translators: Something else, make a new role, as on Get ready and Invite (design principle 12)',
  'new_language->check_editor': 'New language, its review flow: each check opens on its own pages before the language exists (decision 146)',
  'language_home->edit_member': 'a ready language lists join requests: tap to let them in (decision 71, demo ADR-039)',
  'intent_chooser->sign_out_confirm': 'signing out of Join your team asks first and hands over what waits, as Me does (NOORG-004, decision 60)',
  'templates_home->templates_home': "Content Templates' By language rows open that language's template view (TPL-1, SETUP-032)",
  'org_home->new_language': 'no project level (decision 63): languages are added from the organization',
  'org_home->language_home': 'no project level (decision 63): the organization lists its languages',
  'settings_home->sync_status': 'Sync and offline: what this device sends and receives and what it keeps for working offline, in one place (docs/decisions/2026-11-18-sync-and-offline-one-screen.md)',
  'sign_out_confirm->sync_status': "a browser's sign-out waits for unsent work; See what is waiting opens it, with Sync now (UI audit, finding 115)",
  'sync_status->passage_record': 'a change waiting to send, or refused, opens the passage it is about (design principle 11)',
  'my_work->sync_status': 'the cloud chip on My Work opens the sync status screen',
  'scan_qr->create_account': 'a group invite asks the new person their name before the invite makes the account (flow A, decisions.md 59)',
  'create_account->welcome': 'an email account made while an invite is held (Scan, I already have an account, then Create Account) joins at once and is welcomed (flow B); the demo has no held invite',
  'scan_qr->sign_out_confirm': 'someone else is joining on a signed-in phone: sign out first, and the invite waits for them (flow C)',
  'explore_home->request_access': 'request membership from a public language listing',
  'request_access->scan_qr': 'an organization not on the list is joined by its code: the scanner is one tap away there, not back on Join your team (UI audit, finding 69)',
  'inbox_home->members_list': 'administrators see every pending join request from the inbox',
  'inbox_home->review_capture': 'a check asked of you opens the check from the Inbox, as the same request does on My Work (decision 93; UI audit, finding 111)',
  'inbox_home->back_translation': 'a back translation asked of you opens it from the Inbox, as the same request does on My Work (decision 93; UI audit, finding 111)',
  'create_account->terms_privacy': 'the terms are one tap away before an account exists, as under Sign In',
  'scan_qr->terms_privacy': 'joining by invite makes an account, so its terms are one tap away there too (decisions.md 59)',
  'org_switcher->create_org': 'someone already in an organization starts another from Switch Organization (the demo only offers it before joining one)',
  'org_switcher->scan_qr': "someone already in an organization joins another, or another language, by its code with their own account; signing out to scan made a new account with no email (LAN-197)",
  'org_switcher->request_access': 'someone already in an organization asks to join a listed one with their own account (LAN-197)',
  'profile_edit->delete_account': 'app stores require deleting an account from inside the app (decisions.md 46); it is on Edit Account with the name, email and password (decision 71, amended 2026-12-01)',
  'intent_chooser->delete_account': 'someone who never joined an organization can delete their account too',
  'delete_account->sign_in': 'a deleted account is signed out',
  'reports_language->map_home': "a language report's Needs attention opens the map filtered to those passages (design principle 11)",
  'reports_home->reports_language': 'the Reports section on a wide window opens one language\'s report (decisions.md 57; the web dashboard moved into the app)',
  // Reference material by level (docs/reference-material.md): the demo's one reference library splits
  // into Bibles (with each source's facts and timings), guides and notes, coverage, and one passage's.
  'reference_home->reference_bibles': 'Bibles recommended at this level, and adding one from LangQuest or Bible Brain',
  'reference_bibles->reference_source': "one source's text, audio, timings, offline rule and copyright, and generating verse timings",
  'reference_home->reference_guides': 'guides and notes with recommendations and a filter',
  'reference_guides->material_editor': 'a new note for translators, or an item to edit',
  'reference_home->reference_coverage': "which recommended material reaches each of a language's passages",
  'reference_coverage->passage_reference': "one passage's reference, to place or hide an item there",
  'passage_record->passage_reference': 'what a translator is offered on this passage and why (Details)',
  'passage_reference->material_editor': 'What helps here, Add a help: a note for translators, written under the passage text on the verses it is about (demo ADR-042, design principle 13)',
  'key_term_detail->passage_record': "a key word's own page lists every passage it is in; one with nothing recorded yet opens the passage to record it (decision 172)",
  'passage_reference->key_term_detail': 'What helps here: a key word in these verses opens with its verses and how other languages say it (demo ADR-042, design principles 13 and 14)',
  'reference_home->guide_editor': 'Write a guide: an organization writes study material as rich as FIA\'s (docs/reference-material.md, guide editor)',
  'study_guide->guide_editor': 'Edit a guide the organization controls, or Copy to adapt FIA\'s or another organization\'s',
  'reference_guides->guide_editor': 'Open a guide the organization wrote in the guide editor',
  'workspace->bible_explore': 'More Bibles beside the recorder: explore Bible Brain and add a Bible for yourself (docs/reference-material.md)',
  'study_guide->bible_explore': 'More Bibles from the study\'s Passage view (docs/reference-material.md)',
  'study_step->bible_explore': 'More Bibles from the study\'s Passage view (docs/reference-material.md)',
  'review_capture->bible_explore': 'More Bibles from the reviewer\'s Background (docs/reference-material.md)',
  'add_record->bible_explore': 'More Bibles from Already happened\'s Background (docs/reference-material.md)',
  'my_work->reference_home': 'Get a language ready, step 2 "What will help them?" (demo ADR-039, branch caleb-simple-translator)',
  'my_work->invite_qr': 'Get a language ready, step 4 "Invite your translators": the code to scan (demo ADR-039)',
  'invite_member->role_editor': 'Something else: make a new role while inviting (demo ADR-039, amended 2026-10-08)',
  'edit_member->role_editor': 'Something else: make a new role while admitting or editing someone (demo ADR-039, amended 2026-10-08)',
  'my_work->edit_member': "a coordinator's Home lists people asking to join under Get ready; a row opens Assign role & accept (decision 71, demo ADR-039)",
  'intent_chooser->global_viewer': 'a Global Viewer account belongs to no organization: it sets up its authenticator and finds organizations from here (decision 158)',
  'flow_editor->check_editor': "a language's Checks open one check, with its people, questions and helps (decision 91)",
  'passage_record->check_editor': "the questions a check's people will answer open the check, to change them there (LAN-85)",
  'ask_someone->check_editor': "the questions a check's people will answer open the check, to change them there (LAN-85)",
  'check_editor->check_editor': "a check's people, its questions and each help with choices inside it are pages of their own (decision 130)",
  'review_capture->material_editor': "a check's help that is a note opens from the review (decision 91)",
  'org_home->cluster_home': "a cluster is a row among the organization's languages and opens its page (decision 108, demo ADR-045)",
  'cluster_home->language_home': "a cluster's page lists its languages (decision 108, demo ADR-045)",
  'cluster_home->new_language': 'Add a language to it: a new one, already in the cluster (decision 108, demo ADR-045)',
  'new_language->cluster_home': 'a cluster made of languages already here opens its page (decision 108, demo ADR-045)',
  'version_detail->workspace': 'a version\'s page edits it into a new draft, as the Versions page does (LAN-83)',
  'sign_in->forgot_password': 'Forgot password asks for a link to the account\'s own email (decision 200, docs/invites-and-accounts.md flow G)',
  'forgot_password->scan_qr': 'a sign-in name has no email: a code from someone helping them is the way back (flow F)',
  'scan_qr->new_password': 'a Forgot password link pasted or scanned on Scan a code opens New password (decision 200)',
  'new_password->forgot_password': 'an expired or used link asks for a new one (decision 200)',
  'new_password->terms_privacy': 'choosing a new password signs in, which accepts the terms, as Sign In does (AUTH-1)',
  'new_password->sign_in': 'opened from a link with nothing under it, Back leads to Sign In, as on Scan a code',
  'new_password->home_hub': 'opened from a link while signed in, Back and Done lead home, as on Scan a code',
  'settings_home->inbox_home': 'The bell on Me as on My Work, for someone with a My Work, whose Inbox has no tab (docs/decisions/2026-11-30-share-nearby-in-every-header.md)',
  'sync_status->share_nearby': 'Share nearby: phones near each other bring each other up to date with no internet; the demo has no such flow (docs/nearby-sync-plan.md 5.8)',
  'share_nearby->let_someone_in': 'Let someone in: a new phone with no internet joins the team from a teammate\'s; the demo has no such flow (docs/nearby-sync-plan.md 14.1)',
  'share_nearby->get_install_file': 'Get the install file: the file a new phone installs LangQuest from, got and checked online before a trip; the demo has no such flow (docs/nearby-sync-plan.md 14.4)',
  'let_someone_in->get_install_file': 'the new phone needs LangQuest installed first: Let someone in links to where the file is got (docs/nearby-sync-plan.md 14.4)',
  'sync_status->get_install_file': "Ready for offline lists the install file a new person needs for someone who can let them in, and Get the install file opens where it is got (docs/nearby-sync-plan.md 14.4)",
  'share_nearby->give_app': "Give the app: the carrier's phone hands LangQuest to a new phone over its own Wi-Fi, two codes and a download page; the demo has no such flow (docs/nearby-sync-plan.md 14.5)",
  'let_someone_in->give_app': 'the new phone needs LangQuest installed first: Let someone in links to Give the app as well as to where the file is got (docs/nearby-sync-plan.md 14.5)',
  'give_app->get_install_file': 'no kept install file yet: Give the app sends the carrier to get one first (docs/nearby-sync-plan.md 14.5)',
  'give_app->let_someone_in': 'the file is sent: Let them in goes on to letting the new phone join (docs/nearby-sync-plan.md 14.5)',
  'scan_qr->join_offline': 'a scanned Let someone in code opens the new phone\'s progress screen (docs/nearby-sync-plan.md 14.1, 3)',
  'join_offline->scan_qr': 'a code that did not let them in: scan a new one from the teammate\'s phone (docs/nearby-sync-plan.md 14.1, 3)',
  'sign_in->join_offline': 'a starting copy a drop left unfinished: Sign In leads back to finishing it, and no other account signs in over it (docs/nearby-sync-plan.md 14.1)',
  'settings_home->scan_qr': 'someone let in offline and refused, or needing a helper\'s code, scans it from Me, since Sign In is not theirs (docs/nearby-sync-plan.md 14.1, 6)',
  'reference_home->key_word_fields': 'an admin chooses which fields a key word holds, for every language or for one, and adds fields; the demo has none (docs/decisions/2026-11-30-key-word-fields.md)',
  'reference_home->own_content': "Bring in our own content: an organization's files become its guides, notes and key words, on a computer; the demo has none (docs/own-content.md)",
  'inbox_home->own_content': "LangQuest's answer about the content an organization sent opens the request it is about; the demo has none (docs/own-content.md)",
  'get_ready->key_word_fields': "a language's Reference material has Key word fields beside the team's key words, for its admins (docs/decisions/2026-11-30-key-word-fields.md)",
  'reference_home->shared_key_words': 'the key words the organization shares (an English list, Nepali words), which each language links its own words to; the demo has none (docs/decisions/2026-11-30-shared-key-words.md)',
  'get_ready->shared_key_words': "a language's Reference material has Shared key words beside the team's key words (docs/decisions/2026-11-30-shared-key-words.md)",
  'shared_key_words->shared_key_word': 'one shared word: its meaning, its links to shared words in other languages and the notes on them (docs/decisions/2026-11-30-shared-key-words.md)',
  'key_term_detail->shared_key_word': "a link's sheet on a word's page opens the shared word it links to (docs/decisions/2026-11-30-shared-key-words.md)",
  'shared_key_words->key_term_detail': "Key Words in two columns: a pill of the language's own words opens that word (docs/decisions/2026-12-01-key-words-in-two-columns.md)",
  'review_detail->key_term_detail': 'a note sent with a review on a key word opens that word (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md)',
  'review_detail->study_step': 'a note sent with a review on a step of the study opens that step (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md)'
};

/** App-only reference screens (docs/reference-material.md). */
const REFERENCE_SCREENS = ['reference_bibles', 'reference_source', 'reference_guides', 'reference_coverage', 'passage_reference'];

type SpecEdge = { from: string; to: string; mode: string; when: string | null; label: string };
const key = (e: { from: string; to: string; mode?: string }) => `${e.from}->${e.to}`;
const machine = (e: { mode?: string }) => (e.mode ?? 'push') !== 'back';

const kept = (e: { from: string; to: string }) => !(e.from in DROPPED) && !(e.to in DROPPED);
const specEdges = (spec.edges as SpecEdge[]).filter(machine).filter(kept);
const appEdges = EDGES.filter(machine);

describe('UX spec parity', () => {
  it('the screen set is the demo screen set plus sync status, account deletion, the Reports section, the reference screens, the guide editor, More Bibles, a check, a cluster, Forgot password, Share nearby, joining without internet and its install file, less the dropped screens', () => {
    expect([...SCREEN_IDS].sort()).toEqual([...spec.screens.filter((s) => !(s in DROPPED)), 'sync_status', 'delete_account', 'reports_home', 'reports_language', ...REFERENCE_SCREENS, 'guide_editor', 'bible_explore', 'get_ready', 'check_editor', 'cluster_home', 'global_viewer', 'forgot_password', 'new_password', 'share_nearby', 'let_someone_in', 'join_offline', 'get_install_file', 'give_app', 'key_word_fields', 'shared_key_words', 'shared_key_word', 'own_content'].sort());
    // The drop list names only screens the spec has.
    expect(Object.keys(DROPPED).filter((s) => !spec.screens.includes(s))).toEqual([]);
  });

  it('every spec transition exists in the app with the same nav mode and gate', () => {
    // Why: the spec prototype and the app are tested by different people.
    // A transition that exists in one and not the other is a flow nobody
    // has walked end to end.
    const missing: string[] = [];
    for (const s of specEdges) {
      if (key(s) in DROPPED_EDGES) continue;
      // Parallel edges (the same move for different people) are matched by gate too.
      const same = appEdges.filter((x) => x.from === s.from && x.to === s.to && (x.mode ?? 'push') === s.mode);
      if (!same.length) missing.push(`${key(s)} [${s.mode}] "${s.label}"`);
      else if (!same.some((a) => (a.when ?? null) === s.when)) missing.push(`${key(s)} gate spec=${s.when} app=${same.map((a) => a.when ?? null).join('/')}`);
    }
    expect(missing).toEqual([]);
    // Each dropped edge is a demo edge the app really leaves out.
    expect(Object.keys(DROPPED_EDGES).filter((k) => !specEdges.some((x) => key(x) === k) || appEdges.some((x) => key(x) === k))).toEqual([]);
  });

  it('every app transition is in the spec or in the drift log with a reason', () => {
    const undeclared = appEdges
      .filter((a) => !specEdges.some((s) => s.from === a.from && s.to === a.to))
      .map(key)
      .filter((k) => !(k in APP_ONLY));
    expect(undeclared).toEqual([]);
    // And the drift log carries no stale entries.
    const stale = Object.keys(APP_ONLY).filter((k) => !appEdges.some((a) => key(a) === k));
    expect(stale).toEqual([]);
  });

  it('every role can reach its home and every gated edge is open to at least one role', () => {
    // Why: a gate nobody satisfies is a dead affordance; a home nobody can
    // reach is a sign-in that lands nowhere. Each seed role at org scope,
    // and a language-scoped admin, count.
    const sessions = ['owner', 'coordinator', 'translator', 'reviewer', 'viewer'].map((role) => roleSession(role));
    sessions.push(deriveSession('guest', null, true));
    sessions.push(deriveSession('noorg', 'n@x', true));

    // A language admin: a language-scoped membership in a role with a manage privilege.
    const langAdmin = deriveSession('akol', 'a@x', true, ORG, 'din');
    // Everyone who does or asks for work lands on My Work, admins included;
    // their scope's home is behind the Manage tab (ADR-017).
    expect(homeScreenFor(langAdmin)).toBe('my_work');
    expect(manageHomeFor(langAdmin)).toBe('language_home');
    sessions.push(langAdmin);

    const deadGates: string[] = [];
    for (const edge of EDGES.filter((e): e is Edge & { when: string } => !!e.when)) {
      if (!sessions.some((s) => edgeAllowed(edge, s))) deadGates.push(`${key(edge)} [${edge.when}]`);
    }
    expect(deadGates).toEqual([]);

    const homes = new Set(sessions.map(homeScreenFor));
    for (const h of ['intent_chooser', 'my_work', 'status_home']) {
      expect(homes.has(h as never), h).toBe(true);
    }
    const manageHomes = new Set(sessions.map(manageHomeFor));
    for (const h of ['org_home', 'language_home']) expect(manageHomes.has(h as never), h).toBe(true);
  });

  it('every pre-auth screen has a declared way out for every session it can produce', () => {
    // Why: signing in and signing up are the one navigation the user does not
    // drive by tapping a declared edge, so nothing else holds them to the
    // machine. Signing up used to strand you on create_account because the
    // app looked for sign_in alone; this asserts the destination is reachable
    // from *every* pre-auth screen, for a first-time session and for each
    // role's home.
    const firstTime = { ...roleSession('translator'), isFirstTime: true };
    const firstNoOrg = deriveSession('me', 'me@x', false);
    const sessions = [firstTime, firstNoOrg, deriveSession('noorg', 'n@x', true), ...['owner', 'coordinator', 'translator', 'reviewer', 'viewer'].map(roleSession)];
    // A first sign-in gets the welcome (ADR-022), unless there is no org to welcome you to.
    expect(postSignInScreen(firstTime)).toBe('welcome');
    expect(postSignInScreen(firstNoOrg)).toBe('intent_chooser');
    // Someone from v2 is welcomed back to their work instead (ADR-043), organization or not; Sign In is the only way in for them.
    expect(postSignInScreen({ ...firstTime, fromV2: true })).toBe('welcome_back');
    expect(postSignInScreen({ ...firstNoOrg, fromV2: true })).toBe('welcome_back');
    expect(postSignInScreen({ ...roleSession('translator'), fromV2: true })).toBe('my_work');
    expect(EDGES.some((e) => e.from === 'sign_in' && e.to === 'welcome_back')).toBe(true);

    const missing: string[] = [];
    for (const from of AUTH_SCREENS) {
      for (const s of sessions) {
        const to = postSignInScreen(s);
        const direct = EDGES.some((e) => e.from === from && e.to === to);
        const viaHub = to === homeScreenFor(s) && EDGES.some((e) => e.from === from && e.to === 'home_hub');
        if (!direct && !viaHub) missing.push(`${from}->${to}`);
      }
    }
    expect([...new Set(missing)]).toEqual([]);
  });

  it('every guest-gated edge stays inside the signed-out screen set', () => {
    // Why: the app sends a signed-out session back to sign_in from anywhere
    // it should not be. That rule needs the list of places a guest may stand,
    // and the guest edges are the spec's statement of it. Adding a guest edge
    // to a new screen without listing the screen used to make the screen
    // unreachable: you tapped it and were bounced straight back.
    const stray = EDGES.filter((e) => e.when === 'guest')
      .flatMap((e) => [e.from, e.to])
      .filter((s) => s !== 'home_hub' && !GUEST_SCREENS.includes(s as never));
    expect([...new Set(stray)]).toEqual([]);
    // And a guest must never be stranded: sign_in is always reachable back.
    for (const from of GUEST_SCREENS) {
      if (from === 'sign_in') continue;
      const out = EDGES.some((e) => e.from === from && (e.to === 'sign_in' || GUEST_SCREENS.includes(e.to as never)));
      expect(out, `${from} has no way back toward sign_in`).toBe(true);
    }
  });
});
