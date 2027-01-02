import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The privacy policy (public/privacy.html, decisions.md 46) against the app it describes. Why these
 * tests: the policy said Send diagnostics was under Settings for weeks after Settings became Me and
 * More settings was folded into it (decision 71, amended 2026-12-01), so a person who looked there
 * found nothing; and it left Share nearby's battery readings out of the diagnostics it lists
 * (docs/decisions/2026-11-30-share-nearby-records-the-battery.md), so people were told less than the
 * app sends.
 */

const html = readFileSync(join(__dirname, '../public/privacy.html'), 'utf8');
const en = JSON.parse(readFileSync(join(__dirname, '../src/i18n/en.json'), 'utf8')) as { account: { tabs: Record<string, string>; more: Record<string, string> } };
const text = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'");

describe('the privacy policy', () => {
  it('sends a person only to tabs the app has', () => {
    const tabs = Object.values(en.account.tabs);
    const places = [...text(html).matchAll(/in the app under ([A-Z][\w]*)/g)].map((m) => m[1]);
    expect(places.length).toBeGreaterThan(0);
    for (const place of places) expect(tabs).toContain(place);
  });

  it('names the Send diagnostics switch where Me shows it', () => {
    expect(text(html)).toContain(`in the app under ${en.account.tabs.me}, ${en.account.more.diagnostics}.`);
  });

  it('lists the battery readings Share nearby sends with the diagnostics', () => {
    const sync = readFileSync(join(__dirname, '../../../packages/sync/src/nearbyDiag.ts'), 'utf8');
    expect(sync).toContain("'batteryStart'");
    const diagnostics = text(html).split('Speed and error reports')[1]?.split('Diagnostics are on')[0] ?? '';
    expect(diagnostics).toContain('battery level');
    expect(diagnostics).toContain('whether the phone was charging');
  });

  // The server keeps the bell's number beside each push token, and each alert carries it for the
  // app's icon (docs/decisions/2026-12-16-the-app-icon-shows-the-bells-number.md). The policy said
  // only that a push token is kept and that an alert says there is an update (LAN-567).
  it('says the server keeps the Inbox number beside the push token and each notification carries it', () => {
    const root = join(__dirname, '../../..');
    const migration = readFileSync(join(root, 'supabase/migrations/20261216170000_push_badge.sql'), 'utf8');
    expect(migration).toMatch(/alter table public\.push_tokens add column if not exists badge integer/);
    const delivery = readFileSync(join(root, 'server/pushDelivery.ts'), 'utf8');
    expect(delivery).toMatch(/\{ badge \}/);
    const push = text(html).split('a push token')[1]?.split('Server logs')[0] ?? '';
    expect(push).toContain('how many items in your Inbox are new');
    expect(push).toContain('Each notification carries that number');
    expect(push).not.toContain('says only that there is an update');
  });

  // Beside the token too: the app's language there, for the alert's words
  // (docs/decisions/2026-12-23-an-alert-comes-in-the-language-the-app-shows.md).
  it('says the server keeps the app\'s language beside the push token, and when it goes', () => {
    const migration = readFileSync(join(__dirname, '../../../supabase/migrations/20261223160000_push_language.sql'), 'utf8');
    expect(migration).toMatch(/alter table public\.push_tokens add column if not exists ui_language text/);
    const push = text(html).split('a push token')[1]?.split('Server logs')[0] ?? '';
    expect(push).toContain('the language the app shows on that phone');
    expect(push).toContain('deleted when you turn notifications off in the app or sign out');
  });
});

/**
 * The privacy policy says what we keep (public/privacy.html: "Keep its text
 * in step with what the code keeps"). A table of ours that keeps a caller's
 * IP address is kept by us, not only in a provider's logs, so the policy
 * must name it and say how long it stays (LAN-433).
 */

const ROOT = join(__dirname, '../../..');
const MIGRATIONS = join(ROOT, 'supabase/migrations');
const policy = readFileSync(join(ROOT, 'apps/mobile/public/privacy.html'), 'utf8');

/** Each table that keeps an IP address, with the words the policy uses for it. */
const KEPT: Record<string, RegExp> = {
  'public.password_reset_tries': /password resets/,
  'v2_import.sign_in_failures': /signing in with an original LangQuest account/,
};

/** The tables that a migration gives a column named `ip`. */
function tablesWithIp(): string[] {
  const found = new Set<string>();
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
    for (const m of sql.matchAll(/create table (?:if not exists )?([\w.]+)\s*\(([\s\S]*?)\n\);/gi)) {
      if (/^\s*ip\s+(text|inet)\b/im.test(m[2]!)) found.add(m[1]!);
    }
    for (const m of sql.matchAll(/alter table (?:if exists )?([\w.]+)\s+add column (?:if not exists )?ip\s+(text|inet)\b/gi)) found.add(m[1]!);
  }
  return [...found].sort();
}

describe('the privacy policy and the IP addresses our database keeps', () => {
  it('knows every table that keeps an IP address', () => {
    expect(tablesWithIp()).toEqual(Object.keys(KEPT).sort());
  });

  it('says the database keeps the IP address, for what, and for how long', () => {
    const text = policy.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
    expect(text).toMatch(/our database keeps the IP address of each request/);
    for (const words of Object.values(KEPT)) expect(text).toMatch(words);
    expect(text).toMatch(/IP addresses and emails kept to limit password resets and sign-ins: an hour/);
  });
});

/**
 * The privacy policy and backup files (docs/backups.md, LAN-561). A backup
 * holds a team's unsent work, teammates' too, in a folder the person picks,
 * where it outlives the app and the account; an upload of one waits on our
 * storage for the week `KEEP_MS` gives it. The policy shipped saying none of
 * it, while staff had turned backups on for an organization.
 */
describe('the privacy policy and backup files', () => {
  const worker = readFileSync(join(ROOT, 'apps/web/worker/backups.ts'), 'utf8');
  const words = policy.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
  const part = words.split(' Backups ')[1]?.split(' If you used the original LangQuest app ')[0] ?? '';

  it('has a Backups part that says what a backup holds and who can open it', () => {
    expect(policy).toMatch(/<h3 id="backups">Backups<\/h3>/);
    expect(part).toMatch(/the work on your phone that has not reached our server yet/);
    expect(part).toMatch(/teammates' work/);
    expect(part).toMatch(/a folder you pick/);
    expect(part).toMatch(/the password you type/);
    expect(part).toMatch(/becomes your account's password/);
    expect(part).toMatch(/our server can open/);
  });

  it('says how long an upload waits on our storage, as the Worker keeps it', () => {
    const keep = /export const KEEP_MS = (\d+) \* 86_400_000;/.exec(worker);
    expect(keep).not.toBeNull();
    const days = Number(keep![1]);
    expect(part).toContain(`after ${days} days at most`);
    expect(words).toContain(`Backup files sent to our server, from the app or the web app: deleted once our server has opened them, and after ${days} days at most.`);
  });

  // A phone sends a backup it cannot open to the server too (apps/mobile/src/backup/backupSend.ts), and
  // the policy named only the web app.
  it('says a backup reaches our server from the app as well as the web app', () => {
    expect(readFileSync(join(ROOT, 'apps/mobile/src/backup/RestoreSheet.tsx'), 'utf8')).toContain("from './backupSend'");
    expect(part).toContain('send your backup to our server, from the app or through the web app');
    expect(words).not.toMatch(/uploaded through the web app/);
  });

  it('says a saved backup file stays where it was saved, after the app and the account go', () => {
    expect(part).toMatch(/stays there after you uninstall the app, sign out or delete your account/);
    const deleting = words.split('7. Deleting Your Account')[1]?.split('8. Your Choices')[0] ?? '';
    expect(deleting).toMatch(/A backup file saved on a memory card, a USB stick or another folder is not deleted with your account/);
  });

  it('lists backups among the diagnostics', () => {
    const diagnostics = words.split('Speed and error reports')[1]?.split('Diagnostics are on')[0] ?? '';
    expect(diagnostics).toMatch(/how saving, updating and restoring a backup went/);
  });
});

/**
 * The account deletion page (public/delete-account.html) is the page the app stores link for
 * deleting an account, and many people read only it. Its list of what is deleted and kept said less
 * than the policy's section 7 for weeks: it left out push tokens, blue-check and language requests,
 * blocks, names on reports and feedback, and that a requested language stays in the public list
 * (LAN-569). The two lists must say the same.
 */

const deletionPage = readFileSync(join(ROOT, 'apps/mobile/public/delete-account.html'), 'utf8');
const plain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
/** The items of the first list after a heading, as plain words. */
function listAfter(html: string, heading: RegExp): string[] {
  const after = html.split(heading)[1] ?? '';
  const list = after.match(/<ul>([\s\S]*?)<\/ul>/)?.[1] ?? '';
  return [...list.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => plain(m[1]!));
}

describe('the account deletion page and the privacy policy', () => {
  const page = listAfter(deletionPage, /<h2>What Is Deleted and What Is Kept<\/h2>/);
  const policySection = listAfter(policy, /<h2>7\. Deleting Your Account<\/h2>/);

  it('lists what is deleted and kept as the policy does', () => {
    expect(policySection.length).toBeGreaterThan(0);
    expect(page).toEqual(policySection);
  });

  it('says a requested language stays in the public language list', () => {
    expect(page.some((item) => item.startsWith('Kept in the public language list:'))).toBe(true);
  });

  it('says a backup file in a folder is not deleted with the account', () => {
    const text = plain(deletionPage);
    expect(text).toContain("Copies in our database provider's backups are deleted when those backups expire.");
    expect(text).toMatch(/A backup file saved on a memory card, a USB stick or another folder is not deleted with your account/);
  });
});

/**
 * Emails to the contact address (LAN-565). The mailbox is at an email provider, and a job on GitHub's
 * servers reads each new email there to copy it to the staff page
 * (docs/decisions/2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md). The policy
 * said only that the email "stays in that mailbox": it named neither company, gave the mailbox no
 * end, and left two of the copy's fields out.
 */
describe('the privacy policy and emails to the contact address', () => {
  const text = policy.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
  const job = readFileSync(join(ROOT, 'scripts/contact-emails.mjs'), 'utf8');
  const workflow = readFileSync(join(ROOT, '.github/workflows/contact-emails.yml'), 'utf8');
  const table = readFileSync(join(MIGRATIONS, '20261218190000_contact_emails.sql'), 'utf8');
  const emailsToUs = text.split('Emails to us')[1]?.split('What the app does not do')[0] ?? '';
  const providers = text.split('Our service providers,')[1]?.split('The LangQuest team,')[0] ?? '';
  const keeping = text.split('6. How Long We Keep It')[1]?.split('7. Deleting Your Account')[0] ?? '';

  it('names the email provider that holds the mailbox', () => {
    expect(job).toMatch(/HOST = [^\n]*mxrouting\.net/);
    expect(emailsToUs).toMatch(/our mailbox at MXroute/);
    expect(providers).toMatch(/MXroute \(the mailbox of contact@langquest\.org/);
  });

  it('names GitHub as running the job that reads each email', () => {
    expect(workflow).toMatch(/runs-on: ubuntu-latest/);
    expect(emailsToUs).toMatch(/a job on GitHub's servers reads each new email/);
    expect(providers).toMatch(/GitHub \([^)]*the job that copies emails to us/);
  });

  it('names every field of the copy that comes from the sender', () => {
    expect(table).toMatch(/^\s*reply_email text/m);
    expect(table).toMatch(/^\s*message_id text/m);
    expect(emailsToUs).toMatch(/the address you asked for answers at/);
    expect(emailsToUs).toMatch(/the email's message ID/);
  });

  it('says in the providers list that Claude may read emails to us, as Emails to us says', () => {
    expect(emailsToUs).toMatch(/Claude, an AI service from Anthropic, reads the subject and text/);
    expect(providers).toMatch(/Anthropic \([^]*?of emails to us, [^]*?it never gets the name or the email address of your account, a picture or a voice note/);
  });

  it('tells a person who asks by email to delete an account that the email itself is kept', () => {
    const page = readFileSync(join(ROOT, 'apps/mobile/public/delete-account.html'), 'utf8').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
    const byEmail = page.split('By Email')[1]?.split('What Is Deleted')[0] ?? '';
    expect(byEmail).toMatch(/Your email itself is kept as any email to us is: in our mailbox at MXroute until LangQuest staff delete it, and its copy on our staff page for one year/);
  });

  it('says how long the mailbox and the copy keep an email', () => {
    expect(keeping).toMatch(/Emails to contact@langquest\.org: in our mailbox at MXroute until LangQuest staff delete them; the copy on the staff page, one year after it arrived\./);
  });
});

/**
 * The privacy policy and what Claude gets (docs/decisions/2026-12-31-claude-gets-no-personal-data.md). The
 * policy said that Claude reads feedback without the sender's name and emails without names and phone
 * numbers, while a developer's Claude session could read the name, a local phone number stayed in an
 * email's text, and Claude looked at the pictures (LAN-659, LAN-663). What the filter hides is held by
 * scripts/wordsOut.integration.test.ts and what the logins read by server/claudeReadersSmoke.sql, both on a
 * database; here, that every door that hands Claude what a person wrote uses the filter, and that the policy
 * says it at each place.
 */
describe('the privacy policy and what Claude gets', () => {
  it('says that the assistant for own content is Claude, as long as its model is', () => {
    const worker = readFileSync(join(ROOT, 'apps/web/worker/contentAssistant.ts'), 'utf8');
    expect(worker).toMatch(/ASSISTANT_MODEL = 'anthropic\//);
    expect(worker).toContain('const outline = withoutContacts(a.outline);');
    expect(policy).toContain('it is Claude, an AI service from Anthropic, that we reach through OpenRouter');
  });

  const words = policy.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
  const part = words.split(/ What Claude gets (?=Claude, an AI service)/)[1]?.split('What the app does not do')[0] ?? '';
  const sql = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(join(MIGRATIONS, f), 'utf8')).join('\n');
  /** The newest definition of a function or view, to its end. */
  const newest = (start: string, end: string) => sql.slice(sql.lastIndexOf(start)).split(end)[0]!;

  it.each([
    ['the emails, for the read-only logins', 'create or replace view masked.contact_emails as', ';', ['masked.email_subject(', 'masked.email_words(']],
    ['the feedback, for the read-only logins', 'create or replace view masked.feedback as', ';', ['masked.report_words(']],
    ['the roadmap, for the read-only logins', 'create or replace view masked.roadmap_notes as', ';', ['masked.roadmap_words(']],
    ['the watch', 'create or replace function public.ops_user_issue_watch(', '\n$$;', ['masked.email_subject(', 'masked.email_words(', 'masked.report_words(']],
    ['Turn into an issue', 'create or replace function public.ops_report_for_issue(', '\nend $$;', ['masked.email_subject(', 'masked.email_words(', 'masked.report_words(']],
    ['the look at the videos', 'create or replace function public.ops_tutorial_review_state(', '\n$$;', ['masked.tutorial_words(']]
  ])('hides the words we do not know at each door: %s', (_, start, end, filters) => {
    const door = newest(start, end);
    for (const f of filters) expect(door).toContain(f);
    // Never the column itself (but how long it is), or the older filter, which knows only addresses.
    expect(door).not.toMatch(/masked\.personal\(|(?<!_|length\()\b(f|e|n)\.(body|subject|words|shared_name|shared_email|sender_name|sender_email)\b(?! is not null)/);
  });

  it('hides them in each row\'s words by the one filter', () => {
    for (const fn of ['report_words', 'email_subject', 'email_words', 'roadmap_words', 'tutorial_words']) {
      expect(newest(`create or replace function masked.${fn}(`, '$$;'), fn).toContain('masked.words_out(');
    }
  });

  it('gives Claude no picture and no voice note', () => {
    expect(sql).toContain('drop function if exists public.ops_user_issue_media(uuid);');
    expect(sql.lastIndexOf('create or replace function public.ops_user_issue_media')).toBeLessThan(sql.lastIndexOf('drop function if exists public.ops_user_issue_media'));
    for (const file of ['apps/web/worker/userIssues.ts', 'server/userIssues.ts', 'scripts/user-issues-evidence.mjs', 'scripts/diag.ts']) {
      expect(readFileSync(join(ROOT, file), 'utf8'), file).not.toMatch(/ops_user_issue_media|feedback_screenshot|feedback_picture|feedback_voice|\?media=\$/);
    }
  });

  it('says what Claude never gets, what is hidden first, what it does get and what the program cannot do', () => {
    expect(part).toContain('We never give it the name or the email address of your account, a picture or a voice note.');
    expect(part).toContain('hides every word that is not on our list of everyday words, and every email address, link and long number');
    expect(part).toMatch(/What else Claude gets\. Diagnostics/);
    expect(part).toContain('When a name is written just like an everyday word, or a phone number just like a date, the program cannot tell the two apart, and it can stay.');
    expect(words).not.toMatch(/looks at the picture|with their pictures/);
  });

  it('leads there from every place that names Claude', () => {
    const named = policy.split('\n').filter((l) => /Claude, (?:an AI service )?from Anthropic|its AI, Claude|Claude, an AI service/.test(l) && !l.startsWith('<p>Claude, '));
    expect(named.length).toBeGreaterThanOrEqual(5);
    for (const l of named) expect(l, l.slice(0, 80)).toContain('<a href="#claude">What Claude gets</a>');
  });
});

/**
 * The outside sources of Bible audio and study files (LAN-666). A phone downloads a source's audio from the
 * source's own link (decisions.md 201), so that site sees the phone's IP address and the chapter. The
 * policy named none of these sites, and listed source audio under Cloudflare alone.
 */
describe('the privacy policy and the outside sources a device asks itself', () => {
  const words = policy.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
  const part = words.split('The outside sources of Bible audio and study files. ')[1]?.split('The LangQuest team,')[0] ?? '';
  const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

  it('names each site a phone downloads a Bible recording from', () => {
    // The phone's own download, from the link itself; if it goes through our server one day, the policy changes too.
    expect(read('apps/mobile/src/sources/offline.ts')).toContain('await File.downloadFileAsync(url, staged);');
    const hosts = [...(/SOURCE_AUDIO_HOSTS: readonly string\[\] = \[([^\]]+)\]/.exec(read('packages/core/src/sourceBibles.ts'))?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]!);
    expect(hosts.length).toBeGreaterThan(0);
    for (const host of hosts) expect(part).toContain(host);
    expect(part).toContain('Bible Brain, a service of Faith Comes By Hearing');
  });

  it('names where guide and verse pictures, recordings and films come from', () => {
    for (const source of ["FIA's file store at Amazon", 'Bible Aquifer', 'Open Bible Media (api.bibletranslation.org)', 'another website that the guide names']) expect(part).toContain(source);
  });

  it('says what the source can see, and what we do not send it', () => {
    expect(part).toMatch(/can see your IP address, which file you asked for \(for a Bible recording, the book and chapter\), when, and what kind of phone or browser asked/);
    expect(part).toContain("We do not send it your name, your email address, your account or your team's work.");
  });

  it('says that only a browser gets the recordings it keeps through our server', () => {
    expect(read('apps/mobile/src/sources/offline.ts')).toMatch(/if \(Platform\.OS === 'web'\) \{\s*const res = await fetchThroughWorker\(/);
    expect(part).toContain('In a web browser, a Bible recording the app keeps for use offline comes through our server instead');
    expect(words).not.toContain('downloads of source audio');
  });
});
