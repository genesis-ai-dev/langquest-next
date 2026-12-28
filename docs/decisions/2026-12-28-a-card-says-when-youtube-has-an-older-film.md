# A video's card says when YouTube has an older film, and links the newest

Date: 2026-12-28 · By: Caleb Koster · Status: accepted

Reason: Caleb opened a Swahili video from its card on the ops dashboard and
saw a highlight that cut off the check boxes. The film on YouTube was made on
30 October. The card was about a film made two months later, and linked the
old one with no word of its age. The card also said "Wait: Claude tries
again" after Claude had used its 3 tries, beside "Waits on you".

Caleb: "Fix the root of this whole messy chain of problems please".

Decided:

- **Each link to an older film says so** (`older` in
  `apps/admin/src/sources/videos.ts`): the day the film on YouTube was made,
  and a link to the newest film, which LangQuest keeps.
- **A card that waits on a person never says that Claude tries again**
  (`filmHeld` in `scripts/card-words.mjs`): it names what the person can press.

Considered: only the newest film's link. A person who answers a viewer's
comment needs the film that the viewer saw.

Reverse if: a new film goes to YouTube on the day it is made, so that no
older film stays there.
