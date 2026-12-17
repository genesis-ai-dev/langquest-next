# Enter sends a dashboard message to Claude; Shift+Enter starts a new line

Date: 2026-12-15 · By: Caleb Koster · Status: accepted

Reason: Caleb asked that the Enter key send what he types to Claude, and
Shift+Enter put a new line, as in chat apps. Until then Enter only started a
new line and the admin had to reach for the button. It holds for every box
on the ops dashboard that talks to Claude (the `.tell` boxes: Ask Claude,
Send to Claude, Tell Claude what to do), and for no other box: a note, a
roadmap item, an edited suggestion and a reply to a YouTube comment keep
Enter as a new line, because nothing in them goes to Claude. Enter does what
the box's own button does (`apps/admin/src/pageAsk.ts` `tellSendOf`), so the
same checks run: an empty box says what to write, and a box that is sending
sends nothing more. An Enter that picks a word in a keyboard of characters
(Chinese, Japanese, Korean; `isComposing`, key code 229) stays the
keyboard's, so an admin who types such a language does not send half a
word. Alt+Enter is left alone.
Reverse if: admins send messages before they finish them, more often than
they ask for a quicker send.
