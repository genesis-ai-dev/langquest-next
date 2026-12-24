import type { Random } from '@langquest-next/sync/src/testing';

/**
 * What the room simulator takes from real phones (docs/fleet-simulation.md, Rooms). Each number says where it comes from:
 * `field`, the sessions Share nearby's own records hold up to 2026-12-24 (docs/nearby-stability-plan.md, section 1), or
 * `guess`, where no record says. A guess that decides a result is varied before the result is believed.
 */
export interface FieldModel {
  /** How often each phone hears another in range, for one second of listening. guess: phones met in 4 to 20 s (field `maxMeetMs`). */
  hearsAndroid: number;
  /** An iPhone stops and starts its advert at each new response, about every 2 s, so it is heard less. guess. */
  hearsIphone: number;
  /** A Bluetooth connection: the middle of its time, ms. field: a session a busy phone turned away took 2.0 to 2.3 s in all. */
  pipeMs: number;
  /** One try in this many never answers, and the phone waits `pipeTimeoutMs` for it, up to `pipeTries` tries. field: `pipeFails` in 1 room of 4. */
  pipeFails: number;
  pipeTimeoutMs: number;
  pipeTries: number;
  /** Bluetooth's bytes a second and its round trip. field: about 14 to 17 KB/s at the 90th percentile. */
  bluetooth: { bytesPerSecond: number; latencyMs: number };
  /** A phone's direct Wi-Fi, and what every link in one room shares. field: 810 MB in 719 files to an iPhone in 128 s. */
  wifi: { bytesPerSecond: number; latencyMs: number; roomBytesPerSecond: number };
  /** An Android makes its group, and another joins it: middles, ms. field: links between Androids up in 3.1 / 4.1 / 10.5 s (p10, p50, p90). */
  groupMs: number;
  joinMs: number;
  /** Of an Android's joins, those that never come up. field: about one in thirty. */
  joinFails: number;
  /** An iPhone's join once its person said yes, and those that fail then. field: 8.8 / 9.5 / 26 s, `JOIN_FAILED` and `JOIN_TIMEOUT`. */
  iphoneJoinMs: number;
  iphoneJoinFails: number;
  /** Apple's direct Wi-Fi between two iPhones. guess, from the module's own waits. */
  awdlMs: number;
  awdlFails: number;
  /** The middle of how long a Wi-Fi link lasts with nobody moving off, ms, and how long each side takes to notice it went. guess / the radios' own 30 s. */
  linkLastsMs: number;
  noticeMs: number;
}

export const FIELD: FieldModel = {
  hearsAndroid: 0.5, hearsIphone: 0.3,
  pipeMs: 900, pipeFails: 0.03, pipeTimeoutMs: 15_000, pipeTries: 3,
  bluetooth: { bytesPerSecond: 16_000, latencyMs: 90 },
  wifi: { bytesPerSecond: 9_000_000, latencyMs: 8, roomBytesPerSecond: 25_000_000 },
  groupMs: 1_300, joinMs: 1_500, joinFails: 0.03,
  iphoneJoinMs: 3_500, iphoneJoinFails: 0.15,
  awdlMs: 2_500, awdlFails: 0.08,
  linkLastsMs: 60 * 60_000, noticeMs: 30_000
};

/** What kind of phone it is: what each file and document costs it, whatever their size. */
export interface PhoneModel {
  os: 'android' | 'iphone';
  /** Taking one file, from its last byte to the next one asked for, ms. field, 2026-12-24: 460 and 700 on two Androids, 50 on an iPhone. */
  fileMs: number;
  /** Checking and keeping a document, ms for each KB. field: 113 documents of 6.5 MB in 88 s, 49 of 3 MB in 174 s. */
  docMsPerKb: number;
  /** How long the app takes to work out what its kept passages need of documents that came (`needsSettled`: 10 to 30 s allowed). */
  settleMs: number;
  /** 0 to 1; below a half, the switch's sessions are limited (`openFilesOf`). */
  battery: number;
}

export const PHONES = {
  android: { os: 'android', fileMs: 460, docMsPerKb: 13, settleMs: 12_000, battery: 0.8 },
  slowAndroid: { os: 'android', fileMs: 700, docMsPerKb: 40, settleMs: 20_000, battery: 0.45 },
  iphone: { os: 'iphone', fileMs: 50, docMsPerKb: 4, settleMs: 4_000, battery: 0.65 }
} satisfies Record<string, PhoneModel>;

/** How a person with a phone in their hand behaves. guess, from what the two three-phone tests' taps show. */
export interface PersonModel {
  /** From a card showing to its button pressed, ms. */
  cardMs: [number, number];
  /** From iOS asking to join a phone's Wi-Fi to the answer, ms. */
  joinMs: [number, number];
  /** One question in this many is missed or refused. */
  joinMissed: number;
  /** With nothing arriving and no reason on screen this long, they turn sharing off and on again. Infinity: a patient person. */
  patienceMs: [number, number];
}

export const PERSON: PersonModel = { cardMs: [5_000, 30_000], joinMs: [2_000, 8_000], joinMissed: 0.05, patienceMs: [90_000, 240_000] };

/** A time around `middle`, long to the right as radios are: half to four times it, mostly near it. */
export function around(random: Random, middle: number, spread = 0.45): number {
  const u = Math.max(1e-9, random());
  const v = random();
  const normal = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return middle * Math.exp(Math.max(-1.5, Math.min(3, normal)) * spread);
}

export const between = (random: Random, [lo, hi]: [number, number]): number => lo + random() * (hi - lo);
