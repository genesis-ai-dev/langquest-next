# A page longer than the screen shows a small down arrow until the person scrolls

Date: 2026-12-02 · By: Caleb Koster · Status: accepted

Reason: on a page longer than the screen, nothing told a person that more was
below; the scroll bar is hidden on most pages (`Screen` in
`apps/mobile/src/ui/kit.tsx`). Caleb asked for a subtle down arrow that goes
away once the person scrolls down. Every `Screen` body has it, and the screens
with their own scroll view or list (Bible details, Study, a book's structure,
Divide it my way) add it with `useMoreBelow` and `MoreBelow`
(`apps/mobile/src/ui/MoreBelow.tsx`). `moreBelowModel.ts` says when it shows:
more than 48 points of the page are below the screen, and the page is scrolled
less than 24 points. Back at the top, it shows again. The arrow takes no
touches, so what it sits over still takes taps, and has no words and no help
entry, because it is not a control; screen readers skip it. With reduce motion
on, it comes and goes without a fade. The recording workspaces (Translate,
back translation) do not have it: their panes hold the record controls.
Reverse if: people tap the arrow and expect it to scroll, or it hides content
they need on a short phone.

Amended (2026-12-02, Caleb Koster): the arrow is a button. On an Android
tablet, a tap on the arrow went to the item under it, and Caleb asked that a
tap scroll the page down a bit. A tap now scrolls the page 80% of a screen
down (`nextStop` in `moreBelowModel.ts`), so the last lines stay in sight, and
never reaches what the arrow sits over. Its touch area is 48 points, wider
than the 32-point circle drawn. It has a help entry and a screen reader name
("Scroll down"). While hidden, it takes no touches and screen readers skip it.
