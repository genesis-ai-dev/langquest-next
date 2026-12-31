import { FIELD, PERSON, PHONES, type PhoneModel } from './field';
import type { WorldOptions } from './world';

/** The rooms to run (docs/fleet-simulation.md, Rooms). */
export interface RoomScenario {
  summary: string;
  defaults: Record<string, number>;
  world(knobs: Record<string, number>, seed: number): Omit<WorldOptions, 'onSession'>;
}

/** Knobs every room takes: what a phone costs a file, a document and a settling, as a share of the field's (100), and Bluetooth's KB a second. */
const COSTS = { fileCost: 100, docCost: 100, settle: 100, nobodyHas: 1438, bluetoothKb: FIELD.bluetooth.bytesPerSecond / 1000 };
/** And what the app itself does with a team, 0 for not at all: a turn's length, how long a busy teammate is waited for, how often a phone in a session looks up, and how often one with all it asked for looks for more to ask, and the most recordings two phones move over Bluetooth, KB. */
const RULES = { turnS: 180, busyWaitMin: 10, lookUpS: 45, lookAgainS: 10, fileSlowKb: 100, waitAgainS: 4, yieldS: 25, shortKb: 300 };
const ruled = (k: Record<string, number>): Pick<WorldOptions, 'field' | 'room' | 'session'> => ({
  field: { ...FIELD, bluetooth: { ...FIELD.bluetooth, bytesPerSecond: k.bluetoothKb * 1000 } },
  session: { turnMs: k.turnS * 1000, lookAgainMs: k.lookAgainS * 1000, fileSlowest: Math.max(1, k.fileSlowKb * 1000), shortFilesBytes: k.shortKb * 1000 }, room: { tunables: { busyWaitMs: k.busyWaitMin * 60_000, waitAgainMs: k.waitAgainS * 1000, yieldMs: k.yieldS * 1000, lookUp: { onMs: 6_000, everyMs: k.lookUpS * 1000 } } }
});
const costed = (k: Record<string, number>, m: PhoneModel): PhoneModel => ({ ...m, fileMs: (m.fileMs * k.fileCost) / 100, docMsPerKb: (m.docMsPerKb * k.docCost) / 100, settleMs: (m.settleMs * k.settle) / 100 });

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
const MB = 1_000_000;

/**
 * The three phones of 2026-12-24 (docs/nearby-stability-plan.md, section 1): a carrier's Android, a new Android let in
 * offline, and an iPhone, with a book's guide files spread over them as they were. It must come out as that evening did,
 * about 50 minutes with dozens of busy answers, before anything else here is believed. `wantsAtMin`: when the iPhone's
 * owner asked for the carrier's part. Its records say only that it was between 16 and 27 minutes in, during a session with
 * a phone that held all of it, and that it came at 46.
 */
const fieldTest: RoomScenario = {
  summary: 'the three-phone test of 2026-12-24, as the records have it',
  defaults: { patient: 0, limitMin: 180, wantsAtMin: 20, ...COSTS, ...RULES },
  world: (k, seed) => {
    // Only the iPhone's, both's, and only the carrier's: counts and bytes from the records.
    const only = { iphone: 1107, both: 253, carrier: 719 };
    const files = [...range(0, only.iphone).map(() => 1.213 * MB), ...range(0, only.both).map(() => 0.733 * MB), ...range(0, only.carrier).map(() => 1.127 * MB)];
    const perDoc = 18;
    const docOf = (i: number) => Math.floor(i / perDoc);
    const both = only.iphone + only.both;
    const person = k.patient ? { ...PERSON, patienceMs: [Infinity, Infinity] as [number, number] } : PERSON;
    return {
      ...ruled(k), seed, files, filesPerDoc: perDoc, docKb: 60, docsNobodyHas: k.nobodyHas, recordingBytes: 0.9 * MB, limitMs: k.limitMin * 60_000,
      phones: [
        { id: 'carrier', model: costed(k, PHONES.slowAndroid), person, files: range(only.iphone, files.length), docs: range(docOf(only.iphone), docOf(files.length - 1) + 1), records: 12, sharesAtMs: [16.4 * 60_000, 17.3 * 60_000, 28 * 60_000] },
        { id: 'new', model: costed(k, PHONES.android), person, files: range(only.iphone, only.iphone + 25), docs: [docOf(only.iphone), docOf(only.iphone) + 1], records: 8 },
        { id: 'iphone', model: costed(k, PHONES.iphone), person, files: range(0, both), docs: range(0, docOf(both) + 1), records: 10, sharesAtMs: [68_000, 28 * 60_000, 32 * 60_000],
          ...(k.wantsAtMin > 0 ? { wantsLater: { files: range(both, files.length), atMs: k.wantsAtMin * 60_000 } } : {}) }
      ]
    };
  }
};

/** A team's phones: every third an iPhone or as many as asked, and every other Android a slower one. */
function team(k: Record<string, number>) {
  let androids = 0;
  return range(0, k.phones).map((i) => {
    const iphone = i >= k.phones - k.iphones;
    const model = iphone ? PHONES.iphone : androids++ % 2 === 0 ? PHONES.android : PHONES.slowAndroid;
    return { id: `${iphone ? 'iphone' : 'android'}${i + 1}`, model: { ...costed(k, model), battery: k.battery / 100 } };
  });
}

/** One phone went online and brings a book to its team: its recordings, its guides and their audio. */
const book: RoomScenario = {
  summary: 'one phone hands a whole book to its team',
  defaults: { phones: 5, iphones: 1, files: 1100, fileKb: 1200, records: 5, battery: 80, leavesAtS: 0, patient: 0, limitMin: 480, ...COSTS, ...RULES },
  world: (k, seed) => {
    const files = range(0, k.files).map(() => k.fileKb * 1000);
    const person = k.patient ? { ...PERSON, patienceMs: [Infinity, Infinity] as [number, number] } : PERSON;
    return {
      ...ruled(k), ...(k.leavesAtS > 0 ? { oneLeavesAtMs: k.leavesAtS * 1000 } : {}), seed, files, filesPerDoc: 18, docKb: 60, docsNobodyHas: k.nobodyHas, recordingBytes: 0.6 * MB, limitMs: k.limitMin * 60_000,
      phones: team(k).map((p, i) => ({ ...p, person, files: i === 0 ? range(0, k.files) : [], docs: i === 0 ? range(0, Math.ceil(k.files / 18)) : [], records: k.records, comesAtMs: i * 4_000 }))
    };
  }
};

/** A day's work: everyone has the guides, and each recorded passages the others lack. */
const day: RoomScenario = {
  summary: "a team shares the day's recordings, everyone having the guides",
  defaults: { phones: 5, iphones: 1, records: 30, recordingKb: 600, battery: 80, patient: 0, limitMin: 240, ...COSTS, ...RULES },
  world: (k, seed) => {
    const person = k.patient ? { ...PERSON, patienceMs: [Infinity, Infinity] as [number, number] } : PERSON;
    return {
      ...ruled(k), seed, files: range(0, 200).map(() => 1.2 * MB), filesPerDoc: 18, docKb: 60, docsNobodyHas: k.nobodyHas, recordingBytes: k.recordingKb * 1000, limitMs: k.limitMin * 60_000,
      phones: team(k).map((p, i) => ({ ...p, person, files: range(0, 200), docs: range(0, 12), records: k.records, comesAtMs: i * 4_000 }))
    };
  }
};

/**
 * Carl's test of 2026-12-29: two Androids and an iPhone, up to date with each other over Bluetooth, and only then does the
 * first Android ask for a book that the iPhone downloaded before they left the internet. It never came: that phone had not
 * said what it held, and nothing made the two meet again. `wantsAtMin`: when the book is asked for.
 */
const laterBook: RoomScenario = {
  summary: 'a book on one phone is asked for on another, the two up to date with each other',
  defaults: { files: 87, fileKb: 1200, records: 1, wantsAtMin: 5, patient: 0, limitMin: 60, ...COSTS, ...RULES },
  world: (k, seed) => {
    const files = range(0, k.files).map(() => k.fileKb * 1000);
    const docs = range(0, Math.ceil(k.files / 18));
    const person = k.patient ? { ...PERSON, patienceMs: [Infinity, Infinity] as [number, number] } : PERSON;
    const later = (atMs: number) => ({ wantsLater: { files: range(0, k.files), atMs } });
    return {
      ...ruled(k), seed, files, filesPerDoc: 18, docKb: 60, docsNobodyHas: k.nobodyHas, recordingBytes: 0.1 * MB, limitMs: k.limitMin * 60_000,
      phones: [
        { id: 'asks', model: costed(k, PHONES.android), person, files: [], docs, records: k.records, ...later(k.wantsAtMin * 60_000) },
        // Never asks for it, so it lacks nothing.
        { id: 'other', model: costed(k, PHONES.slowAndroid), person, files: [], docs, records: k.records, comesAtMs: 4_000, ...later(Infinity) },
        { id: 'iphone', model: costed(k, PHONES.iphone), person, files: range(0, k.files), docs, records: k.records, comesAtMs: 8_000 }
      ]
    };
  }
};

export const ROOMS: Record<string, RoomScenario> = { fieldTest, book, day, laterBook };
