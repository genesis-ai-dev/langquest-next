# The open tabs of the ops dashboard share one sign-in

Date: 2026-12-24 · By: Caleb Koster · Status: accepted

Reason: the dashboard kept its session in each tab's own `sessionStorage`
(decision 160's page), so each link to an issue, which opens a new tab, asked
for the password and the 6-digit code beside a tab that was signed in. Caleb
asked for that to stop. That closing the page signs out was worth keeping: no
sign-in stays behind on a computer other people use.

Decided:
- **A new tab asks the open ones** over a `BroadcastChannel`
  (`server/dashboardSession.ts`). Only a session with a code entered is
  handed on, and never over another account's.
- **The session stays in the open tabs only.** Closing the last one signs
  out, as before. Sign out in one tab signs out each.
- **One tab renews at a time** (a Web Lock), after it asks the others for a
  newer copy, since Supabase Auth ends a session whose spent refresh token
  comes back.
- `/timings-review` uses the same code, so its renewals reach the dashboard.

What it costs: a script on the same address can now ask an open dashboard tab
for its session. That address already keeps the web app's own session, with
the same access, in `localStorage`, so its scripts were trusted with this
before. A tab the browser put to sleep to save memory cannot answer, and the
new tab then asks for the sign-in.

Considered: `localStorage`, as the web app does (less code, and a sleeping tab
does not matter, but the sign-in stays after the browser closes); a cookie
(sends the refresh token to the server with each call).
Reverse if: sleeping tabs make people sign in often, which `localStorage`
would end; or the dashboard gets an address of its own.

Amended (2026-12-31, Caleb Koster): the session no longer ends with the last
tab; see [the dashboard keeps its sign-in for 7 days](./2026-12-31-the-dashboard-keeps-its-sign-in-for-7-days.md).
