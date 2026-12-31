/**
 * The sections the ops dashboard plan added (docs/ops-dashboard-plan.md
 * section 5) and their script, kept apart from page.ts so that file stays
 * readable. The script is plain JavaScript run inside page.ts's script,
 * after its helpers (esc, num, ms, bytes, when, table, short, stat, api) and
 * its RENDER table, which it extends; its five files are joined in
 * OPS_SCRIPT below. Everything shown is escaped.
 */

import { OPS_RENDER_SCRIPT } from './pageOpsRender';
import { OPS_ACTIONS_SCRIPT } from './pageOpsActions';
import { OPS_VIDEOS_SCRIPT } from './pageOpsVideos';
import { ASSISTANT_USE_SCRIPT } from './pageAssistantUse';
import { CONTENT_REQUESTS_SCRIPT } from './pageContentRequests';
import { OPS_LOOKUP_SCRIPT } from './pageOpsLookup';

/**
 * The page's sections, in page order: each one gathers the parts (what one
 * source answers, by its id) about one subject, so a figure is shown once,
 * where it belongs. What the stores say is with Releases, and every message
 * people sent is with User reports, not a second list under Support
 * (docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md). A
 * section with 'tabs' shows one part at a time on its own page, behind a tab
 * for each (page.ts drawBody), so a long page is one list long, not all of
 * them. A part with no title of its own here keeps its source's
 * title as its sub-heading (page.ts BASE_SECTIONS, OPS_SECTIONS below).
 * Look up has no parts: it is a tool, right under Needs attention, where a
 * link to an install lands.
 */
export const GROUPS = [
  { id: 'lookup', title: 'Look up', src: 'An error code someone read out (E-…), an email or profile id, an install id, or an organization or language name', parts: [] },
  { id: 'userreports', title: 'User reports', src: 'What people sent from help mode in the app: each problem and idea, what the watch for user issues did with it, and its issue. Problems a person sent go first for the fix team. Then every message as it came in, and the emails sent to contact@langquest.org', wide: true, tabs: true, parts: ['userreports', 'feedback', 'contactemails'] },
  { id: 'userissues', title: 'User issues', src: 'What the watch for user issues filed as issues or found already fixed, each issue\'s state and the pull request that fixed it', wide: true, parts: ['userissues'] },
  { id: 'issues', title: 'Issues', src: 'ops.issues and its comments, history, links and files: every issue of the team, those Linear kept until 2026-12-22 among them (docs/issues-plan.md)', wide: true, parts: ['issues'] },
  { id: 'research', title: 'Research', src: 'What the research team looked at each week, what it found, recommends and rejected, and what the fix team fixed from it', wide: true, parts: ['research'] },
  { id: 'safety', title: 'Work safety', src: 'Refused work, upload delay, clock skew, the fold canary, projection lag and snapshots, and nearby sync between phones', wide: true, parts: ['safety', 'nearby'] },
  { id: 'phones', title: 'Phones and browsers', src: 'What phones and browsers report, the builds they run and how often each crashes, and phones that are stuck or quiet', wide: true, parts: ['clients', 'fleet'] },
  { id: 'releases', title: 'Releases', src: 'Where each store build and update is now, main and its CI, what each host serves, migrations, what shipped against errors, phone app builds and updates (Expo), and what Google Play and the App Store say: vitals, review state and reviews', wide: true, parts: ['pipeline', 'code', 'releases', 'expo', 'adoption', 'googleplay', 'appstore'] },
  { id: 'jobs', title: 'Server jobs', src: 'Each job\'s runs and whether it runs now, the database\'s timers (pg_cron), push delivery, and the v2 import', wide: true, parts: ['jobs', 'container', 'cron', 'push', 'v2'] },
  { id: 'database', title: 'Database', src: 'Connections, cache, slow calls, largest tables, long transactions, and the Supabase project', parts: ['database', 'dbdetail', 'supabase'] },
  { id: 'traffic', title: 'Web traffic', src: 'Each Cloudflare Worker\'s requests, errors and latest build, and the app Worker\'s routes', parts: ['cloudflare', 'worker'] },
  { id: 'storage', title: 'Storage and cost', src: 'Backups, R2, files lost on phones, the nightly R2 check, growth against the plan and this month\'s usage', parts: ['storage', 'capacity'] },
  { id: 'people', title: 'People and organizations', src: 'Counted, never named: new people and who stays, accounts, activity, organizations, joining', wide: true, parts: ['people', 'growth'] },
  { id: 'uploads', title: 'Uploads', src: 'Recordings and files from every organization and language: the LangQuest Next app and LangQuest v2 through the v2 import. People are counted, never named', wide: true, parts: ['uploads'] },
  { id: 'timings', title: 'Verse timings', src: 'The batch run that times the verses of every Bible Brain recording FCBH has no timings for: how far it is, about when it ends, jobs that failed, and the samples people checked by ear', wide: true, parts: ['timings'] },
  { id: 'helprecordings', title: 'Help recordings', src: 'The weekly job that records the new words of the app\'s ? help in each app language: what each run recorded, what still has no recording, and the cost', wide: true, parts: ['helprecordings'] },
  { id: 'support', title: 'Support', src: 'Content organizations ask us to bring in, content reports, suspensions, deletions, blue checks, and what was done from this page', wide: true, parts: ['support'] },
  { id: 'teamemails', title: 'Emails to the team', src: 'Which addresses of the team get an email when something comes in, and what each one gets', wide: true, parts: ['forwarding'] },
  { id: 'access', title: 'Keys and access', src: 'Global Viewers, limits hit, tokens, device grants, webhooks, review links, and what expires', parts: ['security', 'integrations', 'expiry', 'claudeplan'] },
  { id: 'nightly', title: 'Nightly tests', src: 'The line each nightly suite left on its latest scheduled run on main: what ran, what passed, and the issue of each test that failed', wide: true, parts: ['nightly'] },
  { id: 'agentsessions', title: 'Agent sessions', src: 'Each session of the Claude agents that use the app as people do, once a week: who the agent played, its goal, how it ended, what it did, and the issue of what it found', wide: true, parts: ['agentruns'] },
  { id: 'roadmap', title: 'Roadmap', src: 'The public roadmap at /roadmap: each item and its part, how important people said it is and what they wrote, and the suggestions that wait for an answer', wide: true, parts: ['roadmap'] },
  { id: 'tutorials', title: 'Tutorial videos', src: 'Each video\'s state and timeline in each app language, what an admin must do, what the workers do now and tonight, each channel, Publish, and what came in', wide: true, tabs: true, parts: ['videos', 'tutorials', 'videofeedback'] }
] as const;

/** Sub-headings where a source's own title would repeat its section's, or say too little inside it. */
export const PART_TITLES: Record<string, string> = {
  pipeline: 'Where each build and update is', clients: 'What phones and browsers report', fleet: 'Builds in the field and stuck phones', code: 'The web app and automatic jobs', releases: 'What shipped',
  expo: 'Phone app builds and updates (Expo)', adoption: 'Update adoption', jobs: 'Jobs', cron: 'Database timers', push: 'Push delivery and Inbox', v2: 'v2 import',
  database: 'Health', dbdetail: 'Where the space goes', supabase: 'Supabase project', cloudflare: 'Cloudflare Workers', worker: 'App Worker routes, last 24 h',
  storage: 'Storage and backups', capacity: 'Capacity and cost', support: 'Queue', feedback: 'Every message as it came in', security: 'Global Viewers and limits',
  integrations: 'Integrations', expiry: 'Expiry dates', googleplay: 'Google Play', appstore: 'App Store', videos: 'Videos and what waits on you', tutorials: 'Channels and videos', videofeedback: 'What came in, and notes',
  userissues: 'Problems people hit', userreports: 'What people sent', contactemails: 'Emails to contact@langquest.org', forwarding: 'Who gets what', research: 'The research team', nightly: 'Nightly tests', agentruns: 'Each session', claudeplan: 'Frontier Claude plan this week',
  safety: 'Refused work and the pipeline', nearby: 'Nearby sync, last 7 days', timings: 'The batch run', helprecordings: 'The weekly job'
};

/** Read as diag_reader in one call (/ops/api/ops). */
export const OPS_IDS = ['fleet', 'safety', 'people', 'cron', 'dbdetail', 'push', 'worker', 'integrations', 'support', 'security', 'tutorials', 'videofeedback', 'userissues', 'userreports', 'contactemails', 'forwarding', 'research', 'nearby', 'uploads', 'growth'] as const;

/** Each from its own call (/ops/api/<id>), like the providers. */
export const OWN_CALL_IDS = ['expiry', 'storage', 'capacity', 'releases', 'container', 'adoption', 'videos', 'pipeline', 'nightly', 'agentruns', 'claudeplan', 'roadmap', 'timings', 'helprecordings', 'issues'] as const;

/**
 * Parts whose source changes by the hour or the day: an answer under SLOW_MS old still stands, so the page's
 * five-minute refresh leaves them, and the Worker gives everyone the one it has (index.ts memo). Refresh, and a
 * tap that changes one, read it again. Nothing an admin acts on within minutes belongs here.
 */
export const SLOW_IDS = ['expo', 'googleplay', 'appstore', 'expiry', 'storage', 'capacity', 'adoption', 'nightly', 'agentruns', 'claudeplan'] as const;
export const SLOW_MS = 15 * 60_000;

export const OPS_SECTIONS = [
  { id: 'safety', title: 'Work safety', src: 'Refused work, upload delay, clock skew, the fold canary, projection lag and snapshots', wide: true },
  { id: 'fleet', title: 'Builds and stuck phones', src: 'Updates in the field and their crash-free rate, versions, time to a usable Map, stuck and silent phones', wide: true },
  { id: 'releases', title: 'Release health', src: 'Merges, deploys and EAS updates over 14 days against errors; migrations against main' },
  { id: 'adoption', title: 'Update adoption', src: 'For each channel, platform and runtime: the newest EAS update and how many active installs run it' },
  { id: 'pipeline', title: 'Where each build and update is', src: 'Each store build in its stage (EAS, TestFlight or internal testing, review, live), with the over-the-air updates it takes (decisions.md 157)' },
  { id: 'container', title: 'Job container', src: 'Whether each server job runs now (the app Worker\'s JobStatus)' },
  { id: 'cron', title: 'Scheduled database jobs', src: 'pg_cron runs and failures, last 24 h' },
  { id: 'dbdetail', title: 'Database detail', src: 'Largest tables and indexes, dead rows, long queries and transactions' },
  { id: 'push', title: 'Push and Inbox', src: 'Notifications waiting, push failures and tokens' },
  { id: 'worker', title: 'App Worker', src: 'Requests by route, time taken and refusals, last 24 h' },
  { id: 'integrations', title: 'Integrations', src: 'Access tokens, device grants, webhooks, review links, the agent API' },
  { id: 'storage', title: 'Storage and backups', src: 'Supabase backups, R2, files lost on phones, the nightly R2 check' },
  { id: 'people', title: 'People and organizations', src: 'Counted, never named: accounts, activity, organizations, joining', wide: true },
  { id: 'growth', title: 'New people and who stays', src: 'diag.ops_growth: people by the week they started, from LangQuest v2 or new, and the weeks they used the app, counted every hour (pg_cron langquest-ops-growth)', wide: true },
  { id: 'uploads', title: 'Uploads', src: 'diag.ops_uploads: recordings and files by the day they arrived and the day they were made, each language against its usual week, counted every 10 minutes (pg_cron langquest-ops-uploads)', wide: true },
  { id: 'support', title: 'Support queue', src: 'Content requests, assistant use, content reports, suspensions, account deletions, blue checks' },
  { id: 'security', title: 'Security and limits', src: 'Global Viewers, limits hit, new credentials' },
  { id: 'expiry', title: 'Expiry dates', src: 'Tokens, Apple certificates and profiles, and dates kept in apps/admin/expiry.json' },
  { id: 'capacity', title: 'Capacity and cost', src: 'Database and R2 growth against the plan, Cloudflare usage this month' },
  { id: 'videos', title: 'Tutorial video lists', src: 'diag.ops_tutorial_films, ops_tutorial_feedback and ops_tutorials; status-<language>.json in the tutorials release; the filming run and NIGHTLY_LANGUAGES on GitHub (decisions.md 186)' },
  { id: 'tutorials', title: 'Tutorial videos', src: 'ops.youtube_channels and ops.tutorial_videos (decisions.md 180)' },
  { id: 'videofeedback', title: 'Feedback on the videos', src: 'ops.tutorial_inputs and ops.tutorial_suggestions: comments, code changes and notes, and what Claude suggests each night (decisions.md 186)' },
  { id: 'userissues', title: 'User issues', src: 'ops.user_issues: what the watch filed as issues, closed, or found already fixed, with the pull request (decisions.md 202)' },
  { id: 'userreports', title: 'User reports', src: 'diag.feedback with ops.user_issues: each report a person sent, what the watch decided and its issue (docs/decisions/2026-11-24-user-reports-have-their-own-page-and-go-first.md)' },
  { id: 'forwarding', title: 'Emails to the team', src: 'diag.ops_forwarding: ops.forward_addresses with each address\'s kinds of email, sent by the app Worker every 10 minutes (docs/decisions/2026-12-29-each-address-chooses-which-emails-it-gets.md)' },
  { id: 'contactemails', title: 'Emails to contact@langquest.org', src: 'diag.ops_contact_emails: ops.contact_emails, a copy of each email in the inbox of contact@langquest.org, read every 10 minutes by contact-emails.yml (docs/decisions/2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md)' },
  { id: 'research', title: 'Research', src: 'ops.research_reports and ops.research_items: the research team\'s report of each week and what it found (docs/research-team.md)' },
  { id: 'nearby', title: 'Nearby sync', src: 'diag.ops_nearby: the phones\' nearby records of the last 7 days, and the organizations with nearby on, which covers sharing while open, and with joining offline on (decision 235)' },
  { id: 'nightly', title: 'Nightly tests', src: 'GitHub: the line each nightly suite leaves on its latest scheduled run on main (decisions.md 209)' },
  { id: 'agentruns', title: 'Agent sessions', src: 'diag.ops_agent_runs: ops.agent_runs and ops.agent_run_sessions, what the weekly agents that use the app did (docs/app-agents.md)' },
  { id: 'claudeplan', title: 'Frontier Claude plan this week', src: 'GitHub: the reading claude-plan.yml leaves on its latest run, every hour, with the agent team\'s token' },
  { id: 'timings', title: 'Verse timings', src: 'diag.ops_timings: public.timing_jobs of the batch run (timings.yml) and their chapters, and the verdicts on its samples (/timings-review)' },
  { id: 'helprecordings', title: 'Help recordings', src: 'diag.ops_help_recordings: ops.help_recording_runs, what the weekly job that records new help words did (help-recordings.yml, docs/localization.md)' },
  { id: 'roadmap', title: 'Roadmap', src: 'diag.ops_roadmap: ops.roadmap_items and ops.roadmap_notes, what people sent from the public roadmap (docs/roadmap.md)' },
  { id: 'issues', title: 'Issues', src: 'diag.ops_issues and diag.ops_issue: ops.issues with its comments, links, relations, history and files (docs/issues-plan.md)' }
] as const;

/**
 * The operations parts' browser code, in its order: each part uses what the ones before it declare. Each starts and
 * ends with a line break, so the parts join with a blank line between them.
 */
export const OPS_SCRIPT = [OPS_RENDER_SCRIPT, OPS_ACTIONS_SCRIPT, OPS_VIDEOS_SCRIPT, OPS_LOOKUP_SCRIPT, CONTENT_REQUESTS_SCRIPT, ASSISTANT_USE_SCRIPT].join('');
