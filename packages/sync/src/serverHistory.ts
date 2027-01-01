import type { AnyEvent } from '@langquest-next/core';
import type { EventStore, LocalEvent, Transport } from './types';

/**
 * When the server received a pulled event (ms, `events.received_at`), for the events of a transport that says so. Kept
 * beside the event and not in it: it is the server's word on one copy, no part of what was signed, stored or compared.
 */
export const receivedAt = new WeakMap<AnyEvent, number>();

/**
 * Did the server go back to a backup: is the event at a reader's cursor, `there`, gone, or received at another time
 * than the reader kept (`mark`, null when it kept none)? Only for a cursor past 0: no event is numbered 0.
 */
export function wentBack(mark: number | null, there: AnyEvent | undefined): boolean {
  if (!there) return true;
  const at = receivedAt.get(there);
  return mark !== null && at !== undefined && Number.isFinite(at) && at !== mark;
}

/**
 * Rows a stream's numbers give in order were received in order, but for a push that began before the one ahead of it
 * and waited for the stream's lock: at most 0.6 s apart in 900,000 events (2026-12-31). No database is put back to a
 * backup in this time.
 */
const RECEIVED_SLACK_MS = 5_000;

/**
 * Is the server's stream still the one this device read up to its cursor (LAN-755)? A database put back to a backup
 * gives the numbers after the backup out a second time, so "what is past my cursor" skips the first new events, and
 * what it lost is never sent again. The number and the id of the event at the cursor do not tell the two apart: a
 * phone that sends its lost events again can put them back at the same numbers, with other work lost between them.
 * When the server received it does, since no event is ever changed or received twice. So each pull reads the event at
 * the cursor again, and compares that time with the one kept here.
 */
export class ServerHistory {
  constructor(private readonly host: { store: EventStore; transport: Transport; orgId: string; streamId: string }) {}

  key(): string {
    return `received:${this.host.orgId}/${this.host.streamId}`;
  }

  /** '1' from a push the server took until a pull reached the server's newest: what was sent is not read back yet. */
  sentKey(): string {
    return `sentUnread:${this.host.orgId}/${this.host.streamId}`;
  }

  /**
   * The events `mine` names that this device holds as sent with a number past `from`, up to `upTo`, and that the server
   * does not hold there (`held`): waiting to be sent again. A phone that went offline between its push and its pull
   * has a cursor from before the backup, where nothing looks wrong.
   */
  async lostIn(from: number, upTo: number, held: ReadonlySet<string>, mine: (e: AnyEvent) => boolean): Promise<LocalEvent[]> {
    const out: LocalEvent[] = [];
    // In one read: two rows can have one number here (a teammate's lost event, and the one that took its number), so a page could end between them.
    for (const { event } of await this.host.store.confirmedAfter(this.host.orgId, this.host.streamId, from, Number.MAX_SAFE_INTEGER)) {
      if (event.serverSeq! > upTo || held.has(event.id) || !mine(event)) continue;
      const { serverSeq: _, ...rest } = event;
      out.push({ event: rest as AnyEvent, status: 'pending' });
    }
    return out;
  }

  /** What a commit that moves the cursor to this event writes: when the server received that event. */
  mark(event: AnyEvent | undefined): Record<string, string> {
    const at = event && receivedAt.get(event);
    return at === undefined ? {} : { [this.key()]: `${event!.serverSeq}:${at}` };
  }

  /** When the server received the event at this cursor, or null when that was never read (an older build, a cursor a snapshot set). */
  async markAt(cursor: number): Promise<number | null> {
    const [seq, ms] = ((await this.host.store.meta(this.key())) ?? '').split(':').map(Number);
    return seq === cursor && ms !== undefined && Number.isFinite(ms) ? ms : null;
  }

  /**
   * The last event both hold: everything the server received after `mark` came after the backup was put back, and
   * everything before it was there already, so a search by halves finds it. Undefined when there is none, or `mark` is not known.
   */
  async lastShared(cursor: number, mark: number | null): Promise<AnyEvent | undefined> {
    let shared: AnyEvent | undefined;
    if (mark === null) return shared;
    for (let below = 0, above = cursor + 1; above - below > 1;) {
      const seq = Math.floor((below + above) / 2);
      const [there] = await this.host.transport.pull(this.host.orgId, this.host.streamId, seq - 1, 1);
      if (there?.serverSeq === seq && (receivedAt.get(there) ?? Infinity) <= mark + RECEIVED_SLACK_MS) {
        shared = there;
        below = seq;
      } else above = seq;
    }
    return shared;
  }
}
