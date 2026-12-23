// Nearby sync's words, which a phone loads at start: a book says files come from a teammate's phone in them.
import '../src/nearby/nearbyWords';
import { saysOffline } from '../src/sync/networkWake';
import { fillBanner, fits, groupButtonSize, groupLook,groupOffline, groupProgress, groupSpoken, keepAsk, keepAskAtOnce, keepConfirm, keepShownAfter, letGoWords, noRoomWords, offlineLook, referenceUnits, sectionTapOf, workKept } from '../src/sync/offlineModel';
import type { KeptOffline } from '../src/sync/offlineText';
import { materialSum } from './materialSum';
import { waitingHere } from '../src/sync/uploadsModel';

// Indicators say only what this device knows (decisions.md 166): no download offered
// offline, "On this device" only once counted, "Downloading" only while a file moves.
const kept = (o: Partial<KeptOffline>): KeptOffline => ({
  reason: 'chosen', audio: 3, here: 1, toFetch: 2, bytesToFetch: 0, notSent: 0, ready: false, studyHere: 0, studyTotal: 0,
  studyUnknown: false, refHere: 0, refTotal: 0, refUnknown: false, textHere: 0, textTotal: 0, textUnknown: false,
  studyBy: { guides: { here: o.studyHere ?? 0, total: o.studyTotal ?? 0 }, helps: { here: 0, total: 0 }, videos: { here: 0, total: 0 } }, ...o
});
const NOT_KEPT = kept({ reason: null, audio: 0, here: 0, toFetch: 0 });
const idle = { offline: false, downloading: false };

describe('the download line tells the truth', () => {
  it('offers a download only while the device is connected', () => {
    expect(offlineLook(NOT_KEPT, idle)).toMatchObject({ kind: 'none', label: 'Download for offline' });
    expect(offlineLook(NOT_KEPT, { offline: true, downloading: false })).toMatchObject({ kind: 'noConnection', label: 'Download needs a connection' });
  });

  it('says checking until the device has counted the passage', () => {
    expect(offlineLook('checking', idle)).toMatchObject({ kind: 'checking', label: 'Checking this device…' });
  });

  it('says on this device only when every file is here', () => {
    expect(offlineLook(kept({ ready: true, here: 3 }), { offline: true, downloading: false })).toMatchObject({ kind: 'ready', label: 'On this device' });
    expect(offlineLook(kept({}), { offline: true, downloading: false })).toMatchObject({ kind: 'partial', label: 'Only 1 of 3 files on this device' });
    // Kept, but its rows have not reached the device: not "on this device".
    expect(offlineLook(kept({ audio: 0, here: 0 }), idle)).toMatchObject({ kind: 'partial', label: 'Not on this device yet' });
  });

  it('says downloading only while a file of it is coming down', () => {
    expect(offlineLook(kept({}), idle)).toMatchObject({ kind: 'partial', label: 'Only 1 of 3 files on this device' });
    expect(offlineLook(kept({}), { offline: false, downloading: true })).toMatchObject({ kind: 'downloading', label: 'Downloading for offline · 1 of 3 files' });
    expect(offlineLook(kept({}), { offline: true, downloading: true }).kind).toBe('partial');
  });

  it('is still checking while a kept passage\'s study guide has not been looked up: its files cannot be called here', () => {
    // Its recordings are all here; the guide may bring files this device lacks.
    expect(offlineLook(kept({ here: 3, toFetch: 0, studyUnknown: true }), idle)).toEqual({ kind: 'checking', label: 'Checking this device…' });
    // Offline it cannot be looked up, so the passage is not all here: it does not check for ever.
    expect(offlineLook(kept({ here: 3, toFetch: 0, studyUnknown: true }), { offline: true, downloading: false })).toEqual({ kind: 'partial', label: 'Not on this device yet' });
    // Recordings still to come say so, guide looked up or not.
    expect(offlineLook(kept({ studyUnknown: true }), idle)).toMatchObject({ kind: 'partial', label: 'Only 1 of 3 files on this device' });
  });

  // Reference audio is counted with the rest of a passage's reference material (decision amended 2026-11-23).
  it("counts a kept passage's reference audio, and is still checking until the device has worked out what it wants", () => {
    expect(offlineLook(kept({ here: 3, toFetch: 0, refHere: 1, refTotal: 2 }), idle)).toMatchObject({ kind: 'partial', label: 'Only 4 of 5 files on this device' });
    expect(offlineLook(kept({ here: 3, toFetch: 0, refHere: 1, refTotal: 2 }), { offline: false, downloading: true })).toMatchObject({ kind: 'downloading', label: 'Downloading for offline · 4 of 5 files' });
    expect(offlineLook(kept({ here: 3, toFetch: 0, refUnknown: true }), idle)).toEqual({ kind: 'checking', label: 'Checking this device…' });
    expect(offlineLook(kept({ here: 3, toFetch: 0, refUnknown: true }), { offline: true, downloading: false })).toEqual({ kind: 'partial', label: 'Not on this device yet' });
  });

  // One kind of kept passage: a book's passages take their reference material along as one kept by its own button does (decision amended 2026-11-23).
  it("reference material comes with every kept passage: the person's own, and those chosen one by one or a book at a time", () => {
    expect([...referenceUnits({ scope: new Set(['mine']), keptUnits: new Set(['mine', 'one', 'book1']) })].sort()).toEqual(['book1', 'mine', 'one']);
    expect([...referenceUnits({ scope: new Set(), keptUnits: new Set() })]).toEqual([]);
  });
});

// LAN-316: a book's or a section's passages as one download, by the same rules as one passage's.
// docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md: where Share nearby can run, keeping a passage
// offline is a want any teammate's phone fills, so offline it is offered and says who brings it. A person let in offline
// could not ask for the team's recordings at all, and the Map called them not on this phone (Carl, 2026-11-25).
describe('offline where Share nearby can run, a teammate brings what is kept', () => {
  const nearby = { offline: true, downloading: false, nearby: true };
  it('offers keeping a passage, says a teammate\'s phone can bring it, and keeps saying "needs a connection" elsewhere', () => {
    expect(offlineLook(NOT_KEPT, nearby)).toMatchObject({ kind: 'none', label: "A teammate's phone can bring it" });
    expect(offlineLook(NOT_KEPT, { ...nearby, nearby: false })).toMatchObject({ kind: 'noConnection', label: 'Download needs a connection' });
    // Online, nothing changes.
    expect(offlineLook(NOT_KEPT, { ...nearby, offline: false })).toMatchObject({ kind: 'none', label: 'Download for offline' });
  });

  it('says a kept passage waits for a teammate, with how much is here', () => {
    expect(offlineLook(kept({}), nearby)).toMatchObject({ kind: 'partial', label: "1 of 3 files here · a teammate's phone can bring the rest" });
    expect(offlineLook(kept({ audio: 0, here: 0 }), nearby)).toMatchObject({ kind: 'partial', label: "Waiting for a teammate's phone" });
    expect(offlineLook(kept({ ready: true, here: 3 }), nearby)).toMatchObject({ kind: 'ready', label: 'On this device' });
    expect(offlineLook(kept({}), { ...nearby, nearby: false })).toMatchObject({ kind: 'partial', label: 'Only 1 of 3 files on this device' });
  });

  it('a book: offers Download offline under the same room rule, and says a teammate brings what is kept', () => {
    const MB = 1024 * 1024;
    const ids = ['GEN.1', 'GEN.2', 'GEN.3'];
    const none = groupOffline(ids, new Map(), new Set());
    const off = { offline: true, downloading: false, cost: { bytes: 20 * MB }, room: 100 * MB, nearby: true };
    expect(groupLook(none, off)).toMatchObject({ kind: 'none', tap: 'keep', size: '20 MB', blocked: null });
    // A book that would not fit is still not kept, offline as online (decision of 2026-11-20 on a book's download).
    expect(groupLook(none, { ...off, cost: { bytes: 300 * MB } })).toMatchObject({ kind: 'noRoom', tap: 'keep' });
    expect(groupLook(none, { ...off, nearby: false })).toMatchObject({ tap: null, blocked: 'Download needs a connection' });
    const allChosen = groupOffline(ids, new Map(), new Set(ids));
    expect(groupLook(allChosen, off)).toMatchObject({ title: "Waiting for a teammate's phone · 0 of 3 passages", tone: 'waiting', sub: "A teammate's phone can bring the rest." });
    expect(groupLook(allChosen, { ...off, nearby: false })).toMatchObject({ title: 'Connect to finish downloading · 0 of 3 passages', sub: 'Connect to finish before you travel.' });
  });

  // 2026-11-30, Carl's offline test: the book said "Waiting for a teammate's phone" while its files were coming, and the
  // same after they stopped, so nobody could tell which.
  it('a book whose files are coming from a teammate\'s phone now says so, and only offline where Share nearby runs', () => {
    const ids = ['GEN.1', 'GEN.2', 'GEN.3'];
    const allChosen = groupOffline(ids, new Map(), new Set(ids));
    const off = { offline: true, downloading: false, cost: null, room: null, nearby: true, teammateMoving: true };
    expect(groupLook(allChosen, off)).toMatchObject({ title: "Coming from a teammate's phone · 0 of 3 passages", tone: 'downloading', sub: "A teammate's phone can bring the rest." });
    expect(groupLook(allChosen, { ...off, teammateMoving: false })).toMatchObject({ title: "Waiting for a teammate's phone · 0 of 3 passages", tone: 'waiting' });
    expect(groupLook(allChosen, { ...off, nearby: false })).toMatchObject({ title: 'Connect to finish downloading · 0 of 3 passages' });
    // Online, the server's download says what it says.
    expect(groupLook(allChosen, { ...off, offline: false })).toMatchObject({ title: 'Waiting to download · 0 of 3 passages' });
  });
});

describe("a book's download line tells the truth", () => {
  const MB = 1024 * 1024;
  const ids = ['GEN.1', 'GEN.2', 'GEN.3'];
  const counted = (o: Record<string, KeptOffline>) => new Map(Object.entries(o));
  const online = { offline: false, downloading: false, cost: null, room: null };
  const none = groupOffline(ids, counted({}), new Set());
  const some = groupOffline(ids, counted({ 'GEN.1': kept({ reason: 'worked', ready: true }) }), new Set());
  const all = (o: Partial<KeptOffline>[]) => groupOffline(ids, counted(Object.fromEntries(ids.map((id, i) => [id, kept(o[i] ?? {})]))), new Set(ids));

  it('counts the passages from their own counts: what a tap would keep, and what the person chose', () => {
    expect(none).toEqual({ count: 3, ready: 0, toKeep: ids, chosen: [], checking: false, referenceMissing: 0, unsent: 0 });
    expect(some).toEqual({ count: 3, ready: 1, toKeep: ['GEN.2', 'GEN.3'], chosen: [], checking: false, referenceMissing: 0, unsent: 0 });
    expect(all([{ ready: true }, { reason: 'asked' }, {}])).toEqual({ count: 3, ready: 1, toKeep: [], chosen: ['GEN.1', 'GEN.3'], checking: false, referenceMissing: 0, unsent: 0 });
  });

  it('says checking until the device has counted anything', () => {
    expect(groupOffline(ids, null, new Set()).checking).toBe(true);
    expect(groupLook(groupOffline(ids, null, new Set()), online)).toMatchObject({ kind: 'checking', title: 'Checking this device…', sub: 'Recordings and reference material', tap: null });
  });

  // Carl, 2026-11-23: keeping one chapter made the line shrink to "Checking this device…" and grow back, and the chapters under it moved.
  it('counts a passage chosen a moment ago as kept and not here yet, rather than checking the whole book', () => {
    const justKept = groupOffline(ids, counted({}), new Set(['GEN.2']));
    expect(justKept).toEqual({ count: 3, ready: 0, toKeep: ['GEN.1', 'GEN.3'], chosen: ['GEN.2'], checking: false, referenceMissing: 0, unsent: 0 });
    expect(groupLook(justKept, { ...online, cost: { bytes: 2 * MB } })).toMatchObject({ kind: 'none', title: 'Waiting to download · 0 of 3 passages', tap: 'keep' });
    // The last one chosen: every passage is kept, none here yet, and the book can be removed again.
    expect(groupLook(groupOffline(ids, counted({}), new Set(ids)), online)).toMatchObject({ kind: 'partial', tap: 'letGo' });
  });

  // Carl, 2026-11-23: "0 of 97 passages ready on this device" sat under "9 of 97 passages" (recorded) in the book's header, and
  // "ready" said kept and here at once. The book's header says it now, in words, with a count only when some are here.
  // Carl, 2026-11-23: the line of words over a book's passages said little the header and the buttons did not, so it is
  // gone. What it carried that mattered is on the button, said at the tap, or in the header.
  it('puts the size on the button, says at the tap why a download cannot run, and names in the header what is missing', () => {
    expect(groupLook(none, { ...online, cost: { bytes: 240 * MB } })).toMatchObject({ tap: 'keep', size: '240 MB', blocked: null, note: null });
    expect(groupLook(none, { ...online, sizing: true })).toMatchObject({ tap: 'keep', size: null, blocked: null });
    expect(groupLook(none, { ...online, cost: { bytes: 0, files: 0, here: 6 } })).toMatchObject({ tap: 'keep', size: null });
    // What stops a download keeps its button where it is, dimmed, and a tap says why.
    expect(groupLook(groupOffline(ids, null, new Set()), online)).toMatchObject({ tap: null, blocked: 'Checking this device…' });
    expect(groupLook(none, { ...online, offline: true })).toMatchObject({ tap: null, blocked: 'Download needs a connection' });
    expect(groupLook(none, { ...online, filling: true })).toMatchObject({ tap: null, blocked: 'Downloading this language. Stay connected until this finishes.' });
    // Short of room a tap asks again, since room changes.
    expect(groupLook(none, { ...online, cost: { bytes: 900 * MB }, room: 300 * MB })).toMatchObject({
      tap: 'keep', size: '900 MB', blocked: 'Not enough room on this device. Its audio is 900 MB. This device has room for 300 MB.'
    });
    // Every passage kept: nothing to download, so nothing to size or block; what is missing follows where they stand.
    expect(groupLook(all([{ ready: true }, { ready: true }, { ready: true }]), online)).toMatchObject({ size: null, blocked: null, note: null });
    expect(groupLook(all([{ ready: true, notSent: 1 }, { ready: true, refUnavailable: 1 }, { ready: true }]), online).note).toBe('some recordings not uploaded yet');
    expect(groupLook(all([{ ready: true, refFull: 1 }, { ready: true }, { ready: true }]), online).note).toBe("some reference audio can't be downloaded");
  });

  // Carl, 2026-11-23: after Download the header still read "Not on this device", with nothing to say the book had been
  // asked for. Kept and not all here, it says whether its files are coming down, waiting, or need a connection, the rest
  // of the book kept or not.
  it('says a book kept and not all here is downloading, waiting or needs a connection, not that it is not here', () => {
    const allChosen = groupOffline(ids, counted({}), new Set(ids));
    expect(groupLook(allChosen, online)).toMatchObject({ title: 'Waiting to download · 0 of 3 passages', tone: 'waiting' });
    expect(groupLook(allChosen, { ...online, downloading: true })).toMatchObject({ title: 'Downloading for offline · 0 of 3 passages', tone: 'downloading' });
    expect(groupLook(allChosen, { ...online, offline: true })).toMatchObject({ title: 'Connect to finish downloading · 0 of 3 passages', tone: 'waiting' });
    // One passage kept and coming down, the rest not kept: the header says it is coming, and Download is offered for the rest.
    const oneChosen = groupOffline(ids, counted({}), new Set(['GEN.1']));
    expect(groupLook(oneChosen, { ...online, downloading: true, cost: { bytes: 2 * MB } })).toMatchObject({
      title: 'Downloading for offline · 0 of 3 passages', tone: 'downloading', tap: 'keep', size: '2 MB'
    });
    // Nothing kept, or all kept and here: no waiting.
    expect(groupLook(none, online)).toMatchObject({ title: 'Not on this device', tone: 'plain' });
    expect(groupLook(all([{ ready: true }, { ready: true }, { ready: true }]), online)).toMatchObject({ title: 'On this device', tone: 'ready' });
    // Some here and the rest not kept: nothing is waiting.
    expect(groupLook(some, online)).toMatchObject({ title: '1 of 3 on this device', tone: 'plain' });
  });

  // Carl, 2026-12-02: signed in again on a reinstalled phone, Matthew's header said "Downloading for offline" before he
  // had asked for anything. What came were the passages kept as his work, which come unasked: it says so, and counts those.
  it('says the passages coming unasked are the person’s own, and counts those', () => {
    const own = groupOffline(ids, counted({ 'GEN.1': kept({ reason: 'worked', ready: true }), 'GEN.2': kept({ reason: 'asked' }) }), new Set());
    expect(groupLook(own, { ...online, downloading: true })).toMatchObject({ title: 'Downloading your passages · 1 of 2 passages', tone: 'downloading', tap: 'keep' });
    expect(groupLook(own, online)).toMatchObject({ title: 'Waiting to download your passages · 1 of 2 passages', tone: 'waiting' });
    // Offline, why it waits comes first, as before.
    expect(groupLook(own, { ...online, offline: true }).title).toBe('Connect to finish downloading · 1 of 3 passages');
    // Once they are here, the header counts the book's passages on this device, as before.
    expect(groupLook(groupOffline(ids, counted({ 'GEN.1': kept({ reason: 'worked', ready: true }) }), new Set()), online).title).toBe('1 of 3 on this device');
    // A passage the person chose: the download is theirs, counted over the book.
    const chose = groupOffline(ids, counted({ 'GEN.1': kept({ reason: 'worked' }), 'GEN.2': kept({}) }), new Set(['GEN.2']));
    expect(groupLook(chose, { ...online, downloading: true }).title).toBe('Downloading for offline · 0 of 3 passages');
  });

  it('says where the passages stand as none, some or all, the same words a passage uses', () => {
    expect(groupLook(none, online).title).toBe('Not on this device');
    expect(groupLook(some, online).title).toBe('1 of 3 on this device');
    expect(groupLook(all([{ ready: true }, { ready: true }, { ready: true }]), online).title).toBe('On this device');
    // A book let go whose recordings have not been cleared for room yet: not here as far as the person is told, and
    // the line over the passages says what Download brings, with nothing to fetch for its recordings.
    expect(groupLook(none, { ...online, cost: { bytes: 0, files: 0, here: 6 } })).toMatchObject({ title: 'Not on this device', sub: 'Recordings and reference material' });
  });

  it('has a second line in every state, so the line never changes height as the passages change', () => {
    const looks = [
      groupLook(groupOffline(ids, null, new Set()), online),
      groupLook(none, online), groupLook(none, { ...online, sizing: true }), groupLook(none, { ...online, offline: true }),
      groupLook(none, { ...online, filling: true }), groupLook(none, { ...online, cost: { bytes: 9 * MB }, room: MB }),
      groupLook(some, { ...online, cost: { bytes: 0, files: 0 } }),
      groupLook(all([{ ready: true }, {}, {}]), online), groupLook(all([{ ready: true }, {}, {}]), { ...online, downloading: true }),
      groupLook(all([{ ready: true }, { ready: true }, { ready: true }]), online),
      groupLook(all([{ reason: 'asked', ready: true }, { reason: 'worked', ready: true }, { reason: 'worked', ready: true }]), online)
    ];
    for (const look of looks) {
      expect(look.title).not.toBe('');
      expect(look.sub).not.toBe('');
    }
  });

  it('offers the whole book with its reference material, and says how much its recordings are once worked out', () => {
    expect(groupLook(none, online)).toMatchObject({ kind: 'none', title: 'Not on this device', sub: 'Recordings and reference material', tap: 'keep' });
    // The size counts recordings only: reference material's size is not known before it comes, and the line says it comes too.
    expect(groupLook(none, { ...online, cost: { bytes: 240 * MB } }).sub).toBe('240 MB of recordings, plus reference material');
    // Nothing of theirs is on the server to fetch: it says so, rather than look like a download that never starts.
    expect(groupLook(none, { ...online, cost: { bytes: 0, files: 0 } }).sub).toBe('Reference material now, recordings as they are made.');
    // Files whose size the device does not know are not "no recordings".
    expect(groupLook(none, { ...online, cost: { bytes: 0, files: 4 } }).sub).toBe('Recordings and reference material');
    // Nothing to fetch because its files are here already (a book let go keeps them until room is needed): not "no
    // recordings", and not "already here" under "0 ready" either (Carl, 2026-11-23).
    expect(groupLook(none, { ...online, cost: { bytes: 0, files: 0, here: 6 } }).sub).toBe('Recordings and reference material');
    expect(groupLook(none, { ...online, cost: { bytes: 0, files: 0, here: 0 } }).sub).toBe('Reference material now, recordings as they are made.');
    expect(groupLook(none, online).help).toBe("Keeps every passage's recordings and reference material on this device, so they work without a connection.");
  });

  it('offers the download while the size is worked out, and says so: a tap asks again', () => {
    expect(groupLook(none, { ...online, sizing: true })).toMatchObject({ kind: 'none', sub: 'Working out the size…', tap: 'keep' });
    // Offline nothing is offered, so there is no size to wait for; and what is kept already needs none.
    expect(groupLook(none, { ...online, offline: true, sizing: true }).kind).toBe('noConnection');
    expect(groupLook(all([{ ready: true }, { ready: true }, { ready: true }]), { ...online, sizing: true }).kind).toBe('ready');
  });

  it('offers the rest when some are kept already, and says how far those are', () => {
    expect(groupLook(some, { ...online, cost: { bytes: 3 * MB } })).toMatchObject({
      kind: 'none', title: '1 of 3 on this device', sub: '3 MB of recordings, plus reference material', tap: 'keep'
    });
  });

  it('offers no download while the device is offline', () => {
    expect(groupLook(none, { ...online, offline: true })).toMatchObject({ kind: 'noConnection', title: 'Not on this device', sub: 'Download needs a connection', tap: null });
    expect(groupLook(some, { ...online, offline: true })).toMatchObject({ kind: 'noConnection', title: '1 of 3 on this device', tap: null });
  });

  it('offers no group while a first download still fills the language in: the device cannot tell whether it would fit', () => {
    expect(groupLook(none, { ...online, filling: true, cost: { bytes: 3 * MB } })).toMatchObject({ kind: 'checking', title: 'Not on this device', sub: 'Downloading this language. Stay connected until this finishes.', tap: null });
    // What is kept already still says where it stands, and can be let go.
    expect(groupLook(all([{ ready: true }, {}, {}]), { ...online, filling: true })).toMatchObject({ kind: 'partial', tap: 'letGo' });
  });

  it('offers no download that would leave no room for recording, and a tap asks again', () => {
    // Not offered: the line says why. The tap asks afresh, since room changes, and keeps them only if they fit by then.
    expect(groupLook(none, { ...online, cost: { bytes: 900 * MB }, room: 300 * MB })).toMatchObject({
      kind: 'noRoom', title: 'Not on this device', sub: 'Not enough room on this device. Its audio is 900 MB. This device has room for 300 MB.', tap: 'keep',
      help: 'Free up room on this device, or download fewer passages at a time.'
    });
    // It fits exactly, and a device that cannot say how much room it has (a browser) is not held back.
    expect(groupLook(none, { ...online, cost: { bytes: 300 * MB }, room: 300 * MB }).tap).toBe('keep');
    expect(groupLook(none, { ...online, cost: { bytes: 900 * MB }, room: null }).tap).toBe('keep');
    expect(fits(1, 0)).toBe(false);
    expect(fits(0, 0)).toBe(true);
    expect(noRoomWords(900 * MB, 300 * MB)).toBe('Not enough room on this device. Its audio is 900 MB. This device has room for 300 MB.');
  });

  it('says on this device only when every passage is, and downloading only while a file is coming down', () => {
    const ready = all([{ ready: true }, { ready: true }, { ready: true }]);
    expect(groupLook(ready, online)).toMatchObject({ kind: 'ready', title: 'On this device', sub: 'Their recordings and reference material work without a connection.' });
    // Reference audio that cannot come keeps no passage from being ready, and the line says so.
    const short = all([{ ready: true, refUnavailable: 2 }, { ready: true, refFull: 1 }, { ready: true }]);
    expect(short.referenceMissing).toBe(2);
    expect(groupLook(short, online)).toMatchObject({ kind: 'ready', sub: "Some reference audio can't be downloaded now. It plays with a connection." });
    // A recording its device has not sent keeps nothing from being ready, since no device can download it, and is said
    // first: nothing plays it anywhere until it is sent (decision 61, amended 2026-11-23).
    const unsent = all([{ ready: true, notSent: 1 }, { ready: true, refUnavailable: 1 }, { ready: true }]);
    expect(unsent).toMatchObject({ ready: 3, unsent: 1, referenceMissing: 1 });
    expect(groupLook(unsent, online)).toMatchObject({ kind: 'ready', sub: "Some recordings haven't been uploaded from the device that made them yet." });
    const part = all([{ ready: true }, {}, {}]);
    expect(groupLook(part, online)).toMatchObject({ kind: 'partial', title: 'Waiting to download · 1 of 3 passages', tone: 'waiting', sub: 'Some files are still to come.' });
    expect(groupLook(part, { ...online, downloading: true })).toMatchObject({ kind: 'downloading', title: 'Downloading for offline · 1 of 3 passages', tone: 'downloading', sub: 'Stay connected until this finishes.' });
    expect(groupLook(part, { ...online, offline: true, downloading: true })).toMatchObject({
      kind: 'partial', title: 'Connect to finish downloading · 1 of 3 passages', tone: 'waiting', sub: 'Connect to finish before you travel.'
    });
  });

  it('once every passage is kept, a tap lets go what the person chose, or says why none of it was a choice', () => {
    const chosen = all([{ ready: true }, {}, {}]);
    expect(groupLook(chosen, online)).toMatchObject({ tap: 'letGo', help: 'Lets this device remove their audio again when it needs room. Passages that are your work stay.' });
    expect(letGoWords(chosen)).toBe('No longer kept. Their audio may be removed to make room.');
    const mixed = all([{ reason: 'asked' }, { reason: 'worked' }, {}]);
    expect(groupLook(mixed, online).tap).toBe('letGo');
    expect(letGoWords(mixed)).toBe('No longer kept, except 2 passages that are your work.');
    expect(letGoWords(all([{ reason: 'asked' }, {}, {}]))).toBe('No longer kept, except 1 passage that is your work.');
    // A book only partly downloaded: those never kept are not "your work that stays" (Carl, 2026-11-23).
    const partly = groupOffline(ids, counted({ 'GEN.1': kept({ reason: 'worked', ready: true }), 'GEN.2': kept({}) }), new Set(['GEN.2']));
    expect(partly).toMatchObject({ toKeep: ['GEN.3'], chosen: ['GEN.2'] });
    expect(workKept(partly)).toBe(1);
    expect(letGoWords(partly)).toBe('No longer kept, except 1 passage that is your work.');
    expect(workKept(groupOffline(ids, counted({ 'GEN.2': kept({}) }), new Set(['GEN.2'])))).toBe(0);
    const work = all([{ reason: 'asked', ready: true }, { reason: 'worked', ready: true }, { reason: 'worked', ready: true }]);
    // Nothing to remove: its second line says why they are kept.
    expect(groupLook(work, online)).toMatchObject({ tap: 'why', sub: 'Kept because you were asked to work on these passages, or have worked on them.' });
  });

  // Carl, 2026-11-25: a book's download says how much data will come and asks to confirm or cancel before it starts.
  // Their reference material is the sheet's list, with a size and a switch for each type (docs/offline-content-plan.md section 2).
  it('asks before a book downloads, saying how much its recordings are and the room there is', () => {
    const cost = { bytes: 240 * MB, files: 120, here: 0, room: 3 * 1024 * MB };
    expect(keepAsk('Luke', 97, cost, false)).toEqual({
      title: 'Download Luke for offline?', size: '240 MB', what: "Your team's recordings for 97 passages",
      lines: ['This device has room for 3 GB.'],
      confirm: 'Download · 240 MB', bytes: 240 * MB, room: 3 * 1024 * MB, none: false,
      help: "Keeps every passage's recordings and reference material on this device, so they work without a connection."
    });
    expect(keepAsk('Luke', 1, cost, false).what).toBe("Your team's recordings for 1 passage");
    // A browser cannot say how much room it has: nothing is said of it.
    expect(keepAsk('Luke', 97, { ...cost, room: null }, false).lines).toEqual([]);
    // Offline where Share nearby runs, a teammate's phone brings them.
    expect(keepAsk('Luke', 97, cost, true)).toMatchObject({
      lines: expect.arrayContaining(["They come from teammates' phones when you meet, or from the internet once you're online."]),
      help: expect.stringMatching(/^Keeps every passage's recordings and reference material on this phone\./)
    });
  });

  // Carl, 2026-12-15: with every switch off and no recordings to fetch, "Download" downloaded nothing. The passages are
  // still kept, so their recordings come as they are made: the button says so, and no download follows.
  it('keeps the passages with no download where nothing would come now, else says what the download comes to', () => {
    const nothing = keepAsk('Genesis', 50, { bytes: 0, files: 0, here: 0, room: null }, false);
    expect(nothing.none).toBe(true);
    // Their recordings are on this device already: nothing of them comes either.
    expect(keepAsk('Genesis', 50, { bytes: 0, files: 0, here: 8, room: null }, false).none).toBe(true);
    // Not worked out: something may come.
    expect(keepAsk('Genesis', 50, { bytes: null, files: null, here: null, room: null }, false).none).toBe(false);
    const recordings = keepAsk('Genesis', 50, { bytes: 1.7 * MB, files: 8, here: 0, room: null }, false);
    expect(recordings.none).toBe(false);

    expect(keepConfirm(nothing, { bytes: 0, atLeast: false })).toEqual({ label: 'Keep for offline', download: false });
    // A part switched on whose size is not known, or a list still being worked out, may bring something.
    expect(keepConfirm(nothing, { bytes: 0, atLeast: true })).toEqual({ label: 'Download', download: true });
    expect(keepConfirm(nothing, null)).toEqual({ label: 'Download', download: true });
    expect(keepConfirm(nothing, { bytes: 2 * MB, atLeast: false })).toEqual({ label: 'Download · 2 MB', download: true });
    // Every switch off: the recordings alone.
    expect(keepConfirm(recordings, { bytes: 0, atLeast: false })).toEqual({ label: 'Download · 1.7 MB', download: true });
    expect(keepConfirm(recordings, { bytes: 2 * MB, atLeast: false })).toEqual({ label: 'Download · 3.7 MB', download: true });
  });

  // Carl, 2026-12-15: the book's Download said the team's recordings alone, and its sheet's Download added what the list
  // includes, so the two said one size only with every switch off.
  it("says on the book's button the size its sheet's Download says: the recordings and the list together", () => {
    const cost = { bytes: 1.7 * MB, files: 8, here: 0 };
    const look = groupLook(none, { ...online, cost });
    const ask = keepAsk('Genesis', 3, { ...cost, room: null }, false);
    for (const extra of [{ bytes: 0, atLeast: false }, { bytes: 2 * MB, atLeast: false }, { bytes: 2 * MB, atLeast: true }]) {
      expect(`Download · ${groupButtonSize(look, extra)}`).toBe(keepConfirm(ask, extra).label);
    }
    expect(groupButtonSize(look, { bytes: 2 * MB, atLeast: false })).toBe('3.7 MB');
    // No recordings to fetch: the list's size alone, and none where nothing would come.
    const noRecordings = groupLook(none, { ...online, cost: { bytes: 0, files: 0 } });
    expect(groupButtonSize(noRecordings, { bytes: 2 * MB, atLeast: false })).toBe('2 MB');
    expect(groupButtonSize(noRecordings, { bytes: 0, atLeast: false })).toBeNull();
    // A size the device could not work out counts as none, as the sheet counts it.
    expect(groupButtonSize(groupLook(none, online), { bytes: 2 * MB, atLeast: false })).toBe('2 MB');
    // Until both are worked out there is no size, rather than one that grows under a thumb.
    expect(groupButtonSize(look, null)).toBeNull();
    expect(groupButtonSize(groupLook(none, { ...online, sizing: true }), { bytes: 2 * MB, atLeast: false })).toBeNull();
    // Short of room, the button still says what the download comes to.
    expect(groupButtonSize(groupLook(none, { ...online, cost: { bytes: 900 * MB }, room: 300 * MB }), { bytes: 2 * MB, atLeast: false })).toBe('902 MB');
    // Nothing to download, or none offered: no size.
    expect(groupButtonSize(groupLook(all([{ ready: true }, { ready: true }, { ready: true }]), online), { bytes: 2 * MB, atLeast: false })).toBeNull();
    expect(groupButtonSize(groupLook(none, { ...online, offline: true }), { bytes: 2 * MB, atLeast: false })).toBeNull();
  });

  // Carl, 2026-12-02: while his own passages came down, a tap on Download took seconds to open the sheet, since it asked
  // the size and room again first. The size the button shows opens it at once; the fresh answer follows.
  it('opens the sheet at once from the size worked out before the tap, only where it is known and fits', () => {
    const cost = { bytes: 240 * MB, files: 120, here: 0, room: 3 * 1024 * MB };
    expect(keepAskAtOnce('Luke', 97, cost, false)).toEqual(keepAsk('Luke', 97, cost, false));
    // Not worked out yet, or worked out as not there to say: the tap asks first, as before.
    expect(keepAskAtOnce('Luke', 97, null, false)).toBeNull();
    expect(keepAskAtOnce('Luke', 97, { ...cost, bytes: null, files: null }, false)).toBeNull();
    // Short of room: the tap asks again, since room changes, and says why if it still does not fit.
    expect(keepAskAtOnce('Luke', 97, { ...cost, room: 100 * MB }, false)).toBeNull();
  });

  it('says the size asked again in the open sheet, closes it where it no longer fits, and never reopens it', () => {
    const before = keepAsk('Luke', 97, { bytes: 240 * MB, files: 120, here: 0, room: null }, false);
    const fresh = keepAsk('Luke', 97, { bytes: 238 * MB, files: 119, here: 1, room: null }, false);
    const open = { ask: before, open: true };
    expect(keepShownAfter(open, true, fresh)).toEqual({ ask: fresh, open: true });
    // No longer fits (a toast says why): the sheet closes, its words staying while it slides away.
    expect(keepShownAfter(open, true, null)).toEqual({ ask: before, open: false });
    // Kept or cancelled before the answer came: it stays closed.
    const closed = { ask: before, open: false };
    expect(keepShownAfter(closed, true, fresh)).toBe(closed);
    // Not opened at once: the fresh answer opens it, and where it does not fit nothing opens.
    expect(keepShownAfter(null, false, fresh)).toEqual({ ask: fresh, open: true });
    expect(keepShownAfter(null, false, null)).toBeNull();
  });

  // Carl, 2026-12-09: an outline section's round mark takes a book's flow, one tap where the book's card has two buttons.
  it('gives an outline section\'s one mark the tap a book\'s card leads with', () => {
    const none = { follow: false, teammate: false, download: false, letGo: false, why: false };
    expect(sectionTapOf(none)).toBeNull();
    // Some passages not kept: the download, which opens the size sheet, though some are kept and could be let go.
    expect(sectionTapOf({ ...none, download: true, letGo: true, why: true })).toBe('download');
    // Every passage kept: letting them go, as before.
    expect(sectionTapOf({ ...none, letGo: true, why: true })).toBe('letGo');
    // Offline, a teammate's phone in range that holds what the section lacks, before the download kept for later.
    expect(sectionTapOf({ ...none, teammate: true, download: true })).toBe('teammate');
    // A download under way opens its sheet again, whatever else could be done.
    expect(sectionTapOf({ follow: true, teammate: true, download: true, letGo: true, why: true })).toBe('follow');
    // Nothing to do but say why (the language still filling in, say).
    expect(sectionTapOf({ ...none, why: true })).toBe('why');
  });

  it('says why there is no size to say: not worked out, recordings here already, or none made yet', () => {
    const room = null;
    expect(keepAsk('Luke', 97, { bytes: null, files: null, here: null, room }, false)).toMatchObject({
      size: null, confirm: 'Download', lines: ["Their size couldn't be worked out now."]
    });
    // A book let go keeps its files until room is needed.
    expect(keepAsk('Luke', 97, { bytes: 0, files: 0, here: 6, room }, false).lines[0]).toBe("Their recordings are on this device already.");
    expect(keepAsk('Luke', 97, { bytes: 0, files: 0, here: 0, room }, false).lines[0]).toBe('None are recorded yet. Recordings come as they are made.');
    // Files whose size the server has not said: no size, and nothing claimed about them.
    expect(keepAsk('Luke', 97, { bytes: 0, files: 4, here: 0, room }, false)).toMatchObject({ size: null, lines: [] });
  });

  it("counts a book's download in files once it is asked for, from each passage's own counts", () => {
    const filesOf = (o: Partial<KeptOffline>[]) => {
      const g = all(o);
      const units = new Map(ids.map((id, i) => [id, kept(o[i] ?? {})]));
      return groupProgress(g, ids, units, materialSum(units));
    };
    // Recordings that can come, study files and reference audio: a recording not sent yet is not counted, so it can end.
    expect(filesOf([
      { here: 1, toFetch: 2, notSent: 1, studyHere: 3, studyTotal: 12, refHere: 0, refTotal: 2 },
      { ready: true, here: 3, toFetch: 0, studyHere: 12, studyTotal: 12 },
      { here: 0, toFetch: 4 }
    ])).toEqual({ here: 19, total: 36 });
    // Every passage here: the book is on this device, and the header says so.
    expect(filesOf([{ ready: true }, { ready: true }, { ready: true }])).toBeNull();
    // Kept, and they need no file at all: nothing to count.
    expect(filesOf([{ here: 0, toFetch: 0 }, { here: 0, toFetch: 0 }, { here: 0, toFetch: 0 }])).toBeNull();
    // From the tap until the passages just kept are counted, which can take seconds: checking, not a count that jumps.
    const justKept = counted({ 'GEN.1': kept({ ready: true, here: 3, toFetch: 0 }) });
    expect(groupProgress(groupOffline(ids, justKept, new Set(ids)), ids, justKept, materialSum(justKept))).toBe('checking');
    // While a download is offered its button is there instead, and before the device has counted there is nothing to say.
    expect(groupProgress(some, ids, counted({ 'GEN.1': kept({ reason: 'worked' }) }), materialSum(new Map()))).toBeNull();
    expect(groupProgress(groupOffline(ids, null, new Set()), ids, counted({}), materialSum(new Map()))).toBeNull();
  });

  // "Downloading for offline · 3 of 28" over "97 of 122 files": two answers to one question, on one screen.
  it('has its state in words alone too, for the header while the bar under it counts the files', () => {
    const allChosen = groupOffline(ids, counted({}), new Set(ids));
    expect(groupLook(allChosen, { ...online, downloading: true }).state).toBe('Downloading for offline');
    expect(groupLook(allChosen, online).state).toBe('Waiting to download');
    expect(groupLook(allChosen, { ...online, offline: true }).state).toBe('Connect to finish downloading');
    expect(groupLook(some, online).state).toBe('1 of 3 on this device');
  });

  it('is spoken as its two lines', () => {
    expect(groupSpoken(groupLook(some, { ...online, cost: { bytes: 3 * MB } }))).toBe('1 of 3 on this device. 3 MB of recordings, plus reference material');
    // A first line that ends a sentence takes no second stop.
    expect(groupSpoken(groupLook(groupOffline(ids, null, new Set()), online))).toBe('Checking this device… Recordings and reference material');
  });
});

describe('what the device knows of its network', () => {
  it('is offline only when the operating system says so', () => {
    expect(saysOffline({ isConnected: false })).toBe(true);
    expect(saysOffline({ isConnected: true, isInternetReachable: false })).toBe(true);
    expect(saysOffline({ isConnected: true, isInternetReachable: true })).toBe(false);
    // Not known yet is not offline.
    expect(saysOffline({})).toBe(false);
  });
});

describe('all uploaded means everywhere', () => {
  it("counts what waits in the organization's other languages too", () => {
    const none = { work: { passages: 0, teammates: 0, other: 0 }, orgWork: 0 };
    expect(waitingHere(none)).toEqual({ passages: 0, teammates: 0, other: 0 });
    expect(waitingHere(none, [{ work: { passages: 2, teammates: 0, other: 1 } }])).toEqual({ passages: 2, teammates: 0, other: 1 });
  });
});

describe('fillBanner (LAN-253)', () => {
  it('shows the fill while it runs', () => {
    expect(fillBanner({ filled: 3, total: 12 }, null, 'L1')).toEqual({ filled: 3, total: 12, done: false });
  });
  it('keeps the finished fill in place once this screen has shown it, so the list under it does not move', () => {
    expect(fillBanner(null, { languageId: 'L1', total: 12 }, 'L1')).toEqual({ filled: 12, total: 12, done: true });
  });
  it('shows nothing for a fill this screen never showed, or one of another language', () => {
    expect(fillBanner(null, null, 'L1')).toBeNull();
    expect(fillBanner(null, { languageId: 'L1', total: 12 }, 'L2')).toBeNull();
    expect(fillBanner({ filled: 0, total: 0 }, null, 'L1')).toBeNull();
  });
});
