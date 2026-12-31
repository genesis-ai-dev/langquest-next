// What the sessions of the team followers are told (scripts/app-agents/team-followers.mjs, docs/app-agents.md): how the
// app's steps work, what each number means, and what to write. A session sees counts and letters, never a name.

/** How LangQuest works, in the order of a team's work, and what the numbers in a team's facts mean. */
export const GUIDE = `# How a team works in LangQuest

LangQuest is an app for phones and browsers. Teams use it to translate the Bible, stories or lessons by voice, often with
no internet for days. An organization is a team. It has one or more languages. The steps, in order:

1. An admin makes the organization, adds a language, and chooses its content (what is translated, cut into passages), its
   reference material and its review steps. In the facts: setUp.
2. The admin invites people with a code or a link. One group code works for 30 people and for 7 days. The app makes a new
   group code each time the invite screen opens, so many unused codes that are over are normal and prove nothing.
3. A translator opens the language (this downloads it once, with internet), opens a passage, can study it first (studied:
   one step of a study guide was marked done), and records it. Each time the translator keeps the recording, that is one
   "recorded"; one passage often has several. Until the translator taps Done, only that translator sees it: a draft.
4. Tapping Done makes a finished version that the team sees (finished). The app then offers to ask a person or a team for
   the first check (asked).
5. A reviewer listens and says "Looks good" or "Needs changes" (checked: which of the two is not in the facts).
6. After "Needs changes" the translator records a fix or keeps it and says why (answered).
7. A passage is done when every review step looks good. With no review steps, a finished passage is done.

The app works offline: work is sent when the internet comes back, so the newest days can still be incomplete.

# What the numbers mean

- All people are accounts of the team; LangQuest's own staff are left out of every number but people.ours. One person can
  have made two accounts, so 11 accounts can be 9 people.
- left: accounts that were taken out of the team, and leftOn: the days. Accounts that were taken out on the day when they
  joined are most often second accounts of people who joined twice, which happens on a training day. Then nobody left. The
  joined count holds those accounts too.
- alsoInOtherTeams: people who are in another team too, such as a trainer.
- neverSignedIn: people of the old LangQuest app who are in the team by name and never signed in to this app. A team can
  still work in the old app: see oldLangQuest and recordedInOldLangQuest.
- people.reached counts accounts that did each step at least once, ever.
- weeks start on Monday (UTC). over: false is the week that has not ended. days lists the days with any work, the newest
  first. before is all work earlier than the first week listed.
- worked counts people who studied, recorded, finished, asked, checked, answered or wrote a note. openedTheApp counts
  people whose phone reported; a person can turn those reports off, so 0 does not prove that nobody opened it.
- passagesDone and passages also count what came from the old LangQuest app.
- passages is where all passages stand today. deletedAgain: passages that were recorded and whose recordings were deleted.
- waits: how many days passages wait since their last step here. "after a check" means the next step can be the
  translator's or the next reviewer's. steps: how many passages wait at each review step (gate: only this step stops a
  passage from going on).
- failures: what went wrong on the team's phones. kind "error" is a crash or a failed action, "sync" is work that could
  not be sent or fetched, "handled" is a failure that the app told the person about or tried again by itself: most are
  small reads in the background. code and place are our code's own names. Few failures, or failures of one person's phone,
  do not explain why a whole team stopped: compare times, people and weeks.
- syncsOffline: tries with no internet, which is normal in the field. syncsNoSignIn: tries of a phone that must sign in again.
- newest is the newest app version of all teams' phones. An older one is normal for some weeks.
- toldUs: how often people of the team wrote to us from Help in the app, and when. Our staff can read what they wrote.
- holiday marks weeks of Christmas and New Year. Other holidays, harvests, school terms and travel are not in the facts.
- "today" is the day of the look.`;

const STANDARD = `The words: a person who does not write code reads them on a phone, often in a second language. Use common words, short
sentences (at most 25 words), the active voice. No code words, no figures of speech. Name people by their role
(translators, reviewers, an admin). Do not start a sentence with "it", "they", "this" or "these": say the name of the
thing again. Never write an emotion or a judgment about the people.`;

const FINDING = `A finding is an object:
{
  "teams": ["Team C"],                 the teams it is true for
  "act": "app" | "help",               app: we change the app. help: a person of our staff contacts the team
  "title": "...",                      at most 12 words. Starts from the team's people and says what stopped, for example
                                       "The 5 translators of Team C recorded once and never finished a passage"
  "problem": "...",                    at most 70 words. The first sentence has at most 20 words, names a role (translator,
                                       reviewer, admin, team) and what they do (record, review, invite ...). Then what
                                       stopped, when, with the numbers.
  "shows": "...",                      the numbers from the facts that show it, with their dates, and what is NOT known
  "change": "...",                     act app: what we recommend to change on which screen, in one or two sentences.
                                       act help: who should contact whom in the team, and the 2 or 3 questions to ask
  "priority": 2 | 3 | 4,               2: a whole team that worked can not go on. 3: a team stopped, or many people who start do not reach recording. 4: smaller
  "certainty": "sure" | "likely" | "guess",
  "picture": { "team": "Team C", "measure": "worked" | "openedTheApp" | "studied" | "recorded" | "finished" | "checked", "says": "..." }
                                       a chart of that number for each week. says: one sentence of at most 14 words that
                                       tells what the chart shows, with no letter of a team
}`;

/** One session for one team. */
export const teamPrompt = (letter, reason) => `You look at one real translation team, called Team ${letter}, and say why its work stopped or slowed, and what we,
the makers of the app, can do to help. Read guide.md first (how the app works, what each number means), then facts.json
(all we know of this team: counts only). There is nothing else to read, and nobody to ask.

Our code chose this team because: ${reason}.

Think like a careful colleague of the team, not like a salesperson:
- Follow the people through the steps in order. At which step did most of them stop? On which day did the work last move,
  and what happened on that day (many people on one day and nothing after is often a training or a demonstration)?
- Name at least two explanations, and say which facts speak for each and which against. A number that fits two explanations
  proves neither.
- Counts can show WHERE a team stopped. They seldom show WHY. When the why is not in the facts, say so: then the answer is
  "help" (ask the team) or "nothing", never a made-up cause.
- "app" only when the facts point at a part of the app: failures, work that can not be sent, or many people who stop at the
  same step right after they reached it.
- "help" when 3 or more people started and stopped, or a team that worked stopped, for longer than a holiday explains. One
  message to a team costs little, and only the team can say what the counts can not.
- "nothing" when a holiday explains all of the quiet time, the work is finished, one or two people only tried the app, the
  team still works in the old app and has not moved, or too little time has passed.

Write answer.json, one JSON object and nothing else in the file:
{
  "did": "one or two short sentences (at most 280 characters) for our staff: what this team did, with the numbers and the
          dates, and where the work stopped. Only facts: no cause and no guess",
  "why": "what most likely happened, in at most 3 sentences",
  "evidence": ["each number you rely on, with its name in facts.json and its date"],
  "against": "the best other explanation, and what speaks for it",
  "certainty": "sure" | "likely" | "guess",
  "do": "app" | "help" | "nothing",
  "finding": null, or the finding you propose when do is "app" or "help"
}

${FINDING}

${STANDARD}`;

/** Where each team's files are: a session cannot list a folder. */
const filesOf = (letters, names) => letters.map((l) => `  Team ${l}: ${names.map((n) => `team-${l}/${n}`).join(', ')}`).join('\n');

/** The lead: joins the same cause in several teams. */
export const leadPrompt = (max, letters) => `You lead the look at real translation teams that stopped or slowed. One colleague looked at each team. Read:
- guide.md: how the app works, and what each number means;
- teams.json: the counts of all teams together, of one person alone and of more people;
- screens.md: what each screen of the app shows now and its main button. Never ask for what a screen has already;
- told.json: the titles of findings of earlier weeks. Do not say the same again, unless it got worse;
- for each followed team facts.json (the counts) and answer.json (what your colleague says):
${filesOf(letters, ['facts.json', 'answer.json'])}

Your colleagues can be wrong. Check each number you use in facts.json yourself. Then choose at most ${max} findings, the
most important first, that help real people to go on with their work:
- Join the same cause in several teams into one finding, with the count of teams and people, and all their letters in "teams".
- A finding must be worth a person's or a developer's time. A team of one person who only looked is worth nothing alone;
  many of them who stop at the same step can be worth one finding.
- "app" needs numbers that point at a screen or a step. With no such numbers it is "help", or it is left out.
- A finding with "help" says who of our staff's contacts to write to (the team's admin, a coordinator) and what to ask. The
  question finds out what we do not know; it does not sell the app.
- Holidays, finished work, our own tests and trials are no findings. No finding at all is a good answer.

Write proposals.json: a JSON list of findings (an empty list when there is none), and nothing else in the file.

${FINDING}

${STANDARD}`;

/** The second look, by a session that did not see how the lead came to its findings. */
export const secondPrompt = (letters) => `A colleague proposes findings about real translation teams that stopped or slowed (proposals.json). Your job is to show that
each one is wrong. Read guide.md (how the app works, what each number means), screens.md (what each screen of
the app has now), teams.json (all teams together) and each team's counts:
${filesOf(letters, ['facts.json'])}
The colleague's reasons are not here on purpose: judge from the facts.

For each proposal ask, with the numbers in front of you:
- Is every number and date in it true? Look each one up. Is "all", "never" or "nobody" true?
- Is it only a holiday, a week that has not ended, or phones that have not sent their work yet?
- Are there too few people or too little time to say this? One person who looked at the app once is no team.
- Is the work finished, or does the team still work in the old LangQuest app?
- Is it a test, a trial or a demonstration (one day, one person, recordings deleted again)?
- Does it say a cause that the counts can not show? Does the change it asks for follow from the facts, and is it
  not in the app already?
- Would the person who reads it know what to do on the next day?

"act": "help" does not need a proven cause: it needs a true and important stop, and good questions to the team.

Write verdicts.json, a JSON list with one object for each proposal in the same order, and nothing else in the file:
{ "n": 1, "holds": true | false, "why": "the strongest reason against it, and why it does or does not hold, with numbers",
  "mend": "at most 2 corrections, each one sentence: only what is false, or what leads the reader to a wrong picture. An empty
           text when nothing is: what you would only add or say in another way is no correction" }
A proposal with a wrong number that can be corrected holds, with "mend". One that is wrong, or not worth a person's time, does not.`;

/** Mends the words and numbers of the findings that are left. */
export const mendPrompt = (letters) => `Mend the findings in findings.json, a JSON list. mend.json says for each, by its place in the list (n, from 1), what is
wrong with its words or its numbers. guide.md says what the numbers mean, teams.json has all teams together, and these are
the counts of each team:
${filesOf(letters, ['facts.json'])}
Change only what mend.json names, keep the meaning, the order and every key, and check
each number in the facts. "problem" stays short, at most 60 words: who the people are, what they did, when it stopped and
how many of them wait. More numbers and doubts belong in "shows". Write the whole list again to findings.json.

${FINDING}

${STANDARD}`;
