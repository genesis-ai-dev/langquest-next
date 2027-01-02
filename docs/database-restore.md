# Bringing the database back from a backup

Kind: reference

Supabase backs up the database, and the ops dashboard's Storage part shows
when the newest backup was taken. **Nobody has put one back yet.** Until the
trial below has run, we do not know that a backup is whole or how long a
restore takes. Recordings are not in the database: they are in R2 with a
second copy at Backblaze (`docs/blobs.md`).

## The trial

It puts a backup into a new Supabase project, beside production. Production
stays up, and phones see nothing. A developer who may open the Supabase
dashboard and spend money there starts it: Supabase's API has no call that
does. The new project costs the same per hour as production's compute and
disk; the dashboard shows the price before it starts.

The new project holds everyone's work and accounts. Give nobody else access,
put its keys nowhere, and delete it the same day.

1. In the Supabase dashboard, open the production project, Database, Backups,
   Restore to new project. Choose the newest backup, read the price, and
   press Restore. Write down the time.
2. When the new project is ready, write down the time again. Then at once run
   this in **the new project's** SQL editor (look at the project's name
   first). Its scheduled jobs start by themselves and hold production's
   address and keys; this takes both away:

   ```sql
   delete from vault.secrets;
   select cron.unschedule(jobid) from cron.job;
   ```

3. In the new project, find the newest event, and take a time one hour before
   it as the cutoff (an event can be saved a moment after its time):

   ```sql
   select max(received_at) - interval '1 hour' as cutoff from public.events;
   ```

4. Run this in the new project and on production, with that cutoff in both.
   Claude can run the production one (`docs/production-reads.md`):

   ```sql
   select count(*) as events, count(distinct org_id) as organizations,
     count(distinct actor_id) as people,
     sum(hashtextextended(org_id || '/' || stream_id || '/' || server_seq || '/' || id, 0)::numeric) as print
   from public.events where received_at < '<cutoff>';
   ```

   Events are never changed or deleted, so all four numbers must be equal.
   `print` differs when one event is missing or has another number. It does
   not read what an event says, so also open a few events in the new project
   and see that `payload` is there.
5. Delete the new project.
6. Fill in the table.

| Date | Backup taken | Time to ready | Numbers equal | Who |
| --- | --- | --- | --- | --- |
| not run yet | | | | |

## After a real loss

- **Production still answers, and some rows are wrong or gone.** Restore into
  a new project as in the trial, and copy the missing rows from there into
  production. Do not put the whole backup back over production.
- **Production is gone.** Only then put the backup back in its place. The
  database does not answer until that ends; phones keep people's work and try
  again. Supabase does not bring back everything that is not in the database:
  check functions and their secrets, the Auth settings and the keys against
  `docs/environments.md`.

**Known gap: phones do not follow a database that went back in time.** A phone
asks only for events numbered above the last one it has (`pull_events`,
`docs/sync-protocol.md`), and a restored database gives out the numbers after
the backup a second time. So a phone that synced after the backup never gets
the new events with those numbers. Events sent after the backup stay on the
phones that hold them, marked as sent, and no phone sends them again. Raising
`stream_cursors.next_seq` alone is not a repair: the projection pass compares
it with the last event it read (`server/projectionWorker.ts`), so it would
fold every quiet language on each pass. Settle this before phones reach a
database that was put back in place.
