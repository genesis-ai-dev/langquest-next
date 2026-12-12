# The ops dashboard runs beside the database, and asks again only for what can have changed

Date: 2026-12-11 · By: Carl Sauder · Status: accepted

Reason: Cloudflare ran `langquest-next-admin` in the data center nearest the
person, and the database is in Ohio. One load of the page is some seventy SQL
statements, each in a transaction of its own (begin, the time limit, the
statement, commit), so each is four trips to Ohio and back, six at a time.
From far away the page waited for trips, not for the database (`db.ts`
`withDiag` already ran them side by side for this reason). The person's
distance matters once a call; the database's matters four times a statement.
So its wrangler file places it in us-east-2 (`placement`), beside Supabase.

The page also made 27 calls a load, and all of them again every five minutes
for each open tab. Most could not have changed. Now: the parts whose source
moves by the hour or the day (`pageOps.ts` `SLOW_IDS`: the stores, Expo,
storage, capacity, expiry, the nightly tests, the Claude plan) stand for 15
minutes, in the page and in the Worker's memory; the five small reads are one
call; GitHub's pull requests are read once for the two parts that want them;
and the read each minute while Claude owes an answer asks for the user issues
alone, not for all sixteen database parts. Refresh still reads everything.

The app's Worker is not placed yet. It is the next candidate, for the same
reason, but it also answers what is cheap at the edge (the page's files, its
cached answers), so it waits until this one is seen to work.

Turned down: loading only the open page's parts. The Overview and the menu
count every part's lines (160, 254), so the rest would be read anyway.

Reverse if: the database moves (change the region with it), or an admin acts
on something 15 minutes old that a fresh read would have stopped; then take
that part off `SLOW_IDS`.
