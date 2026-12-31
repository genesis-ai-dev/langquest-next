# The ops dashboard keeps its sign-in for 7 days, at one address

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: a link to the dashboard still asked Caleb for the password and the
code after the open tabs began to share their sign-in (2026-12-24). He was
using a dashboard tab in the same window, so that tab was not asleep. A test
browser showed the same when the open tab was at `next.langquest.org` and the
link went to `app.langquest.org`; a tab opened before 2026-12-24 and never
loaded again would do it too. Which it was is not known. A new tab also
had to be answered by an open one, and none answers when the browser put it to
sleep or it was closed. Asked whether the sign-in may stay after the tabs
close, he chose 7 days.

Decided:
- **The session is kept in `localStorage`**, one for every tab, once a code
  was entered. A password without its code stays in its own tab.
- **It ends at Sign out, or 7 days after its last token ran out.** Each use
  renews the token, so that is 7 days without use (up to an hour more).
- **One address.** The dashboard's pages at `next.` send the reader to
  `app.` (`apps/web/worker/ops.ts`). The API does not, because a redirect
  drops the token.

What it costs: whoever uses the same browser within the 7 days can open the
dashboard, and closing it no longer signs out. The 7 days are held by the
page, not by Supabase Auth: a copy of the refresh token taken from the
computer works until someone signs out. The web app's own session is already kept this way at the
same address, with the same access.

Considered: until the browser closes (a session cookie as the mark; a new
sign-in after each quit); no change.
Reverse if: staff open the dashboard on computers they share.
