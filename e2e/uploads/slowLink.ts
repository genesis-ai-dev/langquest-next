// A slow phone connection in front of the local server, for the upload tests (docs/testing.md,
// "Thousands of waiting recordings"). A phone or a Node client connects to these ports and its bytes
// go on to the real ones, late and slowly: one round trip of delay, and one bandwidth each way that
// everything on the connection shares, as on a phone. `cut` ends every connection and refuses new
// ones until `restore`, as when the signal goes in the middle of a file.
//
// The Android emulator reaches the server through `adb reverse`, which its own network speed and
// delay settings do not touch, so the slowness is made here.
import { createServer, connect, type Server, type Socket } from 'node:net';

export interface Link { name: string; roundTripMs: number; upKBps: number; downKBps: number }

/** Connections of translators in the field, in kilobytes a second. */
export const LINKS = {
  good: { name: 'good', roundTripMs: 80, upKBps: 1250, downKBps: 2500 },
  usual: { name: 'usual', roundTripMs: 300, upKBps: 375, downKBps: 750 },
  slow: { name: 'slow', roundTripMs: 600, upKBps: 64, downKBps: 128 },
  poor: { name: 'poor', roundTripMs: 1000, upKBps: 16, downKBps: 32 }
} as const satisfies Record<string, Link>;

/** Bytes a connection may have waiting before its sender is held back, as a phone's own send buffer does. */
const WAITING_BYTES = 128 * 1024;
/** Bytes sent at once, so that several files share the bandwidth in turns. */
const PIECE = 4 * 1024;

/** One direction of the bandwidth, shared by every connection. */
class Pipe {
  private busyUntil = 0;

  constructor(private readonly bytesPerMs: number) {}

  /** When the last of `bytes` has crossed. */
  carry(bytes: number): number {
    this.busyUntil = Math.max(Date.now(), this.busyUntil) + bytes / this.bytesPerMs;
    return this.busyUntil;
  }
}

export interface SlowLink {
  /** Bytes the phone sent and got, resent files included. */
  readonly bytes: { up: number; down: number };
  cut(): void;
  restore(): void;
  close(): Promise<void>;
}

/**
 * Where a port's bytes go. `answerMs`: how much later than the local server the real one answers. A
 * file of 30 KB and one of 300 KB both take a phone about 0.8 s (diag.records, 2026-12), so most of
 * a small file's time is the server's, which the local one does not take.
 */
export interface Behind { port: number; answerMs?: number }

/** Listen on each port of `ports` and pass its bytes on to the port it names. */
export async function slowLink(link: Link, ports: Record<number, Behind>, host = '127.0.0.1'): Promise<SlowLink> {
  const bytes = { up: 0, down: 0 };
  const pipes = { up: new Pipe(link.upKBps * 1.024), down: new Pipe(link.downKBps * 1.024) };
  const open = new Set<Socket>();
  let down = false;

  const pass = (from: Socket, to: Socket, way: 'up' | 'down', answerMs = 0) => {
    let waiting = 0;
    let last = Promise.resolve();
    const later = (at: number, run: () => void) => {
      const wait = new Promise<void>((r) => setTimeout(r, Math.max(0, at - Date.now())));
      last = Promise.all([last, wait]).then(run);
    };
    from.on('data', (data) => {
      bytes[way] += data.length;
      for (let at = 0; at < data.length; at += PIECE) {
        const piece = data.subarray(at, at + PIECE);
        waiting += piece.length;
        later(pipes[way].carry(piece.length) + link.roundTripMs / 2 + answerMs, () => {
          waiting -= piece.length;
          if (!to.destroyed) to.write(piece);
          if (waiting < WAITING_BYTES / 2 && from.isPaused()) from.resume();
        });
      }
      if (waiting > WAITING_BYTES) from.pause();
    });
    from.on('end', () => later(Date.now() + link.roundTripMs / 2 + answerMs, () => to.end()));
    from.on('error', () => to.destroy());
    from.on('close', () => { open.delete(from); if (from.errored) to.destroy(); });
  };

  const servers: Server[] = await Promise.all(Object.entries(ports).map(([listen, { port, answerMs }]) => new Promise<Server>((resolve, reject) => {
    const server = createServer({ pauseOnConnect: true, allowHalfOpen: true }, (phone) => {
      open.add(phone);
      phone.on('error', () => {});
      if (down) { phone.resetAndDestroy(); open.delete(phone); return; }
      // Connecting takes a round trip of its own.
      setTimeout(() => {
        if (phone.destroyed) return;
        const there = connect({ port, host: '127.0.0.1', allowHalfOpen: true });
        open.add(there);
        pass(phone, there, 'up');
        pass(there, phone, 'down', answerMs);
        phone.resume();
      }, link.roundTripMs);
    });
    server.once('error', reject);
    server.listen(Number(listen), host, () => resolve(server));
  })));

  const cut = () => { down = true; for (const s of open) s.resetAndDestroy(); open.clear(); };
  return {
    bytes,
    cut,
    restore: () => { down = false; },
    close: async () => { cut(); await Promise.all(servers.map((s) => new Promise((r) => { s.close(r); }))); }
  };
}
