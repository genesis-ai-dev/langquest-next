import { readdirSync, readFileSync } from 'node:fs';

// No production job runs in GitHub Actions (docs/server-jobs.md, decisions.md
// 141): a schedule there is delayed or dropped under load, switched off after
// 60 idle days in a public repository, and holds the production key in the
// repository's secrets. Server jobs run in the job container behind the
// app's Worker, or in an Edge Function when they fit it. The nightly
// test runs in guardrails.yml are scheduled too, and hold no production key,
// as do the nightly filming of the tutorial videos (tutorials.yml),
// Claude's nightly look at their feedback (tutorial-review.yml) and the watch
// for user issues (user-issues.yml), which reach production only through the
// app's Worker, by GitHub's OIDC token.

/** A secret that reaches production: this app's service-role key, or v2's keys. */
const PRODUCTION_KEY = /secrets\.(V3_SERVICE_ROLE_KEY|V2_|SUPABASE_SERVICE_ROLE_KEY)/;

const dir = new URL('../.github/workflows/', import.meta.url);
const workflows = readdirSync(dir).filter((f) => f.endsWith('.yml')).map((f) => ({ f, text: readFileSync(new URL(f, dir), 'utf8') }));

describe('GitHub Actions workflows', () => {
  it('hold no production key, scheduled or not', () => {
    expect(workflows.filter((w) => PRODUCTION_KEY.test(w.text)).map((w) => w.f)).toEqual([]);
  });

  it('still have the scheduled test runs, the phone tests, release-branch tidying, tutorial filming, the look at the videos\' feedback and the watch for user issues, which hold no production key', () => {
    // release-branches.yml deletes a release branch once its new build is
    // public (decisions.md 155); it holds a GitHub App token for this
    // repository only, and a late or dropped run only keeps a branch longer.
    // tutorials.yml films the tutorial videos into this repository's release
    // with the Gemini key and the Claude plan's token alone (the voice, and
    // the frame check); the job container brings them in (decision 183).
    // tutorial-review.yml holds a Claude plan's token and reads and writes the
    // videos' feedback only through the Worker's /api/tutorial-review, which
    // lets in that workflow on main by its OIDC token (decision 186).
    // user-issues.yml, each hour and when the app's Worker starts it, holds the same token and the Linear
    // key, and reads the diagnostics only through the Worker's
    // /api/user-issues, the same way (decision 202). A run that is late or
    // dropped only tells the team later (apps/web/worker/agentStarts.ts).
    // phone-tests.yml runs the phone flows on an emulator and a simulator
    // against a test server that lives only for the run, and files in Linear
    // with the Claude plan's token and the Linear key alone (decision 208).
    // claude-plan.yml, every hour, holds only the agent team's Claude token
    // and writes nothing but an annotation on its own run: how much of the
    // week the Frontier plan used, for the Overview
    // (docs/decisions/2026-11-21-the-overview-shows-the-frontier-claude-plan.md).
    // card-questions.yml, each hour and when a question waits, holds only the agent team's Claude
    // token, and reads and writes the questions from the ops dashboard's cards
    // only through the Worker's /api/card-questions, by its OIDC token
    // (docs/decisions/2026-11-23-ask-claude-from-every-dashboard-card.md).
    // linear-sync.yml, each Monday, sweeps the last days' merges against the
    // open Linear issues with the agent team's Claude token and the Linear key
    // alone; a late or dropped sweep only leaves a fixed issue open a week
    // longer (docs/decisions/2026-11-24-a-merge-closes-the-issues-it-fixes.md).
    // Each hour it takes the checks whose proof is due, and reaches the
    // database only through the Worker's /api/merge-checks by its OIDC token;
    // a late or dropped run only proves a fix an hour later
    // (docs/decisions/2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md).
    // video-copies.yml, each Monday, makes the Video Bible Dictionary's small
    // phone copies into this repository's release with the GITHUB_TOKEN alone;
    // a late or dropped run only leaves a new film without a phone copy a week
    // longer, and phones stream it meanwhile.
    // timings.yml, each hour while timing jobs wait and each Monday for new
    // Bibles, holds the Bible Brain key alone, and reaches the timing job queue only
    // through the Worker's /api/timing-jobs by its OIDC token
    // (docs/decisions/2026-12-16-verse-timings-for-every-bible-brain-recording.md);
    // a late or dropped run only makes the timings later.
    // claude-sessions.yml, each hour, holds only the GITHUB_TOKEN: it reads the
    // "Claude usage" notes of the agents' jobs and keeps them through the
    // Worker's /api/claude-sessions by its OIDC token; a late or dropped run is
    // read by the next one (docs/decisions/2026-12-17-each-issue-card-shows-its-agents-and-tokens.md).
    // contact-emails.yml, every 10 minutes, holds only the password of the contact@langquest.org mailbox: it
    // reads the inbox read-only and keeps the new emails through the Worker's /api/contact-emails by its OIDC
    // token; a late or dropped run is read by the next one
    // (docs/decisions/2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md).
    // stuck-look.yml, each night, holds only the agent team's Claude token: it reads through the read gate and keeps
    // Claude's warnings through the Worker's /api/stuck-look, both by its OIDC token; a late or dropped run only
    // leaves the warnings of the night before (docs/decisions/2026-12-24-claude-looks-for-stuck-work-each-night.md).
    // card-pictures.yml, each six hours and when a card waits, holds only the agent team's Claude token: it gets the words of the issue cards
    // and keeps their pictures through the Worker's /api/card-pictures by its OIDC token; a late or dropped run only
    // leaves a card without its picture for longer (docs/decisions/2026-12-31-each-issue-card-has-a-picture.md).
    // app-agents.yml, each Saturday, holds only the agent team's Claude token: three of its groups work on a local stack
    // made for the run, the fourth reads counts through the read gate, and what they find goes in through the Worker's
    // /api/issues, both by its OIDC token; a late or dropped run only finds a problem a week later
    // (docs/decisions/2026-12-31-agents-use-the-app-as-people-do.md).
    // help-recordings.yml, each Sunday, holds the Gemini key alone: it puts the recordings of help mode's new words in the
    // app's store, and how far it is on the dashboard, through the Worker's /api/help-recordings by its OIDC token; a late
    // or dropped run only leaves new words without a voice a week longer (docs/decisions/2026-12-31-help-words-are-recorded-each-week.md).
    const scheduled = workflows.filter((w) => /^\s+schedule:\s*$/m.test(w.text)).map((w) => w.f).sort();
    expect(scheduled).toEqual(['app-agents.yml', 'card-pictures.yml', 'card-questions.yml', 'claude-plan.yml', 'claude-sessions.yml', 'contact-emails.yml', 'guardrails.yml', 'help-recordings.yml', 'linear-sync.yml', 'phone-tests.yml', 'release-branches.yml', 'stuck-look.yml', 'timings.yml', 'tutorial-review.yml', 'tutorials.yml', 'user-issues.yml', 'video-copies.yml']);
  });
});
