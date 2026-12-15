/**
 * One licence and one short credit for each piece of reference material
 * (LAN-2, docs/decisions/2026-12-15-one-licence-name-and-short-credit-per-source.md):
 * a Bible, a set of notes or pictures, a dictionary, a key-word list or a
 * guide. Publishers write their notices in many ways: eBible's
 * "copyright © 1996 Wycliffe Bible Translators, Inc.; … All rights
 * reserved. CC BY-NC-ND 3.0. Source: https://ebible.org/abx/", Bible Brain's
 * "Text: …\nAudio: …" with the text's notice repeated, Aquifer's
 * "© 2026 Mission Mutual, CC BY-SA 4.0, adapted from …", a licence as
 * "CC BY-SA 4", "CC0 1.0 (Public Domain)", "CC0-1.0" or "Creative Commons
 * Attribution-ShareAlike 4.0 International". This reads any of them and
 * says the same thing the same way: who owns the text and who owns the
 * audio, in a few words, and the one licence they are under, by one name.
 * The full notice stays as the publisher wrote it, for those who want it.
 *
 * Pure: the documents are never changed (the notice is the publisher's), and
 * a notice nothing here can read gives no licence rather than a guessed one.
 */
import type { LibraryDoc, SourceDoc } from './libraryDocs';

/**
 * The kinds of licence reference material comes under. `bible-brain` is a
 * Bible read through Bible Brain whose notice gives no open licence: what
 * a team may do with it is what Bible Brain's terms say.
 */
export type SourceLicenceKind =
  | 'public-domain' | 'cc0' | 'by' | 'by-sa' | 'by-nd' | 'by-nc' | 'by-nc-sa' | 'by-nc-nd'
  | 'all-rights-reserved' | 'bible-brain';

export interface SourceLicence {
  kind: SourceLicenceKind;
  /** A Creative Commons licence's version ("4.0", "3.0"), where the notice gives it. */
  version?: string;
  /** Its usual name where that is a code, the same in every language ("CC BY-SA 4.0", "CC0 1.0"); null where the app names it in the reader's language. */
  code: string | null;
  /** The licence's text, where it has one on the web. Bible Brain's terms are the app's to link. */
  url: string | null;
}

export interface SourceCredit {
  /** Who owns the words, in a few words ("© 1996 Wycliffe Bible Translators, Inc."). */
  text: string | null;
  /** Who owns the recording, where it is someone else ("℗ 2013 Hosanna"). */
  audio: string | null;
  /** One owner of both the words and the recording: say it once ("Text and audio © …"). */
  both: string | null;
  licence: SourceLicence | null;
  /** Where the publisher put it on the web ("ebible.org/abx"), and its address. */
  from: { label: string; url: string } | null;
  /** The notices as the publisher wrote them, each once and with no sentence said twice in a row. */
  notice: { text: string | null; audio: string | null };
}

// ---- licences -----------------------------------------------------------------------

const CC_KINDS = ['by', 'by-sa', 'by-nd', 'by-nc', 'by-nc-sa', 'by-nc-nd'] as const;
type CcKind = (typeof CC_KINDS)[number];

/** How open each kind is; the most closed of several is the one that covers them all. */
const OPENNESS: Record<SourceLicenceKind, number> = {
  'all-rights-reserved': 0, 'bible-brain': 0, 'by-nc-nd': 1, 'by-nd': 2, 'by-nc-sa': 2, 'by-nc': 3, 'by-sa': 4, by: 5, cc0: 6, 'public-domain': 6
};

/** "4" is "4.0": publishers leave off the ".0" (eBible's "CC BY-SA 4"). */
const fullVersion = (v: string | undefined): string | undefined => (v ? (/^\d$/.test(v) ? `${v}.0` : v) : undefined);

/** A licence by its kind and version, with its name and address. */
export function sourceLicence(kind: SourceLicenceKind, version?: string): SourceLicence {
  const v = fullVersion(version);
  if (kind === 'cc0') return { kind, version: '1.0', code: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' };
  if ((CC_KINDS as readonly string[]).includes(kind)) {
    return {
      kind, ...(v ? { version: v } : {}), code: `CC ${kind.toUpperCase()}${v ? ` ${v}` : ''}`,
      // With no version the notice does not say which text applies: Creative Commons' list of them.
      url: v ? `https://creativecommons.org/licenses/${kind}/${v}/` : 'https://creativecommons.org/share-your-work/cclicenses/'
    };
  }
  return { kind, code: null, url: null };
}

/** The kind a Creative Commons code names ("BY-NC-SA", "by nc nd"), or null. */
function ccKind(code: string): CcKind | null {
  const parts = code.toLowerCase().split(/[\s-]+/).filter(Boolean);
  if (parts[0] !== 'by') return null;
  const nc = parts.includes('nc');
  const sa = parts.includes('sa');
  const nd = parts.includes('nd');
  if (sa && nd) return null;
  const kind = `by${nc ? '-nc' : ''}${sa ? '-sa' : ''}${nd ? '-nd' : ''}`;
  return (CC_KINDS as readonly string[]).includes(kind) ? (kind as CcKind) : null;
}

/** The marks some notices hide in their words to set the reading direction ("4‪.0"): never part of what they say. */
const BIDI = /[‎‏‪-‮⁦-⁩]/g;

interface Found { kind: SourceLicenceKind; version?: string; at: number }

/** Every licence a notice names, where it names it. */
function licencesIn(notice: string): Found[] {
  const s = notice.replace(BIDI, '');
  const out: Found[] = [];
  const add = (kind: SourceLicenceKind | null, at: number, version?: string) => { if (kind) out.push({ kind, at, ...(version ? { version } : {}) }); };
  // SPDX ids: "CC-BY-SA-4.0", "CC0-1.0".
  for (const m of s.matchAll(/\bCC-(BY(?:-NC)?(?:-SA|-ND)?)-(\d(?:\.\d)?)\b/gi)) add(ccKind(m[1]!), m.index, m[2]);
  // Short names: "CC BY-SA 4.0", "CC BY-SA 4", "CC BY-3.0", "(CC BY-SA)".
  for (const m of s.matchAll(/\bCC[\s-]+(BY(?:[\s-]+NC)?(?:[\s-]+(?:SA|ND))?)(?:[\s-]+(\d(?:\.\d)?))?(?![\w-])/gi)) {
    if (!out.some((f) => f.at === m.index)) add(ccKind(m[1]!), m.index, m[2]);
  }
  // Long names: "Creative Commons Attribution-ShareAlike 4.0 International", "Attribution-NonCommercial-NoDerivatives 4.0".
  const LONG = /(Creative\s+Commons\s+)?Attribution(?:[\s-]+(Non-?Commercial))?(?:[\s-]+(Share-?Alike|No-?Deriv(?:ative)?s?))?(?:[\s-]+(\d\.\d))?/gi;
  for (const m of s.matchAll(LONG)) {
    // "Attribution" alone is a word, not a licence: it needs "Creative Commons" before it or a version after it.
    if (!m[1] && !m[4]) continue;
    const kind = ccKind(['by', m[2] ? 'nc' : '', m[3] ? (/^share/i.test(m[3]) ? 'sa' : 'nd') : ''].filter(Boolean).join('-'));
    add(kind, m.index, m[4]);
  }
  // Addresses: "creativecommons.org/licenses/by-sa/4.0".
  for (const m of s.matchAll(/creativecommons\.org\/licenses\/([a-z-]+)\/(\d(?:\.\d)?)/gi)) add(ccKind(m[1]!), m.index, m[2]);
  for (const m of s.matchAll(/\bCC0\b|\bCC[\s-]Zero\b|creativecommons\.org\/publicdomain\/zero/gi)) add('cc0', m.index);
  for (const m of s.matchAll(/\bpublic[\s-]+domain\b/gi)) add('public-domain', m.index);
  for (const m of s.matchAll(/\ball[\s-]+rights[\s-]+reserved\b/gi)) add('all-rights-reserved', m.index);
  return out.sort((a, b) => a.at - b.at);
}

/**
 * The one licence that covers what the notices name. "All rights reserved"
 * beside an open licence is the owner keeping the rights the licence does not
 * give (eBible's notices), so the open licence is the answer. "CC0 1.0
 * (Public Domain)" is CC0. Of several open licences, the most closed one
 * covers them all ("Public Domain CC0 or CC BY-SA 4.0" is CC BY-SA 4.0).
 * Null when none is named.
 */
export function findLicence(...notices: (string | null | undefined)[]): SourceLicence | null {
  let found = notices.flatMap((n) => (n ? licencesIn(n) : []));
  if (found.some((f) => f.kind !== 'all-rights-reserved')) found = found.filter((f) => f.kind !== 'all-rights-reserved');
  if (found.some((f) => f.kind === 'cc0')) found = found.filter((f) => f.kind !== 'public-domain');
  if (!found.length) return null;
  const least = Math.min(...found.map((f) => OPENNESS[f.kind]));
  const kind = found.find((f) => OPENNESS[f.kind] === least)!.kind;
  return sourceLicence(kind, found.find((f) => f.kind === kind && f.version)?.version);
}

// ---- owners -------------------------------------------------------------------------

/** Words that end in a full stop that does not end the sentence ("Inc.", "Pvt. Ltd."). */
const ABBREVIATION = /(?:^|[\s,(])(?:Inc|Ltd|Co|Corp|Pvt|Calif|St|Bros|Jr|Sr|Dr|Mr|Mrs|Int'?l|No|Vol|Ed|Eds|[A-Z])\.$/;
/** Where the licence or a permission begins in an owner's line: everything from there is not the owner. */
const NOT_OWNER = /[,;:]?\s*(?:all\s+rights\s+reserved|(?:is\s+)?licensed\s+under|used\s+(?:with|by)\s+permission|this\s+work\s+is|\(?\bCC[\s-]?(?:BY|0)\b|\bCC-|creative\s+commons|public[\s-]+domain|attribution[\s-]+(?:share|non|no)|source:|https?:\/\/|(?:और\s+)?(?:संरक्षित|सुरक्षित))/i;
const SIGN = /[©℗]|\(c\)|\bcopyright\b(?!\s+(?:page|notice|holder))/i;
/** A line that is only the sign and years: the owner is on the next line ("Copyright © 1960, 1995\nby the Lockman Foundation"). */
const ONLY_YEARS = /^[©℗]\s*[\d\s,،.–-]*$/;
/** The longest a short credit may be before it is cut at a word. */
const MAX_OWNER = 90;
/** The longest an owner named without a sign may be: longer, it is a sentence about the work. */
const MAX_UNSIGNED = 50;

/** The first full stop that ends a sentence, past `from`: not one after an abbreviation, nor one in a list of years. */
function sentenceEnd(s: string, from: number): number {
  for (let i = s.indexOf('.', from); i >= 0; i = s.indexOf('.', i + 1)) {
    const next = s[i + 1];
    if (next !== undefined && next !== ' ' && next !== '\n') continue;
    if (ABBREVIATION.test(s.slice(0, i + 1))) continue;
    // "© 1996, 2020. Biblica": the years end there, not the owner.
    if (/^[©℗]?\s*[\d\s,،–-]*$/.test(s.slice(0, i))) continue;
    return i;
  }
  return -1;
}

/** "© 1988, 1997 by Biblica, Inc.®" -> "© 1988, 1997 Biblica, Inc.": one sign, a space after it, no "by" after the years, no trademark marks. */
function tidyOwner(s: string): string {
  return s
    .replace(/[®™\uFE0F]/g, '')
    .replace(/^(?:copyright\s*)?\(c\)\s*/i, '© ')
    .replace(/^copyright\s+(?![©℗])/i, '© ')
    .replace(/^([©℗])\s*/, '$1 ')
    // "© 2025 ©2025 Owner": the sign and year once.
    .replace(/^([©℗] \d{4})\s*[©℗]\s*\d{4}\b/, '$1')
    .replace(/^([©℗][\d\s,،–-]*?\d)\s+by\s+/i, '$1 ')
    .replace(/\s+/g, ' ')
    .replace(/[\s,;:]+$/, '')
    .replace(/\.$/, (dot, _at: number, all: string) => (ABBREVIATION.test(all) ? dot : ''))
    .trim();
}

/** A long line cut at a word, with "…". */
function capped(s: string): string {
  if (s.length <= MAX_OWNER) return s;
  const cut = s.slice(0, MAX_OWNER);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), MAX_OWNER - 20)).replace(/[\s,;:]+$/, '')}…`;
}

/**
 * Who owns a work, in a few words, from its notice: the sign, the years and
 * the owner ("© 1996 Wycliffe Bible Translators, Inc."), without the
 * licence, the permissions and the trademarks. A recording's own sign (℗)
 * first where `recording`. Null when the notice names no owner ("Public
 * domain", or "Text: " with nothing after it).
 */
export function shortOwner(notice: string | null | undefined, recording = false): string | null {
  if (!notice) return null;
  const lines = notice.replace(BIDI, '').split(/\n|;\s/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!lines.length) return null;
  // The English line where a notice gives it in two languages ("सर्वाधिकार © 2019 … / Copyright © 2019 by …").
  const signed = lines.map((l, i) => ({ l, i })).filter(({ l }) => SIGN.test(l));
  const pick = (recording ? signed.find(({ l }) => l.includes('℗')) : undefined)
    ?? signed.find(({ l }) => /\bcopyright\s*©/i.test(l))
    ?? signed[0];
  let line: string;
  if (pick) {
    const at = pick.l.search(recording && pick.l.includes('℗') ? /℗/ : /[©℗]|\(c\)/i);
    line = at >= 0 ? pick.l.slice(at) : pick.l.slice(pick.l.search(/\bcopyright\b/i));
    if (ONLY_YEARS.test(line) && lines[pick.i + 1]) line = `${line} ${lines[pick.i + 1]}`;
  } else {
    // No sign: a short name is the owner ("MVH Solutions, CC BY-SA 4.0"); a sentence is not ("… is not copyrighted, however …").
    line = lines[0]!.replace(/^used\s+by\s+permission\s*/i, '');
    const cutAt = line.search(NOT_OWNER);
    if ((cutAt >= 0 ? line.slice(0, cutAt) : line).length > MAX_UNSIGNED) return null;
  }
  const cut = line.search(NOT_OWNER);
  if (cut >= 0) line = line.slice(0, cut);
  const end = sentenceEnd(line, 0);
  if (end >= 0) line = line.slice(0, end);
  const owner = tidyOwner(line);
  if (!owner || /^[©℗]?\s*$/.test(owner) || ONLY_YEARS.test(owner) || /^(?:[©℗]\s*)?unknown$/i.test(owner)) return null;
  return capped(owner);
}

// ---- a whole credit -----------------------------------------------------------------

/** Bible Brain's "Text: …\nAudio: …" in its two parts; a notice without them is the whole. */
function parts(notice: string | undefined): { text?: string; audio?: string; whole?: string } {
  if (!notice?.trim()) return {};
  const s = notice.replace(/\r/g, '');
  const m = /^\s*(?:Text:[ \t]*([\s\S]*?))?(?:(?:^|\n)\s*Audio:\s*(?:Audio:\s*)?([\s\S]*))?$/.exec(s);
  if (m && (/^\s*Text:/.test(s) || /(?:^|\n)\s*Audio:/.test(s))) {
    return { ...(m[1]?.trim() ? { text: m[1].trim() } : {}), ...(m[2]?.trim() ? { audio: m[2].trim() } : {}) };
  }
  return { whole: s.trim() };
}

/** A notice with no sentence said twice in a row ("Public domain. Public domain.") and no blank lines piled up. */
function onceEach(notice: string | undefined): string | null {
  if (!notice?.trim()) return null;
  const out = notice.replace(BIDI, '').replace(/\n\s*\n(\s*\n)+/g, '\n\n').replace(/([^.\n]+\.)(\s+\1)+/g, '$1').trim();
  return out || null;
}

/** Where the publisher put it: "Source: https://ebible.org/abx/" is "ebible.org/abx". */
function fromOf(...notices: (string | undefined)[]): SourceCredit['from'] {
  for (const n of notices) {
    const url = n ? /\bSource:\s*(https?:\/\/[^\s]+?)[\s.]*$/im.exec(n)?.[1] : undefined;
    if (url) return { label: url.replace(/^https?:\/\//, '').replace(/\/$/, ''), url };
  }
  return null;
}

/**
 * A Bible's credit (`source@1`): the owners of its words and of its
 * recording, apart only where they differ, and its licence: the one its
 * document names, else the one its notices name. A Bible read through
 * Bible Brain is under Bible Brain's terms unless its notices give an open
 * licence for all of it, words and recording.
 */
export function sourceCredit(doc: Pick<SourceDoc, 'copyright' | 'license' | 'provider'>): SourceCredit {
  const t = parts(doc.copyright?.text);
  const a = parts(doc.copyright?.audio);
  const textNotice = t.text ?? t.whole ?? a.text;
  const audioWhole = a.whole && a.whole !== textNotice ? a.whole : undefined;
  const audioNotice = a.audio ?? t.audio ?? audioWhole;
  // The same notice for both (Aquifer's Hindi IRV, a Biblica Bible on Bible Brain): one owner, said once.
  const sameNotice = !!textNotice && ((a.whole !== undefined && a.whole === textNotice) || (audioNotice !== undefined && audioNotice === textNotice));
  const textOwner = shortOwner(textNotice);
  const audioOwner = sameNotice ? textOwner : shortOwner(audioNotice, true);
  const hasAudio = sameNotice || audioNotice !== undefined;
  const both = hasAudio && textOwner && textOwner === audioOwner ? textOwner : null;

  const named = doc.license ? findLicence(doc.license) : null;
  let licence = named;
  if (!licence) {
    const lt = findLicence(textNotice);
    const la = audioNotice && !sameNotice ? findLicence(audioNotice) : lt;
    const open = (l: SourceLicence | null) => !!l && l.kind !== 'all-rights-reserved';
    if (doc.provider?.kind === 'biblebrain') {
      // Open only when what the notices say covers the words and the recording alike.
      const covers = textNotice ? open(lt) && (!audioNotice || (open(la) && la!.kind === lt!.kind)) : open(la);
      licence = covers ? findLicence(textNotice, sameNotice ? undefined : audioNotice) : sourceLicence('bible-brain');
    } else {
      licence = findLicence(textNotice, sameNotice ? undefined : audioNotice);
    }
  }
  return {
    text: both ? null : textOwner,
    audio: both ? null : audioOwner,
    both,
    licence,
    from: fromOf(textNotice, audioNotice),
    notice: { text: onceEach(textNotice), audio: sameNotice ? null : onceEach(audioNotice) }
  };
}

/**
 * A credit written as one line ("© 2026 Mission Mutual, CC BY-SA 4.0,
 * adapted from Tyndale Open Study Notes © 2023 Tyndale House Publishers"):
 * its licence, and the line with every licence taken out ("© 2026 Mission
 * Mutual · adapted from Tyndale Open Study Notes © 2023 Tyndale House
 * Publishers"), so the licence is said once, by its one name.
 */
export function creditLine(credit: string | null | undefined, license?: string | null): { owners: string | null; licence: SourceLicence | null; notice: string | null } {
  const notice = credit?.replace(BIDI, '').trim() || null;
  const licence = (license ? findLicence(license) : null) ?? findLicence(notice);
  return { owners: notice ? withoutLicences(notice) : null, licence, notice };
}

/** A credit line with its licences taken out and its parts joined by " · ". */
export function withoutLicences(credit: string): string | null {
  const out = credit
    .replace(/\bpublic\s+domain\s*\((?:CC0[^)]*)\)/gi, '')
    .replace(/\bCC0\s*(?:1\.0)?\s*\(public\s+domain\)/gi, '')
    .replace(/(?:\bpublic\s+domain\s+)?\bCC0(?:[\s-]1\.0)?(?:\s+or\s+CC[\s-]+BY[A-Z\s-]*?(?:\s\d(?:\.\d)?)?)?(?=[\s,;.)]|$)/gi, '')
    .replace(/\bCC[\s-]+BY(?:[\s-]+NC)?(?:[\s-]+(?:SA|ND))?(?:[\s-]+\d(?:\.\d)?)?(?![\w-])/gi, '')
    .replace(/\bCC-BY[A-Z-]*-\d(?:\.\d)?\b/gi, '')
    .replace(/\s+or\s+GFDL\b/gi, '')
    .replace(/\bpublic\s+domain\b/gi, '')
    .replace(/\ball\s+rights\s+reserved\.?/gi, '')
    // What is left between the pieces: ", ," "; " and the like become one " · ".
    .replace(/\s*[,;]\s*(?:[,;]\s*)*/g, ' · ')
    .replace(/(?:\s*·\s*)+/g, ' · ')
    .replace(/^\s*·\s*|\s*·\s*$/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return out && !/^[·\s.]*$/.test(out) ? out : null;
}

/**
 * The credit of any piece of reference material: a Bible's from its
 * notices; a set of notes, pictures or words, or a dictionary, from its
 * `source` line ("Title · Language · credit"); a guide from its credit and
 * licence; a set of guides from its description. Null for one that says
 * nothing of who made it.
 */
export function libraryCredit(doc: LibraryDoc | null | undefined): SourceCredit | null {
  if (!doc) return null;
  if (doc.format === 'source@1') return sourceCredit(doc);
  const line = (credit: string | null | undefined, license?: string | null): SourceCredit | null => {
    const c = creditLine(credit, license);
    if (!c.owners && !c.licence) return null;
    return { text: c.owners, audio: null, both: null, licence: c.licence, from: null, notice: { text: c.notice, audio: null } };
  };
  switch (doc.format) {
    case 'helps@1': case 'material@1': case 'dictionary@1': case 'study@1': return sourceLineCredit((doc as { source?: string }).source);
    case 'study@2': return line(doc.credit, doc.license);
    case 'collection@1': {
      // "FIA's study guides in English, found by … © 2025 Word Collective, CC BY-SA 4.0.": the credit is from its sign on.
      const at = doc.description.search(/[©℗]/);
      return at >= 0 ? line(doc.description.slice(at).replace(/\.\s*$/, '')) : null;
    }
    default: return null;
  }
}

/**
 * The credit in a set's `source` line, as readers see it ("UBS Images ·
 * English · UBS Images © United Bible Societies, …"): its title and language
 * come first, then its credit. A line of two parts has its credit where the
 * sign is. Null for a line that names no owner and no licence.
 */
export function sourceLineCredit(source: string | null | undefined): SourceCredit | null {
  if (!source) return null;
  const pieces = source.split(' · ');
  const credit = pieces.length >= 3 ? pieces.slice(2).join(' · ') : pieces.find((p) => SIGN.test(p)) ?? null;
  const c = creditLine(credit);
  if (!c.owners && !c.licence) return null;
  return { text: c.owners, audio: null, both: null, licence: c.licence, from: null, notice: { text: c.notice, audio: null } };
}

/** An e-mail address in a credit ("adapted by name@example.org") is someone's address, not a name: the part before "@" alone. */
export function withoutAddresses(credit: string): string {
  return credit.replace(/\b([\w.+-]+)@[\w-]+(?:\.[\w-]+)+\b/g, '$1');
}
