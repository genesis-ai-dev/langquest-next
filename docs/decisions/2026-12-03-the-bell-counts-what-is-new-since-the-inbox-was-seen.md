# The bell counts what is new since the Inbox was seen

Date: 2026-12-03 · By: Caleb Koster · Status: accepted

Reason: the number on the bell (My Work's and Me's header, and the Inbox
tab or sidebar entry) counted every unread update, open report and join
request, so it went down only as each row was opened or settled. People
look at the Inbox and expect the number to go away, as in most apps
(Caleb, 2026-12-03). The bell now counts only what is new since this person
last looked at the Inbox; each row keeps its own unread dot until it is
opened, and the Unread section is unchanged. When the Inbox is the screen
showing, `ctx.inbox.seeAll` stores the ids of everything in it as seen
(`apps/mobile/src/shell/useInbox.ts`, pure parts in `badgeModel.ts`): an
update by its id, a join request by its id, and a reported thing by its
key and latest report, so a new report on it counts again. To have ids,
the join request count now reads the requests' ids
(`server/invites.ts joinRequestIds`) in place of a head count. Lists that
read again "when the bell's count moves" now read again when `waiting`
moves: everything that still wants something, seen or not.

The seen ids are kept on the device (AsyncStorage
`inbox-seen:<actor>:<org>`, at most 2000), like which rows are read
(`inbox-read:`). So the bell works offline, but looking on one phone does
not clear another phone's bell. A person's own choices have no synced
place yet: the person stream has no pull path
(docs/streams-and-languages.md, section 8).

Reverse if: people with two devices say the bell comes back on the other
one; then keep the seen mark in the person stream once it has a pull path,
or as a server row beside the Inbox's notifications.

Amended (2026-12-10, Carl Sauder): the hook moved out of the shell to the account code; it is now `apps/mobile/src/account/useInbox.ts`, and its pure parts stay in `apps/mobile/src/shell/badgeModel.ts`. What it does is unchanged.

Amended (2026-12-10, Carl Sauder): the pure parts moved again, to
`apps/mobile/src/ui/badgeModel.ts`, beside the kit's other pure models, so
the features that count (the Inbox, join requests, moderation, My Work's
bell) no longer import the shell; this broke two folder cycles (decision
105). What it does is unchanged.
