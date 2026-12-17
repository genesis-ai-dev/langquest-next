# Ask Claude checks its words and sends what it finds to the fix team

Date: 2026-12-15 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-15 Caleb asked whether the new rules for the dashboard's
agents reach every agent. Ask Claude (the box on each card,
`.github/workflows/card-questions.yml`) did not keep two of them. Its skill
asked for the word standard and the people (`docs/card-words.md`), but no
step checked the words: the first Claude had no way to run `card-words.mjs`,
and the step that sends the answers back did not check them. And when Claude
found a problem in the app while it answered, it could only tell the admin:
the rule that a team that finds an issue fixes it
(`docs/decisions/2026-12-11-a-team-that-finds-an-issue-fixes-it.md`) did not
reach it.

Now:

- The first Claude runs `card-words.mjs` on its answers and mends them. For an
  answer, `answerProblems` checks the first paragraph as card words, the
  people and their daily work in the first two paragraphs, and the length of
  each sentence of the prose; code, tables and steps can stay, because an
  answer is longer than a card's line.
- A step `words` checks the answers again, the web Claude's too (it has no
  shell). When some break the standard, a Claude with no web, no production
  reads and no key mends only the words.
- An answer can name one problem Claude proved (`fix`: a title, the problem
  from the people, what shows it). The step `report`, the only one with the
  Linear key, files it in Linear with the label "Found by Claude", or names
  the open issue with the same title. The watch for user issues gives it to
  the fix team as a kind `found:<issue>`
  (`docs/decisions/2026-12-15-nightly-test-failures-go-to-the-fix-team.md`),
  so the fix team proves the cause again and fixes it with its own rules. At
  most 3 a run; one whose words break the standard is not filed.

Not chosen: letting Ask Claude change the code itself (its job has no shell
for tests, and the fix team already has the tools, the 3 tries and the gate);
giving the web Claude a shell to check its own words (it reads public pages,
and the job's environment holds the token that asks GitHub for the OIDC
token).

Reverse if: the fix team's tries on found issues end mostly as "not a bug",
so that the answers file problems that are not there.
