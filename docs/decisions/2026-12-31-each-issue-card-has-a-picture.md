# Each issue card on the ops dashboard has a drawing: today beside with the fix

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: the cards say in words what goes wrong for a person and what a fix changes. Caleb Koster
said of such a list of waiting fixes: "Just reading this copious amount of text is exhausting, not
only due to length but also due to poor explanation and contextual introduction to each item. a
picture is worth a thousand words (and is far easier to digest quickly)." The same 24 fixes then
came as a page with one small drawing each: a sentence that starts with a person, Today at the left
and With the fix at the right. They answered: "this artifact and its illustrations are amazing and
should be employed in the issue cards on the dashboard".

Chosen (`docs/card-words.md`, "The picture on a card"; `docs/agent-team.md`, "The drawing on each
card"):

- **Claude describes the drawing, code draws it.** Claude answers with data from a closed list of
  pieces (`scripts/card-picture.mjs`), and `apps/admin/src/pageCardPicture.ts` turns it into HTML.
  So all drawings have one look, in light and dark and on a phone, and no markup from a model
  reaches a page that only staff open.
- **A job of its own draws** (`.github/workflows/card-pictures.yml`), each hour, at most 12 cards a
  run, at the plan's gate. The watch and the fix team do not wait for it, and when it breaks only
  the drawings are missing.
- **A second Claude looks at the image** with the card's words before anyone sees it. A wrong
  picture is worse than none: a person decides from it quickly. After two bad drawings the card has
  none.
- **The hash of the words is kept with the drawing**, and the page shows it only while the card has
  those words. The label is the page's own: With the fix only when a pull request exists, What
  should happen before that, and Before in place of Today when the problem is over.
- **Claude gets the words of the card and nothing else**, no report and no record. So a drawing
  cannot show personal data that the card does not have.

Rejected: an image model (each picture has another look, its text is often wrong, it does not
follow dark mode, and nobody can check it with code); HTML or SVG that Claude writes (it can hold a
script or a link, and break the page's width); the issue manager draws in its own run (it makes each
fix slower, and research items and videos have no such run); a drawing in place of the five lines
(they hold the state and the proof, which a drawing cannot say).

Reverse if: people still read the lines first and do not look at the drawings, or the second look
lets pictures through that mislead. Then the cards keep only their lines.
