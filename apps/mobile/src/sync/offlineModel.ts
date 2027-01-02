// What a passage's download button and line say, from what this device knows (decisions.md 166). Pure.
import { t } from '../i18n';
import { formatBytes, formatNumber, wholeSentences } from '../i18n/format';
import { downloadPartsOf, partsTotal, type WaitReason } from './bookDownloadModel';
import type { KeptOffline, Material } from './offlineText';

/**
 * Where a passage's audio stands on this device, as its download button and
 * line say it (decisions.md 61, 166). Each says only what the device knows:
 * "On this device" once its own count says every file is here, "Downloading"
 * only while a file of it is coming down, and no download offered while the
 * device is offline, except where Share nearby can run (`nearby`): there
 * keeping a passage is a want any teammate's phone fills, so it is offered
 * and says a teammate's phone brings it
 * (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md).
 */
export type OfflineLook = { kind: 'checking' | 'none' | 'noConnection' | 'downloading' | 'partial' | 'ready'; label: string };

/**
 * Why a passage kept offline still waits, in its own line's words (docs/book-download-plan.md, section 4, Carl,
 * 2026-12-01): as a book's line says it, with the passage's files here of all, or alone while it has none to count.
 * Null where the phone gives no reason, and the line keeps its own words.
 */
function passageWaitWords(wait: WaitReason | null | undefined, counts: { here: number; count: number } | null): string | null {
  if (!wait) return null;
  switch (wait.t) {
    case 'coming': return counts ? t('nearby.wait.passageComing', { ...counts, name: wait.name }) : t('nearby.wait.passageComingNone', { name: wait.name });
    case 'near': return counts ? t('nearby.wait.passageNear', { ...counts, name: wait.name }) : t('nearby.wait.passageNearNone', { name: wait.name });
    case 'unsaid': return counts ? t('nearby.wait.passageUnsaid', { ...counts, name: wait.name }) : t('nearby.wait.passageUnsaidNone', { name: wait.name });
    case 'nobody': return counts ? t('nearby.wait.passageNobody', counts) : t('nearby.wait.passageNobodyNone');
  }
}

export function offlineLook(u: KeptOffline | 'checking', o: { offline: boolean; downloading: boolean; nearby?: boolean; wait?: WaitReason | null }): OfflineLook {
  if (u === 'checking') return { kind: 'checking', label: t('offline.summary.checking') };
  const fromTeammate = o.offline && o.nearby === true;
  if (!u.reason) {
    if (!o.offline) return { kind: 'none', label: t('offline.download') };
    return fromTeammate ? { kind: 'none', label: t('offline.teammateCanBring') } : { kind: 'noConnection', label: t('offline.needsConnection') };
  }
  if (u.ready) return { kind: 'ready', label: t('offline.onDevice') };
  // Its recordings are here, and its study guide or its reference audio has not been worked out yet: the device
  // cannot say its files are here. Online that is a moment's checking; offline what it needs may not be on this
  // device to work it out, so it is not here yet.
  if ((u.studyUnknown || u.refUnknown || u.textUnknown) && u.toFetch === 0) {
    return o.offline ? { kind: 'partial', label: t('offline.notHere.title') } : { kind: 'checking', label: t('offline.summary.checking') };
  }
  const here = u.here + u.studyHere + u.refHere + u.textHere;
  const total = u.audio + u.studyTotal + u.refTotal + u.textTotal;
  // Kept, but its rows have not reached this device yet (decisions.md 147); offline where nearby runs, a teammate brings them.
  if (total === 0) return { kind: 'partial', label: fromTeammate ? passageWaitWords(o.wait, null) ?? t('offline.passage.waitingTeammate') : t('offline.notHere.title') };
  if (o.downloading && !o.offline) return { kind: 'downloading', label: joined(t('offline.downloading'), t('offline.group.progressFiles', { here, count: total })) };
  const counts = { here, count: total };
  return { kind: 'partial', label: fromTeammate ? passageWaitWords(o.wait, counts) ?? t('offline.passage.teammateBringsRest', counts) : t('offline.passage.onlySomeHere', counts) };
}

/**
 * The passages whose reference material comes along (study guide files,
 * reference audio): every passage kept on this device, the person's own
 * (asked of them or worked on) and those chosen, one by one or a book at a
 * time (docs/decisions/2026-11-20-a-book-has-its-own-download-button.md,
 * amended 2026-11-23).
 */
export function referenceUnits(blobs: { scope: ReadonlySet<string>; keptUnits: ReadonlySet<string> }): Set<string> {
  return new Set([...blobs.scope, ...blobs.keptUnits]);
}

/**
 * A book's or an outline section's passages taken as one download
 * (docs/decisions/2026-11-20-a-book-has-its-own-download-button.md, LAN-316).
 * The choice is still each passage's own (decisions.md 61): this is those
 * passages counted together, from the same counts their own buttons read.
 */
interface GroupOffline {
  /** Passages in the group. */
  count: number;
  /** Kept, with every file here. */
  ready: number;
  /** Not kept: what a tap keeps. */
  toKeep: string[];
  /** Kept because the person chose them: what a tap lets go once every passage is kept. */
  chosen: string[];
  /** The device has not counted what it keeps yet. */
  checking: boolean;
  /** Kept passages with reference audio that cannot come: no room kept for it, or not downloadable now. */
  referenceMissing: number;
  /** Kept passages with a recording the phone that made it has not sent yet: no device can download it (decisions.md 61). */
  unsent: number;
}

export function groupOffline(unitIds: readonly string[], counted: ReadonlyMap<string, KeptOffline> | null, keptUnits: ReadonlySet<string>): GroupOffline {
  const g: GroupOffline = { count: unitIds.length, ready: 0, toKeep: [], chosen: [], checking: !counted, referenceMissing: 0, unsent: 0 };
  for (const unitId of unitIds) {
    const u = counted?.get(unitId);
    if (!u?.reason) {
      // Chosen a moment ago, and the count has not caught up with it yet: kept, and not here yet. Calling the whole
      // group "checking" until then made its line shrink to one line and grow back under a thumb on every tap.
      if (keptUnits.has(unitId)) g.chosen.push(unitId);
      else g.toKeep.push(unitId);
      continue;
    }
    if (u.ready) g.ready += 1;
    if (u.reason === 'chosen') g.chosen.push(unitId);
    if (u.refFull || u.refUnavailable) g.referenceMissing += 1;
    if (u.notSent) g.unsent += 1;
  }
  return g;
}

/** What a tap on a group's button does: keep the passages not kept, let go those the person chose, or only say why they are kept. */
type GroupTap = 'keep' | 'letGo' | 'why';

export interface GroupLook {
  /** `noRoom`: the passages not kept would not fit on this device. */
  kind: OfflineLook['kind'] | 'noRoom';
  /**
   * Where the passages stand on this device, in words, with a count only when some of them are here: on a book,
   * under how many are recorded in its header, so the book's counts are in one place (Carl, 2026-11-23).
   */
  title: string;
  /**
   * `title` with no count of the passages, for the header while the bar over them counts the files (`groupProgress`):
   * "Downloading for offline · 3 of 28" over "97 of 122 files" read as two answers to one question.
   */
  state: string;
  /**
   * How `title` is coloured: all here (green), kept and not all here yet with nothing coming down (amber), a file
   * coming down now, or none of that.
   */
  tone: 'ready' | 'waiting' | 'downloading' | 'plain';
  /**
   * What a download would bring, or what is in the way: spoken with `title` on an outline section's round mark. A
   * book's screen shows no line of words over its passages, only the buttons (Carl, 2026-11-23): the size is on the
   * Download button (`size`), what stops it is said when it is tapped (`blocked`), and what it lacks is in its header
   * (`note`).
   */
  sub: string;
  /**
   * What the passages on this device still lack, said after `title` in a book's header: a recording not sent yet
   * from the phone that made it, or reference audio that cannot be downloaded (decision 61, amended 2026-11-23).
   */
  note: string | null;
  /** How much the recordings a download would bring are: null until worked out, or with none to fetch. */
  size: string | null;
  /**
   * The same as a number, 0 where there are none to fetch or the device could not work it out (as the sheet counts it):
   * null where no download is offered, or while it is worked out. A book's button adds its list to it (`groupButtonSize`).
   */
  bytes: number | null;
  /**
   * Why a download cannot run now: the button stays where it is, dimmed, and a tap says this (short of room, a tap
   * asks again, since room changes). Null where it can run, or where no download is offered.
   */
  blocked: string | null;
  /** What help mode says of it, and what a tap that only explains says; empty where a tap does nothing. */
  help: string;
  tap: GroupTap | null;
}

/**
 * What a group's download line says, by the rules of a passage's
 * (decisions.md 166): nothing offered offline, "on this device" only once
 * every passage's own count says so, "downloading" only while a file of one
 * is coming down. Before anything is kept it says how much audio its
 * recordings are (`cost`; null where it could not be worked out); their
 * reference material is the sheet's list, with a size for each type
 * (study/ContentRows.tsx).
 * A download that would leave no room for recording (`room`, null where the
 * device cannot say) does not run: its button is dimmed, and a tap asks again.
 * `sizing`: the size is still being worked out; the button is there already,
 * since a tap asks again. `filling`: a first download is still bringing the
 * language in (decisions.md 147), so the device does not know every passage's
 * files and could not tell whether they fit: the button is dimmed until it
 * ends, and a tap says why. `teammateMoving`: offline where Share nearby runs, a session with a
 * teammate's phone is bringing files now, so passages waiting for them say they are coming, not
 * that they wait (2026-11-30: the book said "Waiting" while its files came, and after they stopped).
 */
export function groupLook(
  g: GroupOffline,
  o: {
    offline: boolean; downloading: boolean; cost: { bytes: number; files?: number; here?: number } | null; room: number | null; sizing?: boolean; filling?: boolean; nearby?: boolean;
    teammateMoving?: boolean;
    /** Offline where Share nearby runs, why kept passages still wait (docs/book-download-plan.md, section 4); a phone says it. */
    wait?: WaitReason | null;
  }
): GroupLook {
  const none = { note: null, size: null, bytes: null, blocked: null };
  // Offline where Share nearby can run, keeping is a want a teammate's phone fills: offered as online, under the same room
  // rule (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md).
  const fromTeammate = o.offline && o.nearby === true;
  // Where a tap does nothing, help mode has nothing to light, so there are no help words. The download button is there
  // already, dimmed, so the line has its height before the device has counted.
  if (g.checking) {
    return { kind: 'checking', title: t('offline.summary.checking'), state: t('offline.summary.checking'), tone: 'plain', sub: t('offline.group.whatComes'), help: '', tap: null, ...none, blocked: t('offline.summary.checking') };
  }
  // None, some or all: "ready" said kept and here at once, and read wrong where only one was true (Carl, 2026-11-23).
  // Passages kept and not all here yet say whether they are coming down, waiting their turn or need a connection: a
  // book just downloaded read "Not on this device" with nothing to say it had been asked for (Carl, 2026-11-23).
  const waiting = g.count - g.toKeep.length - g.ready;
  // Kept only as the person's work (asked of them, or worked on), none chosen: online the header says so and counts
  // those. A phone signed in again downloads them unasked, and "Downloading for offline · 3 of 28" read as the whole book
  // downloading before anything was asked for (Carl, 2026-12-02). Where that is every passage, it is the whole book.
  const own = g.chosen.length === 0 && g.toKeep.length > 0;
  const counted = { here: g.ready, count: own && !o.offline ? g.count - g.toKeep.length : g.count };
  const whole = (words: string, tone: GroupLook['tone']) => ({ state: words, title: words, tone });
  const partly = (words: string, tone: GroupLook['tone']) => ({ state: words, title: joined(words, t('offline.group.progressPassages', counted)), tone });
  const stands = waiting > 0
    ? o.downloading && !o.offline ? partly(own ? t('offline.group.downloadingOwn') : t('offline.downloading'), 'downloading')
      // Only a phone says it, so its words are nearby sync's, which the web does not carry.
      : fromTeammate && o.wait?.t === 'coming' ? partly(t('nearby.wait.comingFrom', { name: o.wait.name }), 'downloading')
      : fromTeammate && !o.wait && o.teammateMoving ? partly(t('nearby.transfer.coming'), 'downloading')
      // Why it waits, so "Waiting for a teammate's phone" no longer stands for every case (Carl, 2026-12-01).
      : fromTeammate && o.wait?.t === 'near' ? partly(t('nearby.wait.near', { name: o.wait.name }), 'waiting')
      : fromTeammate && o.wait?.t === 'unsaid' ? partly(t('nearby.wait.unsaid', { name: o.wait.name }), 'waiting')
      : fromTeammate && o.wait?.t === 'nobody' ? partly(t('offline.group.statusNoTeammate'), 'waiting')
      : fromTeammate ? partly(t('offline.group.statusTeammate'), 'waiting')
      : o.offline ? partly(t('offline.group.statusConnect'), 'waiting')
      : partly(own ? t('offline.group.statusWaitingOwn') : t('offline.group.statusWaiting'), 'waiting')
    : g.ready === 0 ? whole(t('offline.group.statusNone'), 'plain')
    : g.ready === g.count ? whole(t('offline.onDevice'), 'ready')
    : whole(t('offline.group.statusSome', { ready: formatNumber(g.ready), count: g.count }), 'plain');
  if (g.toKeep.length > 0) {
    if (o.offline && !fromTeammate) {
      const sub = t('offline.needsConnection');
      return { kind: 'noConnection', ...stands, sub, help: '', tap: null, ...none, blocked: sub };
    }
    if (o.filling) {
      const sub = t('map.joinSentences', { first: t('offline.fill.title'), next: t('offline.stayConnected') });
      return { kind: 'checking', ...stands, sub, help: '', tap: null, ...none, blocked: sub };
    }
    if (o.sizing) return { kind: 'none', ...stands, sub: t('offline.group.sizing'), help: t('offline.group.keepHelp'), tap: 'keep', ...none };
    const bytes = o.cost?.bytes ?? 0;
    if (!fits(bytes, o.room)) {
      // A tap asks again, since room changes: it keeps them if they fit by then, and says so if they do not.
      const sub = noRoomWords(bytes, o.room ?? 0);
      return { kind: 'noRoom', ...stands, sub, help: t('offline.group.noRoomHelp'), tap: 'keep', ...none, size: formatBytes(bytes), bytes, blocked: sub };
    }
    // How much of the recordings would come, or that there are none yet, so a book nobody has recorded does not look
    // like a download that never starts. Their reference material is the sheet's list (study/ContentRows.tsx).
    // Nothing to fetch with files here is not "no recordings": a book let go keeps its files until room is needed.
    // The line does not say they are here either, under "0 of 97 ready" (Carl, 2026-11-23): it says what comes.
    const sub = bytes > 0 ? t('offline.group.sizeLine', { size: formatBytes(bytes) })
      : o.cost?.files === 0 && !o.cost.here ? t('offline.group.nothingYet')
      : t('offline.group.whatComes');
    return { kind: 'none', ...stands, sub, help: t(fromTeammate ? 'offline.group.keepFromTeammateHelp' : 'offline.group.keepHelp'), tap: 'keep', ...none, size: bytes > 0 ? formatBytes(bytes) : null, bytes };
  }
  // Every passage is kept: a tap lets go what the person chose, or says why none of it was a choice.
  const tap: GroupTap = g.chosen.length ? 'letGo' : 'why';
  const help = g.chosen.length ? t('offline.group.letGoHelp') : t('offline.group.reason');
  // What cannot come does not keep a passage from being ready, and is said here, as on its own line: a recording its
  // phone has not sent first, since nothing plays it anywhere until it is (decision 61, amended 2026-11-23), then
  // reference audio that cannot be downloaded now.
  const missing = g.unsent ? t('offline.group.unsent') : g.referenceMissing ? t('offline.group.referenceMissing') : null;
  if (g.ready === g.count) {
    const note = g.unsent ? t('offline.group.unsentShort') : g.referenceMissing ? t('offline.group.referenceMissingShort') : null;
    return { kind: 'ready', ...stands, sub: missing ?? (g.chosen.length ? t('offline.group.allHereSub') : help), help, tap, ...none, note };
  }
  if (o.downloading && !o.offline) {
    return { kind: 'downloading', ...stands, sub: t('offline.stayConnected'), help, tap, ...none };
  }
  return { kind: 'partial', ...stands, sub: fromTeammate ? t('offline.teammateToFinish') : o.offline ? t('offline.connectToFinish') : t('offline.group.stillToCome'), help, tap, ...none };
}

/**
 * What keeping a group's passages would bring, asked at the tap
 * (`LanguageSession.offlineCost`): `bytes` of recordings in `files`, both null
 * where the device could not work it out; `here`, recordings of theirs already
 * on this device; `room`, what it has to spare for them: what is free above
 * what recording keeps (`BlobStore.roomBytes`) and what it would free for them
 * by itself (the session's `freeable`), null where it cannot say.
 */
export type GroupCost = { bytes: number | null; files: number | null; room: number | null; here: number | null };

/** The sheet that asks before a book downloads: how much it brings, and what else. */
export interface KeepAsk {
  title: string;
  /** The recordings' size, said large; null where there is no size to say (none to fetch, or not worked out). */
  size: string | null;
  /** What the size is of: recordings, for how many passages. */
  what: string;
  /** What else is true of it, a sentence each: no size, recordings already here or none made, reference material, room, a teammate. */
  lines: string[];
  /** The button that starts it, with the size when there is one, as the button that opened the sheet. */
  confirm: string;
  /** What help mode says of that button. */
  help: string;
  /** The recordings' size and the room, as numbers: the sheet adds what its list includes to them. */
  bytes: number;
  room: number | null;
  /** Nothing of the recordings is to fetch: none are made yet, or they are on this device already. */
  none: boolean;
}

/**
 * What a book's sheet says before its passages download (Carl, 2026-11-25:
 * say how much data will come, and let the person confirm or cancel), from
 * what the tap just asked: the recordings' size for the passages not kept
 * yet, and the room this device has for it. Their reference material is the
 * list under it, which the sheet adds (docs/offline-content-plan.md section 2). Offline where Share
 * nearby can run it says a teammate's phone brings them.
 */
export function keepAsk(name: string, count: number, cost: GroupCost, fromTeammate: boolean): KeepAsk {
  const bytes = cost.bytes ?? 0;
  const size = bytes > 0 ? formatBytes(bytes) : null;
  // Why there is no size: the device could not work it out, the recordings are here already (a book let go keeps its
  // files until room is needed), or nobody has recorded them yet.
  const why = cost.bytes === null ? t('offline.group.keepSizeUnknown')
    : bytes > 0 || cost.files ? null
    : cost.here ? t('offline.group.keepHereAlready')
    : t('offline.group.keepNoneYet');
  // Their reference material is the sheet's list, each type with its size and a switch (study/ContentRows.tsx).
  const lines = [
    why,
    cost.room === null ? null : t('offline.group.keepRoom', { room: formatBytes(cost.room) }),
    fromTeammate ? t('offline.group.keepTeammate') : null
  ].filter((l): l is string => !!l);
  return {
    title: t('offline.group.keepTitle', { name }), size, what: t('offline.group.keepWhat', { count }), lines,
    confirm: size ? t('offline.group.downloadButtonSize', { size }) : t('offline.group.downloadButton'),
    help: t(fromTeammate ? 'offline.group.keepFromTeammateHelp' : 'offline.group.keepHelp'),
    bytes, room: cost.room, none: cost.bytes === 0 && !cost.files
  };
}

/**
 * The size sheet's button, from what its list includes (`extra`, study/contentListModel.ts `listTotal`; null while the
 * list is worked out): the download's size, recordings and list together. Where nothing would come now, no recordings
 * to fetch and nothing switched on left to fetch, it says "Keep for offline" and starts no download: the passages are
 * still kept, so their recordings come as they are made (Carl, 2026-12-15: with every switch off, "Download" downloaded
 * nothing). A part switched on whose size is not known may bring something, so it downloads.
 */
export function keepConfirm(ask: KeepAsk, extra: { bytes: number; atLeast: boolean } | null): { label: string; download: boolean } {
  if (ask.none && extra && extra.bytes === 0 && !extra.atLeast) return { label: t('offline.group.keepButton'), download: false };
  const label = extra && extra.bytes > 0 ? t('offline.group.downloadButtonSize', { size: formatBytes(ask.bytes + extra.bytes) }) : ask.confirm;
  return { label, download: true };
}

/**
 * The size on a book's Download button: what its sheet's Download comes to (`keepConfirm`), the team's recordings and
 * what the list includes under the choice the sheet starts from (`extra`, `listTotal`; null while it is worked out), so
 * the two buttons say one size (Carl, 2026-12-15: the book's said the recordings alone, and matched the sheet's only
 * with every switch off). Null until both are worked out, so no size grows under a thumb, and where nothing is to fetch.
 */
export function groupButtonSize(look: GroupLook, extra: { bytes: number } | null): string | null {
  if (look.bytes === null || !extra) return null;
  const bytes = look.bytes + extra.bytes;
  return bytes > 0 ? formatBytes(bytes) : null;
}

/**
 * How far a group's download has come, once it is asked for: of the files
 * its kept passages need, how many are on this device, by the count its
 * sheet shows (`downloadPartsOf`), so the bar and the sheet say one number.
 * Files that cannot come (a recording not uploaded yet, a study file its
 * source refused, reference audio with no room) are not counted, so it can
 * reach the end. `checking` from the tap until the device has counted the
 * passages just kept, which can take some seconds: a count of some of them
 * would jump. Null while a download is still offered (the button is there
 * instead), once every passage is here, or when they need no file at all.
 */
export function groupProgress(
  g: GroupOffline, unitIds: readonly string[], counted: ReadonlyMap<string, KeptOffline>, materialOf: (unitIds: readonly string[]) => Material
): { here: number; total: number } | 'checking' | null {
  if (g.checking || g.toKeep.length > 0 || g.ready === g.count) return null;
  const parts = downloadPartsOf(unitIds, counted, materialOf);
  if (parts === 'checking') return parts;
  const all = partsTotal(parts);
  return all.total > 0 ? all : null;
}

/** Would this much audio fit in the room the device has to spare (`BlobStore.roomBytes`)? A device that cannot say (`null`) is not held back. */
export function fits(bytes: number, room: number | null): boolean {
  return room === null || bytes <= room;
}

/**
 * The sheet a book's Download opens at once, from the size worked out before the tap: only when that size is known and
 * fits, since otherwise the tap must ask before it can say anything true. Asking again took seconds while the person's
 * own passages came down, the tap seemed to do nothing, and the sheet came up late (Carl, 2026-12-02).
 */
export function keepAskAtOnce(name: string, count: number, cost: GroupCost | null, fromTeammate: boolean): KeepAsk | null {
  return cost && cost.bytes !== null && fits(cost.bytes, cost.room) ? keepAsk(name, count, cost, fromTeammate) : null;
}

/** A book's size sheet, and whether it is open. */
export type KeepShown = { ask: KeepAsk; open: boolean } | null;

/**
 * What the size sheet shows once the size and room asked again at the tap come back (`fresh`, null where the passages no
 * longer fit, which a toast has said). Opened at once: while it is still open it says the fresh answer, or closes where
 * they no longer fit; kept or cancelled meanwhile, it stays closed. Not opened at once: it opens with the fresh answer.
 */
export function keepShownAfter(shown: KeepShown, openedAtOnce: boolean, fresh: KeepAsk | null): KeepShown {
  if (!openedAtOnce) return fresh ? { ask: fresh, open: true } : shown;
  if (!shown?.open) return shown;
  return fresh ? { ask: fresh, open: true } : { ...shown, open: false };
}

/** What a tap says when the passages would not fit: asked again at the tap, since room changes. */
export function noRoomWords(bytes: number, room: number): string {
  return t('map.joinSentences', { first: t('offline.group.noRoom'), next: t('offline.group.noRoomNeeds', { size: formatBytes(bytes), room: formatBytes(room) }) });
}

/**
 * What an outline section's round mark does at a tap: one mark where a book's card has two buttons, in the order the card
 * leads with (Carl, 2026-12-09). A download under way, from the server or a teammate's phone, opens its sheet; offline, a
 * teammate in range whose phone holds what the section lacks brings it; else the download, in the book's flow (its size
 * sheet, or "Get when possible", or why it cannot run now); once every passage is kept, letting them go; else what the
 * passages' state says at a tap. Null: the mark does nothing.
 */
type SectionTap = 'follow' | 'teammate' | 'download' | 'letGo' | 'why';
export function sectionTapOf(can: Readonly<Record<SectionTap, boolean>>): SectionTap | null {
  return (['follow', 'teammate', 'download', 'letGo', 'why'] as const).find((k) => can[k]) ?? null;
}

/** Two parts of one line, in the order each language joins them. */
const joined = (a: string, b: string): string => t('account.sync.fold.join', { a, b });

/** A group's two lines, as one spoken label: a first line that already ends a sentence ("Checking this device…") takes no second stop. */
export function groupSpoken(look: GroupLook): string {
  return /[.…!?。]$/.test(look.title.trim()) ? wholeSentences(look.title, look.sub) : t('map.joinSentences', { first: look.title, next: look.sub });
}

/**
 * Of a group's passages, those kept because they are the person's work
 * (asked of them, or worked on): what letting the group go leaves kept. Not
 * those never kept, which a book only partly downloaded also has.
 */
export function workKept(g: GroupOffline): number {
  return g.count - g.toKeep.length - g.chosen.length;
}

/** What letting a group go says: its audio may go, and how many passages stay kept because they are the person's work. */
export function letGoWords(g: GroupOffline): string {
  const stay = workKept(g);
  return stay > 0 ? t('offline.group.toast.someStay', { count: stay }) : t('offline.group.toast.letGo');
}

/** The language download a screen has shown its banner for: which language, and how many passages it had to fill. */
export type FillSeen = { languageId: string; total: number };

/**
 * What the first-download banner shows (decisions.md 147): the fill while it
 * runs, then, once this screen has shown it, the finished fill in the same
 * place until the person leaves the screen. Taken away the moment the last
 * passage arrived, the list under it moved up by the banner's height while
 * someone was tapping a row, and the tap missed (LAN-253). Nothing for a
 * fill this screen never showed, or one of another language.
 */
export function fillBanner(fill: { filled: number; total: number } | null, seen: FillSeen | null, languageId: string):
  { filled: number; total: number; done: boolean } | null {
  if (fill && fill.total > 0) return { filled: fill.filled, total: fill.total, done: false };
  if (!fill && seen && seen.languageId === languageId) return { filled: seen.total, total: seen.total, done: true };
  return null;
}
