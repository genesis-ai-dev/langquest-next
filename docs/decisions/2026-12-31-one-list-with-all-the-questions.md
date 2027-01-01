# One list has all the questions for a person, and each has a picture, Yes and No

Date: 2026-12-31 · By: Caleb Koster · Status: partly superseded by 2026-12-31-nine-pages-and-one-name-for-who-acts-next

Reason: the repairs that need a person's Yes were on several pages of the ops dashboard. The
Overview's list held at most 10, only those with one recommended answer, so some pull requests that
waited were in no list. Its rows were text, and one button answered all of them. On 2026-12-31 Caleb
Koster answered 24 of these repairs in 20 minutes, on a page that had one picture, one question,
Yes, No and a text box for each. Caleb then said Yes to this change: "One list with all your
questions, and each has a picture. One list. Each card has a picture, one question, Yes, No and a
text box. The card says why the question is yours. It explains each name that you do not see in the
app." And: "Yes have the pictures there with buttons, but keep the remaining systems for the cards
like having conversations with claude, the flowchart image showing issue progress and stages, and so
on".

This replaces point 4 of
`docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md`. How the page works is in
`docs/admin.md`, "Your questions" (`apps/admin/src/pageQuestions.ts`).

Chosen:

- **The list comes from everything that waits**, not from what has a good answer ready. User issues,
  research items, pull requests that no card has, and the video suggestions that Yes and No can
  answer are each in it one time.
- **The full card does not change.** A tap on the title opens it, with the talk with Claude, the
  dots and the details. An answer from the list is the same message that the card sends, so there is
  no second way to decide.
- **Yes merges only a change that has proof and no failed check.** For the others the question is
  smaller (must Claude prove it, or repair it?), and the change comes back as a question.
- **Yes with words does not merge.** The words can ask for something else, and a merge is live for
  all teams. Claude does what the words say, and asks again.
- **One tap answers, with 5 seconds to undo.** A window that asks "are you sure" on each of 24 cards
  is one more thing to read.
- **A repair that merges by itself after a day is not a question.** It stands under the questions
  with its picture, the time of its merge and one button, Stop it.

Considered: keep one button that accepts the whole list. Rejected: a person then says Yes to changes
that they did not look at. Considered: put Yes and No on the existing cards of each page only.
Rejected: the questions stay on several pages, and nobody sees how many there are.
Reverse if: questions wait longer than before this list, or a person says that a Yes went live that
they did not intend.

Amended (2026-12-31, Caleb Koster): the list is on the Overview, not on a page of its own. A
question opens beside the list. What a question has, and what each answer does, did not change
(`docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md`).
