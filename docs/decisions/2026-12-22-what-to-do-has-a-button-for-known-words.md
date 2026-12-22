# What to do has a button when it asks for known words to Claude

Date: 2026-12-22 · By: Caleb Koster · Status: accepted

Reason: the LAN-517 card said "Pull request 1308 no longer fits the newest
code. Tell Claude to write the fix again, in the box below." Caleb typed
"Write the fix again." in the box himself. He asked: "if there is guidance to
tell claude to do something specific, it would be nice to have a button for
that specific thing."

- **A What to do line that asks the reader to send Claude known words has a
  button under it** (`pageFace.ts issueNext`, `askButton`). The line names the
  button ("Tap Write the fix again."), and one tap sends the button's words to
  Claude as a message on the issue, the same as a message from the box. The
  box keeps what the admin wrote in it. The buttons now:
  - Write the fix again: the pull request no longer fits the newest code.
  - Fix the checks: the checks of the pull request failed.
  - Prove the cause and the fix: the fix is not proven (also on Research).
  - Send it again: no run of Claude answered the last message; it sends the
    same words.
- **No button where the reader's own words are needed**: Claude stopped after
  its tries, a choice of a way, a line still there after its fix merged, a
  nightly test failure, or "Tell Claude what to do next". The line keeps "in
  the box below" there.
- **No second tap while a message goes**: while a message from the page is on
  its way, What to do says "Nothing. Your message goes to Claude now." and has
  no button. The live part of the page (`pageTrack.ts`) draws the line and its
  button again when the dots change.

Not chosen: putting the words in the box for the reader to send (two taps, and
it wipes what the reader wrote); a button on the dots' "Failed · tell Claude"
word (the dots say where the issue is, and the face says what to do).

Reverse if: admins tap a button and Claude does something other than what the
button says; then the words of that button change, or the line goes back to
the box.
