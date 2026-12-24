import type { NearbyRadio } from '@langquest-next/sync/nearby';
import type { nearbyRadioOver as RadioOver } from '../../../apps/mobile/src/nearby/nearbyLink.native';
import type { AirCounts, AirPhone } from '../room/air';
import { START, type RadiosOfRoom, type RoomClock } from '../room/world';
import type { Emulator, RadioCall } from './emulator';

/** The clock on the wall, from the room's own start: what a room runs on when its radios are real. */
export class WallClock implements RoomClock {
  readonly errors: unknown[] = [];
  private readonly from = performance.now();
  /** Whole milliseconds, as a phone's clock says them: a certificate with a fraction is malformed. */
  readonly now = (): number => Math.floor(START + performance.now() - this.from);
  readonly setTimeout = (fn: () => void, ms: number): unknown =>
    setTimeout(() => {
      try { fn(); } catch (e) { this.errors.push(e); }
    }, Math.min(2 ** 31 - 1, Math.max(0, ms || 0)));
  readonly clearTimeout = (handle: unknown): void => { clearTimeout(handle as NodeJS.Timeout); };
  readonly sleep = (ms: number): Promise<void> => new Promise((done) => { this.setTimeout(done, ms); });
  readonly runFor = (ms: number): Promise<void> => this.sleep(ms);
}

/** A room's radios on emulators, each phone's the app's own adapter over the app's own Kotlin. */
export class EmulatorRadios implements RadiosOfRoom {
  readonly counts: AirCounts = { pipes: 0, pipeFails: 0, joinsAsked: 0, joinFails: 0, linksUp: 0, linksDied: 0, bytes: { bluetooth: 0, wifi: 0 } };
  readonly shelf = { delete: (uri: string) => { this.phones.get(uri.slice(0, uri.indexOf('/')))?.drop(uri); return true; } };

  constructor(private readonly phones: ReadonlyMap<string, Emulator>, private readonly over: typeof RadioOver, private readonly vanish: (id: string) => void) {}

  radio({ id }: AirPhone): NearbyRadio {
    const phone = this.phones.get(id)!;
    phone.onCall((c) => { this.count(c); });
    return this.over(phone.binding());
  }

  shelved(id: string, hash: string): string { return `${id}/${hash}`; }
  leave(id: string): void { this.vanish(id); }

  private count({ cmd, code }: RadioCall): void {
    const { counts } = this;
    if (cmd === 'openPipe') counts.pipes += 1;
    if (cmd === 'openPipe' && code) counts.pipeFails += 1;
    if (cmd === 'join') counts.joinsAsked += 1;
    if (cmd === 'join' && code) counts.joinFails += 1;
    if ((cmd === 'join' || cmd === 'openPipe') && !code) counts.linksUp += 1;
  }
}
