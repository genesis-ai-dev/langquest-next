// A piece of reference material's licence and credit in the reader's words
// (LAN-2, docs/decisions/2026-12-15-one-licence-name-and-short-credit-per-source.md):
// one name for each licence, what it lets a team do, and one short credit
// line. Core reads the notices (core's sourceCredit.ts); this says them.
import { creditLine, sourceCredit, sourceLineCredit, withoutAddresses, type SourceCredit, type SourceLicence } from '@langquest-next/core';
import { t } from '../i18n';
import type { SourceOption } from './model';

/** Faith Comes By Hearing's terms for Bible Brain (DBP) content. */
export const DBP_TERMS = 'https://www.faithcomesbyhearing.com/bible-brain/license';

/** A licence by its one name: its code where it has one ("CC BY-SA 4.0"), else in the reader's words ("Public domain"). */
export function licenceName(l: SourceLicence): string {
  switch (l.kind) {
    case 'public-domain': return t('sources.licence.publicDomain');
    case 'all-rights-reserved': return t('sources.licence.allRightsReserved');
    case 'bible-brain': return t('sources.reader.terms');
    default: return l.code ?? '';
  }
}

/** What the licence lets the team do: a few words, then one to three plain sentences. */
export function licenceWords(l: SourceLicence): { short: string; means: string } {
  switch (l.kind) {
    case 'public-domain': return { short: t('sources.licence.kinds.publicDomain.short'), means: t('sources.licence.kinds.publicDomain.means') };
    case 'cc0': return { short: t('sources.licence.kinds.cc0.short'), means: t('sources.licence.kinds.cc0.means') };
    case 'by': return { short: t('sources.licence.kinds.by.short'), means: t('sources.licence.kinds.by.means') };
    case 'by-sa': return { short: t('sources.licence.kinds.bySa.short'), means: t('sources.licence.kinds.bySa.means') };
    case 'by-nd': return { short: t('sources.licence.kinds.byNd.short'), means: t('sources.licence.kinds.byNd.means') };
    case 'by-nc': return { short: t('sources.licence.kinds.byNc.short'), means: t('sources.licence.kinds.byNc.means') };
    case 'by-nc-sa': return { short: t('sources.licence.kinds.byNcSa.short'), means: t('sources.licence.kinds.byNcSa.means') };
    case 'by-nc-nd': return { short: t('sources.licence.kinds.byNcNd.short'), means: t('sources.licence.kinds.byNcNd.means') };
    case 'all-rights-reserved': return { short: t('sources.licence.kinds.allRightsReserved.short'), means: t('sources.licence.kinds.allRightsReserved.means') };
    case 'bible-brain': return { short: t('sources.licence.kinds.bibleBrain.short'), means: t('sources.licence.kinds.bibleBrain.means') };
  }
}

/** Where to read the licence: its text on the web, or Bible Brain's terms. */
export function licenceUrl(l: SourceLicence): string | null {
  return l.kind === 'bible-brain' ? DBP_TERMS : l.url;
}

/** Who owns it, said once: "Text and audio © …", "Text © … · Audio ℗ …", or the owner alone. */
export function ownersText(c: SourceCredit): string {
  if (c.both) return t('sources.licence.bothOwner', { owner: c.both });
  if (c.text && c.audio) return [t('sources.licence.textOwner', { owner: c.text }), t('sources.licence.audioOwner', { owner: c.audio })].join(' · ');
  if (c.audio) return t('sources.licence.audioOwner', { owner: c.audio });
  return c.text ?? '';
}

/** The one short credit line: who owns it, its licence by its one name, and where it came from ("© 1996 Wycliffe … · CC BY-NC-ND 3.0 · ebible.org/abx"). */
export function creditText(c: SourceCredit | null): string {
  if (!c) return '';
  return [ownersText(c), c.licence ? licenceName(c.licence) : '', c.from?.label ?? ''].filter(Boolean).join(' · ');
}

/**
 * A Bible's credit as the reader shows it: from its document where it has
 * one, else from what Bible Brain says of it. A built-in reading is in the
 * public domain, in the reader's words (passageSourceModel.ts).
 */
export function optionCredit(o: SourceOption | null | undefined, copyright?: { text?: string; audio?: string }): SourceCredit | null {
  if (!o) return null;
  const builtin = o.kind === 'builtin';
  return sourceCredit({
    copyright: copyright ?? o.doc?.copyright ?? o.bible?.copyright ?? {},
    // i18n-ignore: a licence id core reads, not words on screen
    ...(builtin ? { license: 'Public domain' } : o.doc?.license ? { license: o.doc.license } : {}),
    provider: o.doc?.provider ?? (o.kind === 'biblebrain' || o.bible ? { kind: 'biblebrain', bibleId: '' } : { kind: 'library' })
  });
}

/**
 * A guide's credit line: who made it and who adapted it, then its licence
 * once, by its one name ("© 2025 Word Collective · adapted by Alpha Team ·
 * CC BY-SA 4.0"). An organization named by an e-mail address shows the
 * part before "@" (core's withoutAddresses). A `study@1` guide carries its
 * credit in its source line.
 */
export function guideCredit(g: { credit?: string; license?: string; source?: string }): string {
  if (g.credit || g.license) {
    const c = creditLine(g.credit ? withoutAddresses(g.credit) : null, g.license ?? null);
    return [c.owners ?? '', c.licence ? licenceName(c.licence) : g.license ?? ''].filter(Boolean).join(' · ');
  }
  return creditText(sourceLineCredit(g.source ? withoutAddresses(g.source) : null));
}
