import '../src/nearby/nearbyWords';
import { DOWNLOAD_SHOWN_MS, downloadPartsOf, downloadStateOf, partsComplete, partsTotal, serverDownloadNow, type ServerDownload } from '../src/sync/bookDownloadModel';
import { groupLook, groupOffline, offlineLook } from '../src/sync/offlineModel';
import type { KeptOffline } from '../src/sync/offlineText';
import { materialSum } from './materialSum';

// A book's download as one thing to watch, which ends with a result (docs/book-download-plan.md, Carl, 2026-12-01). Why:
// a newcomer let in offline tapped Download on Matthew and read "Waiting for a teammate's phone · 0 of 2 passages8" for good, with
// nothing to say whether anything was moving, what could never come, or whether it had worked.

const NONE = { here: 0, total: 0 };
/** A passage's counts: its study files a guide's unless `studyBy` says otherwise. */
const kept = (over: Partial<KeptOffline>): KeptOffline => {
  const u = {
    reason: 'chosen' as const, audio: 4, here: 1, toFetch: 3, bytesToFetch: 0, notSent: 0, ready: false, studyHere: 2, studyTotal: 3, studyUnknown: false,
    refHere: 0, refTotal: 1, refUnknown: false, textHere: 0, textTotal: 0, textUnknown: false, ...over
  };
  return { ...u, studyBy: over.studyBy ?? { guides: { here: u.studyHere, total: u.studyTotal }, helps: NONE, videos: NONE } };
};
const types = (over: Partial<Record<string, { here: number; total: number }>>) => ({
  'bible-text': NONE, 'bible-audio': NONE, guides: NONE, helps: NONE, videos: NONE, ...over
});

const server = (over: Partial<ServerDownload> = {}): ServerDownload => ({
  orgId: 'org', languageId: 'L', what: 'Matthew', unitIds: ['MAT.1'], added: ['MAT.1'], phase: 'moving', at: 0, ...over
});

describe("a book's download from the server", () => {
  it('ends done once every file that can come is here, whatever brought it', () => {
    expect(serverDownloadNow(server(), 10, { complete: true, online: true })).toMatchObject({ phase: 'done', at: 10 });
    // Offline too: what came last may have come from a teammate's phone.
    expect(serverDownloadNow(server({ phase: 'dropped' }), 10, { complete: true, online: false })).toMatchObject({ phase: 'done' });
  });

  it('says the connection dropped when it goes before then, and goes on when it comes back', () => {
    const dropped = serverDownloadNow(server(), 10, { complete: false, online: false });
    expect(dropped).toMatchObject({ phase: 'dropped', at: 10 });
    expect(serverDownloadNow(dropped!, 20, { complete: false, online: true })).toMatchObject({ phase: 'moving', at: 20 });
    // Nothing changed: the same download, so nothing redraws.
    const moving = server();
    expect(serverDownloadNow(moving, 30, { complete: false, online: true })).toBe(moving);
  });

  it('shows its result a while, then goes', () => {
    const done = server({ phase: 'done', at: 0 });
    expect(serverDownloadNow(done, DOWNLOAD_SHOWN_MS - 1, { complete: true, online: true })).toBe(done);
    expect(serverDownloadNow(done, DOWNLOAD_SHOWN_MS, { complete: true, online: true })).toBeNull();
  });
});

describe("what a download's sheet offers, by phase", () => {
  it('under way it can be hidden or stopped; ended it closes, and continues where the person can help', () => {
    expect(downloadStateOf('moving')).toMatchObject({ running: true, buttons: ['hide', 'stop'] });
    expect(downloadStateOf('waiting')).toMatchObject({ running: true, buttons: ['hide', 'stop'] });
    expect(downloadStateOf('done')).toMatchObject({ running: false, tone: 'done', buttons: ['done'] });
    // Bringing the phones together, or freeing room, the person can do now.
    expect(downloadStateOf('gone').buttons).toEqual(['continue', 'done']);
    expect(downloadStateOf('noRoom').buttons).toEqual(['continue', 'done']);
    // The rest comes by itself: from another teammate or online, or once connected again.
    expect(downloadStateOf('partial').buttons).toEqual(['done']);
    expect(downloadStateOf('dropped')).toMatchObject({ tone: 'amber', buttons: ['done'] });
  });
});

describe("a download's parts", () => {
  it('counts each kind of file, and what cannot come, from each passage', () => {
    const counted = new Map([
      ['MAT.1', kept({})],
      ['MAT.2', kept({ audio: 2, here: 2, toFetch: 0, studyHere: 1, studyTotal: 1, refHere: 1, refTotal: 1, studyRefused: 2, refUnavailable: 1 })]
    ]);
    const parts = downloadPartsOf(['MAT.1', 'MAT.2'], counted, materialSum(counted));
    expect(parts).toEqual({
      recordings: { here: 3, total: 6 }, types: types({ guides: { here: 3, total: 4 }, 'bible-audio': { here: 1, total: 2 } }), cannot: 3, notUploaded: 0, ready: 0, count: 2
    });
    expect(parts !== 'checking' && partsTotal(parts)).toEqual({ here: 7, total: 12 });
    expect(partsComplete(parts)).toBe(false);
  });

  // Carl, 2026-12-16: the sheet that runs showed three parts of its own ("Study pictures and audio" held a guide's
  // files, the key words' recordings and the films), where the sheet that asked showed the team's recordings and five
  // types; and Bible text, which that sheet sized, was not counted at all.
  it("counts by the types of the sheet that asked: a Bible's text and audio, guides, notes and dictionaries, videos", () => {
    const counted = new Map([
      ['MAT.1', kept({
        textHere: 1, textTotal: 2, textUnavailable: 1, refHere: 2, refTotal: 3, studyHere: 3, studyTotal: 6,
        studyBy: { guides: { here: 1, total: 2 }, helps: { here: 2, total: 3 }, videos: { here: 0, total: 1 } }
      })],
      ['MAT.2', kept({ textHere: 2, textTotal: 2, studyBy: { guides: NONE, helps: { here: 1, total: 1 }, videos: NONE }, studyHere: 1, studyTotal: 1 })]
    ]);
    const parts = downloadPartsOf(['MAT.1', 'MAT.2'], counted, materialSum(counted));
    expect(parts !== 'checking' && parts.types).toEqual({
      'bible-text': { here: 3, total: 4 }, 'bible-audio': { here: 2, total: 4 }, guides: { here: 1, total: 2 }, helps: { here: 3, total: 4 }, videos: { here: 0, total: 1 }
    });
    // Bible Brain's text that cannot come now is named with the rest.
    expect(parts !== 'checking' && parts.cannot).toBe(1);
    expect(parts !== 'checking' && partsTotal(parts)).toEqual({ here: 11, total: 23 });
  });

  // Done means all that can come: a study file its source refused, or Bible Brain audio offline, is named, not missing.
  it('is complete once all that can come is here, what cannot come named apart', () => {
    const counted = new Map([['MAT.1', kept({ here: 4, studyHere: 3, refHere: 0, refTotal: 0, refUnavailable: 1, studyRefused: 1, ready: true })]]);
    const parts = downloadPartsOf(['MAT.1'], counted, materialSum(counted));
    expect(partsComplete(parts)).toBe(true);
    expect(parts !== 'checking' && parts.cannot).toBe(2);
  });

  // On the emulator, 2026-12-01: a book just kept counted 0 of 0 files, and its sheet said it was on this phone at once.
  it('is not done while a passage is not ready, though every file counted so far is here', () => {
    const counted = new Map([['MRK.1', kept({ audio: 0, here: 0, toFetch: 0, studyHere: 0, studyTotal: 0, refHere: 0, refTotal: 0, studyUnknown: true })]]);
    const parts = downloadPartsOf(['MRK.1'], counted, materialSum(counted));
    expect(parts !== 'checking' && partsTotal(parts)).toEqual({ here: 0, total: 0 });
    expect(partsComplete(parts)).toBe(false);
  });

  // The sheet counted recordings no device has uploaded among those to come, so it stopped at 37 of 40 while the book's bar was full.
  it('leaves out of the totals a recording its own device has not uploaded, and names it apart', () => {
    const counted = new Map([['MAT.1', kept({ audio: 5, here: 2, toFetch: 1, notSent: 2, studyHere: 0, studyTotal: 0, refTotal: 0 })]]);
    expect(downloadPartsOf(['MAT.1'], counted, materialSum(counted))).toMatchObject({ recordings: { here: 2, total: 3 }, notUploaded: 2, cannot: 0 });
  });

  // A book's one Bible text document counted for each of its 28 passages, and a key word's recording for each passage that uses it.
  it('counts a file that several passages share once', () => {
    const shared = { here: ['term'], toFetch: ['intro'], notSent: [] };
    const counted = new Map(['MAT.1', 'MAT.2', 'MAT.3'].map((id) => [id, kept({ audio: 4, here: 2, toFetch: 2, shared })]));
    const parts = downloadPartsOf([...counted.keys()], counted, () => ({ ...materialSum(new Map())([]), text: { here: 0, total: 1 } }));
    expect(parts).toMatchObject({ recordings: { here: 4, total: 8 }, types: { 'bible-text': { here: 0, total: 1 } } });
  });

  it('is still counting while a passage just kept is not counted', () => {
    expect(downloadPartsOf(['MAT.1'], new Map(), materialSum(new Map()))).toBe('checking');
    expect(partsComplete('checking')).toBe(false);
  });
});

describe("a book's line says why it waits, offline where Share nearby runs", () => {
  const ids = ['MAT.1', 'MAT.2'];
  const allChosen = groupOffline(ids, new Map(), new Set(ids));
  const off = { offline: true, downloading: false, cost: null, room: null, nearby: true };
  it('coming from a named teammate now, a teammate in range without them, or nobody', () => {
    expect(groupLook(allChosen, { ...off, wait: { t: 'coming', name: 'Sam' } })).toMatchObject({ title: "Coming from Sam's phone · 0 of 2 passages", tone: 'downloading' });
    expect(groupLook(allChosen, { ...off, wait: { t: 'near', name: 'Sam' } })).toMatchObject({ title: "Sam's phone is nearby but doesn't have these · 0 of 2 passages", tone: 'waiting' });
    expect(groupLook(allChosen, { ...off, wait: { t: 'unsaid', name: 'Sam' } })).toMatchObject({ title: "Sam's phone is nearby but hasn't said what it has yet · 0 of 2 passages", tone: 'waiting' });
    expect(groupLook(allChosen, { ...off, wait: { t: 'nobody' } })).toMatchObject({ title: 'Waiting for a teammate who has it, or a connection · 0 of 2 passages' });
    // Where the phone gives no reason (the web, a teammate in range who holds them), the line keeps its own words.
    expect(groupLook(allChosen, { ...off, wait: null })).toMatchObject({ title: "Waiting for a teammate's phone · 0 of 2 passages" });
  });
});

// Carl, 2026-12-01: a passage's own line says why it waits, as its book's does.
describe("a passage's line says why it waits, offline where Share nearby runs", () => {
  const off = { offline: true, downloading: false, nearby: true };
  const some = kept({ audio: 2, here: 1, studyHere: 0, studyTotal: 1, refHere: 0, refTotal: 0 });
  const none = kept({ audio: 0, here: 0, studyHere: 0, studyTotal: 0, refHere: 0, refTotal: 0 });
  it('with the files here of all, or alone while it has none to count', () => {
    expect(offlineLook(some, { ...off, wait: { t: 'coming', name: 'Sam' } }).label).toBe("1 of 3 files here · coming from Sam's phone");
    expect(offlineLook(some, { ...off, wait: { t: 'near', name: 'Sam' } }).label).toBe("1 of 3 files here · Sam's phone is nearby but doesn't have these");
    expect(offlineLook(some, { ...off, wait: { t: 'unsaid', name: 'Sam' } }).label).toBe("1 of 3 files here · Sam's phone is nearby but hasn't said what it has yet");
    expect(offlineLook(none, { ...off, wait: { t: 'unsaid', name: 'Sam' } }).label).toBe("Sam's phone is nearby but hasn't said what it has yet");
    expect(offlineLook(some, { ...off, wait: { t: 'nobody' } }).label).toBe('1 of 3 files here · waiting for a teammate who has it, or a connection');
    expect(offlineLook(none, { ...off, wait: { t: 'nobody' } }).label).toBe('Waiting for a teammate who has it, or a connection');
    expect(offlineLook(none, { ...off, wait: { t: 'coming', name: 'Sam' } }).label).toBe("Coming from Sam's phone");
    // No reason given (the web, a teammate in range who holds it): the line's own words.
    expect(offlineLook(some, { ...off, wait: null }).label).toBe("1 of 3 files here · a teammate's phone can bring the rest");
    // Online the reasons say nothing.
    expect(offlineLook(some, { ...off, offline: false, wait: { t: 'nobody' } }).label).toBe('Only 1 of 3 files on this device');
  });
});
