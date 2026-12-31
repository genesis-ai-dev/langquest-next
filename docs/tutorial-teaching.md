# What a LangQuest tutorial owes the person watching

Kind: reference

A person opens a tutorial because they want something done: their team's words
recorded, a brother's translation made better, a month in the hills without
losing work. The video exists for that person and that goal. It is not a tour of
a screen. Every line should come from concern for them: what do they want, what
stands in their way, and what would they ask if a friend were sitting beside them?

Picture the viewer. They hold a modest phone, perhaps with little data. English
may be their third language, or the video is a machine translation of English.
They may be nervous of breaking something that belongs to the team. They can
pause, but they should not have to.

## The seven promises

1. **Their goal first.** The opening orients the viewer: what they will be able
   to do, why they would want to, in their terms, and where they start. "Here's
   how to record a passage" names the feature; a goal says what it gets them.
   From there the video carries them through the whole job, not one screen of it.
2. **A reason for each step that is not obvious.** Say what a step gets the
   person, not only how the app behaves. "Pause between parts: each part is kept
   by itself" gives the mechanism. "…so you can fix one part without saying it all
   again" gives the reason to care.
3. **The job, not only the buttons.** Where the work takes judgment, say what good
   work looks like: what to listen for, what to prepare, when to choose which
   option.
4. **The real phone.** The film runs in a clean browser with no permission
   prompts, a fast network and no real camera. Where a real phone will show the
   viewer something the film does not, say so.
5. **A way out of trouble.** Name the one or two likeliest ways this goes wrong
   and the way back. Say what can be undone, so nobody fears trying.
6. **A clear finish.** The viewer knows they are done, what happens next, who is
   waiting on what, and where to go from here.
7. **Easy to follow.** One idea to a line. Common words. Time to look before the
   finger moves. No list read aloud without saying why it matters. Made-up people
   are introduced by what they do ("your team leader, here Daniel").

## Where the light goes

The light tells the viewer where to look, so it must agree with the voice at
every moment, not only in the middle of a line.

- **Light only what the voice names now.** One line, one part. When a line names
  two parts, make two steps, so that the light goes to each as it is named.
- **Light the whole thing the viewer needs**: the button or the card, not one
  word in it, and not the whole list when the voice names one row.
- **Look for the part inside what is open.** A sheet or a dialog often shows the
  same words as the row behind it. Find the part in the sheet
  (`page.getByRole('dialog')`), or the light goes to the row that nobody can see.
- **Find a row of a list by its place, not by its name**, when the app sorts the
  list by name (languages, people). The names are translated, so the order is
  another one in each language: a light "from English to Bislama" was on four
  rows in English and on one wrong row in Burmese.
- **Say what a line is about when nothing on the screen is it.** A line that
  explains, and names no part, lights nothing (leave out `part`).
- **One person, one part.** When the viewers do different things (one starts an
  organization, one has an invite), say first which part is for whom. Then give
  each person their whole way in one part, with its own title (`chapter`). Never
  put one person's steps between another's.
- **Open with one sentence on what the video shows, then name the first part**
  ("Here's how to invite your team. Tap Manage."). The film lights the part at
  the second sentence.
- **Say the word that is on the button**, in each language too. "Tap Import"
  beside a button that says another word sends the eye away from the light.
- **Do not add a pause or a step only to move the light.** The film moves it.

## Limits

- **Truth first.** Every claim is checked against the app. Labels are quoted
  exactly as the screen shows them.
- **Short.** A video grows only where the viewer would otherwise fail. Pay for
  an added reason by cutting a line that only reads the screen aloud.
- **Translatable.** No idiom, no wordplay. Each line must survive machine
  translation into 14 languages.
- **One video, one goal.** Point to another video rather than cover its job.
- **Keep the recorded rules.** No promises of change, nothing that shows or
  explains the phone's disguise (decision 171), and no suggestion of explanatory
  text on the app's screens. The teaching lives in the video.

## How to score a video

For each promise: **Met**, **Partly**, **Missing** or **Not needed** (a promise
that does not fit this video's job). Then give the one change that would most
help this viewer reach their goal, quoting the line it touches. Rank a gap by one
question: would this viewer fail at what they came to do, or only understand less?
