# A tutorial video that is taken out gives way to the video that has its steps

Date: 2026-12-30 · By: Caleb Koster · Status: accepted

Reason: "Create your account or join your team" now has all the steps of
"Join your team with an invite" and "Create an account and sign in". A person
who looks for help saw two videos for the same job. Caleb approved: "Take
this video out. Where the app shows it, show 'Create your account or join
your team'."

- **The script goes.** The filming makes only the videos in
  `e2e/tutorials/all.ts`, and help on a screen lists only those.
- **The other video takes its place.** `ops.tutorials_replaced` has a row for
  each video taken out: the video that has its steps, and since when. The
  links to the old video then go to the other one, the videos page leaves the
  old one out, and the publish job takes it out of its playlist and unlists
  it, with a first line that links to the other one.
- **In each language, only when the other video is ready there.** The old
  video stays until a film with the steps is up on YouTube in that language.
  Until then it is the only film there with those steps told in order.
- **Nothing is deleted.** An unlisted video keeps its links and comments.
  Delete the row and put the script back to bring the video back.

Considered: delete the videos on YouTube. Links that people sent, and the
comments, would be lost.

Reverse if: people who have an invite do not find their part in the longer
video, as comments or YouTube's record of where people stop watching show.
