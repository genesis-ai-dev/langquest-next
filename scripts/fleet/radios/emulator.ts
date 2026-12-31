import { execFile } from 'node:child_process';
import { connect, type Socket } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { NearbyBinding } from '../../../apps/mobile/src/nearby/nearbyLink.native';

/**
 * One emulator running the test app (`app/Main.kt`), as the app's own native module looks to JavaScript: the app's radio
 * adapter (`nearbyRadioOver`) runs over it unchanged. A file is made up on the phone, the same bytes for the same size on
 * every phone, so what arrives is checked by its real hash and then goes by the name the room knows it by.
 */

const ADB = join(process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk'), 'platform-tools/adb');
const run = promisify(execFile);
/** What each size's made-up file hashes to, as the phones answered. */
const hashOfSize = new Map<number, string>();

/** One call to a phone's radios: how long it took, and the code it failed with. */
export interface RadioCall { cmd: string; args: unknown[]; atMs: number; ms: number; code: string | null }

interface Waiting { done: (v: unknown) => void; failed: (e: Error) => void }

/** A failure as the native module gives it: its code is what the adapter reads. */
class NativeFailure extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

export class Emulator {
  private socket!: Socket;
  private buffer = '';
  private gone = false;
  private seq = 0;
  private readonly waiting = new Map<number, Waiting>();
  private readonly hears = new Map<string, Set<(body: never) => void>>();
  private readonly calls = new Set<(c: RadioCall) => void>();
  private readonly made = new Map<number, Promise<string>>();

  /** `port`: the emulator's console port, 5554 and up. `caps`: what its radios say they cannot do, to try another link. */
  constructor(readonly port: number, private readonly caps: Record<string, boolean> = {}) {}

  adb(...args: string[]): Promise<string> { return run(ADB, ['-s', `emulator-${this.port}`, ...args]).then((r) => r.stdout); }

  /** The test app, started again, and a line to it. */
  async open(): Promise<void> {
    await this.adb('shell', 'am', 'force-stop', 'test.nearbyradio');
    await this.adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
    await this.adb('shell', 'wm', 'dismiss-keyguard');
    await this.adb('shell', 'am', 'start', '-n', 'test.nearbyradio/.Main');
    await this.adb('forward', `tcp:${this.port + 2000}`, 'tcp:7070');
    // adb takes a connection before the app listens, and then drops it: ask until it answers.
    for (let tries = 0; ; tries++) {
      const socket = connect(this.port + 2000, '127.0.0.1');
      socket.setNoDelay(true);
      const up = await new Promise<boolean>((done) => {
        socket.once('error', () => { done(false); });
        socket.once('close', () => { done(false); });
        socket.once('data', () => { done(true); });
        socket.once('connect', () => socket.write('{"id":0,"cmd":"capabilities"}\n'));
      });
      if (up) { this.socket = socket; break; }
      if (tries > 60) throw new Error(`emulator ${this.port}: the test app never answered`);
      await new Promise((done) => { setTimeout(done, 250); });
    }
    this.socket.setEncoding('utf8');
    this.socket.on('data', (text: string) => { this.took(text); });
    this.socket.on('error', () => undefined);
    this.socket.on('close', () => {
      for (const w of this.waiting.values()) w.failed(new NativeFailure('STOPPED', 'the test app went'));
      this.waiting.clear();
      if (!this.gone) this.wentAlone?.();
    });
  }

  close(): void {
    this.gone = true;
    this.socket.destroy();
  }

  /** The phone goes, in the middle of whatever it does: LangQuest alone (`closed`), or all of it at once, as when its battery ends or it is carried off. */
  vanish(closed: boolean): Promise<string> {
    this.gone = true;
    this.waiting.clear();
    return this.adb(...(closed ? ['shell', 'am', 'force-stop', 'test.nearbyradio'] : ['emu', 'kill']));
  }

  /** Told when the test app ends by itself: what the room then shows is not the radios'. */
  wentAlone: (() => void) | null = null;

  /** Told of each call as it ends. */
  onCall(hear: (c: RadioCall) => void): void { this.calls.add(hear); }
  /** Told of what the radios say by themselves. */
  onEvent(name: string, hear: (body: never) => void): void { this.hears.set(name, (this.hears.get(name) ?? new Set()).add(hear)); }

  private took(text: string): void {
    if (this.gone) return;
    this.buffer += text;
    for (let end = this.buffer.indexOf('\n'); end >= 0; end = this.buffer.indexOf('\n')) {
      const said = JSON.parse(this.buffer.slice(0, end)) as { id?: number; ok?: unknown; err?: string; msg?: string; event?: string; body?: unknown };
      this.buffer = this.buffer.slice(end + 1);
      if (said.event) for (const hear of [...(this.hears.get(said.event) ?? [])]) hear(said.body as never);
      const w = said.id === undefined ? undefined : this.waiting.get(said.id);
      if (!w) continue;
      this.waiting.delete(said.id!);
      if (said.err) w.failed(new NativeFailure(said.err, said.msg ?? said.err));
      else w.done(said.ok);
    }
  }

  call(cmd: string, ...args: unknown[]): Promise<unknown> {
    // It says and hears nothing more: no goodbye may reach the others.
    if (this.gone) return new Promise(() => undefined);
    const id = ++this.seq;
    const from = performance.now();
    const over = (code: string | null) => { for (const hear of this.calls) hear({ cmd, args, atMs: from, ms: performance.now() - from, code }); };
    return new Promise((done, failed) => {
      this.waiting.set(id, { done: (v) => { over(null); done(v); }, failed: (e) => { over(e instanceof NativeFailure ? e.code : 'THROW'); failed(e); } });
      this.socket.write(`${JSON.stringify({ id, cmd, args: args.map((a) => (a instanceof Uint8Array ? Buffer.from(a).toString('base64') : a)) })}\n`);
    });
  }

  private make(size: number): Promise<string> {
    const made = this.made.get(size) ?? (this.call('makeFile', `size-${size}`, size) as Promise<string>);
    this.made.set(size, made);
    return made;
  }

  /** The files a room starts with, made before it does. */
  async prepare(sizes: Iterable<number>): Promise<void> {
    for (const size of new Set(sizes)) hashOfSize.set(size, await this.make(size));
  }

  /** The name a file has on the phone while it arrives, from where the room keeps it (`<phone>/<hash>...part`). */
  private static partOf(uri: string): string { return `part-${uri.slice(uri.indexOf('/') + 1)}`; }

  drop(uri: string): void { void this.call('deleteFile', Emulator.partOf(uri)).catch(() => undefined); }

  /** The module as the app's adapter takes it. */
  binding(): NearbyBinding {
    const bytes = (v: unknown) => (typeof v === 'string' ? new Uint8Array(Buffer.from(v, 'base64')) : null);
    const special: Record<string, (...args: never[]) => unknown> = {
      addListener: (name: string, hear: (body: never) => void) => {
        this.onEvent(name, hear);
        return { remove: () => { this.hears.get(name)?.delete(hear); } };
      },
      capabilities: async () => ({ ...(await this.call('capabilities') as object), ...this.caps }),
      receive: async (link: string) => bytes(await this.call('receive', link)),
      receiveOpening: async (link: string, size: number, deadlineMs: number) => bytes(await this.call('receiveOpening', link, size, deadlineMs)),
      sendFile: async (link: string, transfer: string, _uri: string, size: number) => {
        hashOfSize.set(size, await this.make(size));
        await this.call('sendFile', link, transfer, `size-${size}`);
      },
      receiveFile: async (link: string, transfer: string, uri: string, maxBytes: number, minFreeBytes: number) => {
        const got = await this.call('receiveFile', link, transfer, Emulator.partOf(uri), maxBytes, minFreeBytes) as { size: number; sha256: string };
        // Whole and unchanged: it is the file asked for, which the room knows by the hash in the name it gave.
        const whole = hashOfSize.get(got.size) === got.sha256;
        return whole ? { size: got.size, sha256: /\/([0-9a-f]{64})/.exec(uri)?.[1] ?? got.sha256 } : got;
      }
    };
    return new Proxy({}, { get: (_, name) => special[String(name)] ?? ((...args: unknown[]) => this.call(String(name), ...args)) }) as NearbyBinding;
  }
}
