/**
 * How the room times its radios when sharing nearby is one switch (docs/nearby-sync-plan.md
 * 15.6 and 15.8, docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md): it scans all the
 * time for a while after it starts and after it hears someone new, as Share nearby does, so
 * teammates who gather meet at once; otherwise at "Up to date" it scans in bursts and pauses as
 * before; and when nobody has been heard for long, it scans more rarely, to save the battery.
 */
export interface NearbyCadence {
  /**
   * Scan all the time and never pause this long from the start, and from hearing a teammate not
   * heard within `sleepAfterMs`. The app starts a room when the switch is turned on, when the app
   * comes back to the front and when the phone goes offline, so each of those begins with this.
   * A phone heard by its advert alone never begins one: its tag turns with its salt.
   */
  meetupMs: number;
  /** No teammate heard this long, by its scan response, its advert alone or a session, counted from the start: the sleep timing. */
  sleepAfterMs: number;
  /** Otherwise: `levelScan` and `levelPause` as the room's own options say them, at "Up to date" only. */
  steady: { levelScan: { onMs: number; everyMs: number }; levelPause?: { onMs: number; everyMs: number } };
  /** The same, once nobody has been heard for `sleepAfterMs`. Anyone heard ends it at once. */
  sleep: { levelScan: { onMs: number; everyMs: number }; levelPause?: { onMs: number; everyMs: number } };
}

/** Which of a `NearbyCadence`'s timings a room is on. */
export type NearbyCadenceStep = 'meetup' | 'steady' | 'sleep';

/**
 * Where a room's timing stood when it stopped (`NearbyRoom.cadenceState`), for the next room to carry on from
 * (`start`'s `from`, 2026-11-30): when its meetup ends, when anyone was last heard, and each tag heard lately, by the
 * clock, so time between the two rooms counts as time with nobody heard.
 */
export interface NearbyCadenceState {
  meetupUntil: number;
  lastHeardAt: number;
  recent: readonly (readonly [string, number])[];
}

/**
 * Where a room's cadence stands (`NearbyCadence`): when its meetup ends, when anyone was last heard, and each tag heard
 * lately. The room passes the time; without a cadence it holds nothing but `lastHeardAt`, which a session moves on.
 */
export class NearbyCadenceClock {
  /** With `cadence`: the meetup goes on until this, anyone was last heard at `lastHeardAt`, and each tag heard within `sleepAfterMs` when. */
  private meetupUntil = 0;
  private lastHeardAt = 0;
  private readonly recentTags = new Map<string, number>();

  constructor(private readonly cadence: NearbyCadence | undefined) {}

  /** `NearbyRoom.start`: a meetup begins, or the timing carries on from `from`, by the clock. */
  begin(now: number, from?: NearbyCadenceState): void {
    this.recentTags.clear();
    const { cadence } = this;
    if (cadence && from) {
      this.meetupUntil = from.meetupUntil;
      this.lastHeardAt = Math.min(from.lastHeardAt, now);
      for (const [tag, at] of from.recent) if (now - at < cadence.sleepAfterMs) this.recentTags.set(tag, at);
    } else {
      this.meetupUntil = now + (cadence?.meetupMs ?? 0);
      this.lastHeardAt = now;
    }
  }

  /** The person asked to save from a teammate (`NearbyRoom.ask`): a meetup begins. */
  asked(now: number): void {
    if (!this.cadence) return;
    this.meetupUntil = Math.max(this.meetupUntil, now + this.cadence.meetupMs);
    this.lastHeardAt = now;
  }

  /** A session is a teammate heard, though scanning stops for it, so a long one does not end in the sleep timing. */
  inSession(now: number): void {
    this.lastHeardAt = now;
  }

  /** Heard until the session ended, though nothing scanned meanwhile, so hearing it again after a long one begins no meetup. */
  sessionEnded(tag: string, now: number): void {
    if (this.cadence) this.recentTags.set(tag, now);
  }

  /** Tags not heard within `sleepAfterMs` are forgotten. */
  forget(now: number): void {
    const { cadence } = this;
    if (cadence) for (const [tag, at] of this.recentTags) if (now - at >= cadence.sleepAfterMs) this.recentTags.delete(tag);
  }

  /**
   * With `cadence`, a teammate heard now: the room is kept from sleep, and a tag not heard within `sleepAfterMs` begins a
   * meetup. Null for a phone heard by its advert alone, whose tag turns with its salt, so it would begin one at every turn.
   */
  heardNow(tag: string | null, now: number): void {
    const { cadence } = this;
    if (!cadence) return;
    this.lastHeardAt = now;
    if (tag === null) return;
    const last = this.recentTags.get(tag);
    if (last === undefined || now - last >= cadence.sleepAfterMs) this.meetupUntil = Math.max(this.meetupUntil, now + cadence.meetupMs);
    this.recentTags.set(tag, now);
  }

  stepOf(cadence: NearbyCadence, now: number): NearbyCadenceStep {
    if (now < this.meetupUntil) return 'meetup';
    return now - this.lastHeardAt >= cadence.sleepAfterMs ? 'sleep' : 'steady';
  }

  /** Which timing the room is on now; null without a cadence. */
  step(now: number): NearbyCadenceStep | null {
    const { cadence } = this;
    return cadence ? this.stepOf(cadence, now) : null;
  }

  /** Where the timing stands, for a next room to carry on from; null without a cadence. */
  state(): NearbyCadenceState | null {
    if (!this.cadence) return null;
    return { meetupUntil: this.meetupUntil, lastHeardAt: this.lastHeardAt, recent: [...this.recentTags] };
  }
}
