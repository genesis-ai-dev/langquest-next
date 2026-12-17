# The app icon shows the bell's number

Date: 2026-12-16 · By: Caleb Koster · Status: accepted

Reason: people expect a number on an app's icon for what waits for them, as
in most apps (Caleb, 2026-12-16). The number is the bell's: what is new
since this person last looked at the Inbox
([2026-12-03-the-bell-counts-what-is-new-since-the-inbox-was-seen](./2026-12-03-the-bell-counts-what-is-new-since-the-inbox-was-seen.md)).
Only the phone knows that number, because the seen ids stay on it. So:

1. While the app is open on an iPhone, it puts the bell's number on the icon
   (`apps/mobile/src/notifications/useAppIconBadge.ios.ts`), once the number
   has stayed the same for 1.5 seconds, and again each time the app comes
   back. It tells the server the same number, kept beside the phone's push
   token (`push_tokens.badge`, `set_push_badge`).
2. Each alert to that phone carries the server's number plus one
   (`next_push_badge`, `server/pushDelivery.ts`), so the icon goes up while
   the app is closed. Opening the app sets the true number again.
3. With notifications off on the phone, the icon has no number, and turning
   them off or signing out takes it away.

The icon follows the bell of the organization and language that are open;
an alert from another organization adds one until the app opens. An alert
sent again after a failure can add one too many until the app opens.
Android phones show their own mark for the alerts they hold, so the app
sets no number there: Android's call for it also clears every alert from
the phone's list at 0, and most Android 13+ home screens ignore it. A
disguised Android phone gets no alerts, so it gets no mark either.

Reverse if: people say the icon's number differs from the bell after they
open the app, or Android people ask for the bell's number on their icon.
