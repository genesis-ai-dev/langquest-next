# Someone without the app is asked by a review link the app makes, with nothing to fill in first

Date: 2026-12-26 · By: Ryder Wishart · Status: accepted

Reason: "Someone without the app" on the ask screen (ASK-3) asked for the
person's name and a phone number, then only saved a `v1.RequestMade` with
that contact. The app sent nothing and made no link, though the Worker has
made review links since decision 72 (`POST /api/v1/session/review-links`).
Teams found it confusing (LAN-112, Ryder Wishart, 2026-10-23; Caleb Koster
said on 2026-12-26 to finish it). Production held no review link that day:
no screen could make one. Now:

- **One tap makes the link.** "Make a link", then "Share the link", which
  hands the greeting, any words typed and the link to the share sheet (a
  browser copies them). The person who opens it types their own name on
  `/r/<code>`. The app asks for no phone number.
- **It plays the version the button belonged to**
  (`docs/decisions/2026-12-02-ask-for-review-on-any-version.md`), and is made
  only once the server has all of that version's sound (`linkSpec` in
  `apps/mobile/src/passage/askModel.ts`): a link sent earlier plays nothing.
- **More options, closed at first:** who it is for (the link's page shows
  it), counts toward the step or feedback only, and 7, 14, 30 or 90 days.
- **Feedback only where "Good" cannot do the step's work** (`linkMayCount`).
  The page plays the version and takes good or needs changes. So a link's
  answers never count at a step that makes something (a back translation:
  "Good" would finish it with nothing made), at the check that hears what
  such a step made (the page does not play it), at a checkpoint (72), or at a
  step the language closed to links. The screen says so before the link is
  made. The steps that make something came after decision 72
  (`docs/decisions/2026-12-04-back-translation-in-stages.md`).
- The directions' voice note and the sharer's own questions are not offered
  for a link, since its page shows neither.

`v1.RequestMade` with a `guest` stays valid: older builds still make it, and
the record still shows it. Departs from the partner demo's ASK-3 (name,
WhatsApp or SMS, phone number).

Rejected: keeping the name and number as optional fields (they did nothing);
a guest request beside each link (72 rejected it: a link has no contact, and
many people may answer one).

Reverse if: teams need the app to send the message itself to a number (then a
sender on the server, and a number for that choice only), or need to see and
close a passage's open links in the app (then a list from
`GET /api/v1/session/review-links`).

Amended (2026-12-27, LAN-687 fix by the agent team): it merges only with a
developer's yes. The ask screen lists the passage's open links under "Open
links", each with "Close link". A link sent to the wrong people played the
recording until it ended, up to 90 days, and nothing in the app could close
it. The sharer sees their own links; whoever gives out work in the language
sees everyone's, as the server already allowed. The app asks before it
closes one, and says it is closed only when the server says so.
