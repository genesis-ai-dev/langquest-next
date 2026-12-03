# A version answers only feedback given before it, and the API names it

Date: 2026-12-02 · By: Caleb Koster · Status: accepted

Reason: Every Bible's reading app is a review step of the flow. Its app
counts its own reviewers and sends one yes or no per round through the API
(72). After a no, it must find the version the translator made in answer,
play it, and review it as the next round. Three things stood in the way.
- Core `derivePassage` took any newer version as the answer to a
  `needs_changes` review, also a version already out when the review was
  given. A no to version 1 sent after version 2 was published was marked
  answered by version 2, which never heard it, and the translator was never
  asked to answer it. Now only a version published after the review (by
  HLC, so after the translator's phone held it) answers it; until then it
  waits for the next version. A keep with a reason answers it as before.
- The API showed a review's outcome and version but neither its id nor its
  answer. Each review now has `reviewId` (what `POST …/reviews` answers
  with), and with `read` an `answer`: `revised` with the answering
  version's number and `takeId`, or `kept`, each with the translator's
  note or voice note (`apps/web/worker/agent/view.ts`).
- Audio came only for `version` and `approvedVersion` (109). With `read`,
  `GET …/passages/{unitId}?takeId=` adds `takeAudio`, any version's cards.
  `read:published` still hears the approved version only.
Not chosen: a switch per step that "hears every new version", so a partner's
yes carries over into `approvedVersion` while other steps approved an older
one. The reading app decides what to show from its own step's answers.
`LINES_VERSION` stays 1: a kind's state differs (suggestions, not addressed)
only for such a late review, and the phone replaces a server line with its
own as soon as the passage's rows arrive (147).

Reverse if: translators publish a new version in answer to feedback they
heard outside the app before it synced, and expect it to count. Then let the
translator name the reviews a version answers.
