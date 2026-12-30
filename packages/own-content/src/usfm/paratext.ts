/**
 * What a Paratext project says of itself: `Settings.xml` (its name, language,
 * numbering, copyright) and `BookNames.xml` (what it calls each book). From
 * Aquilla (github.com/genesis-ai-dev/aquilla, src/lib/parsers/paratext.ts;
 * MIT, LICENSE-aquilla.txt). Both files are flat, so no XML reader is needed.
 */
import type { System } from '../numbering';

export interface ParatextProject {
  /** Its short name ("HBN"), and its whole one. */
  short?: string;
  name?: string;
  /** ISO 639-3. */
  language?: string;
  numbering?: System;
  copyright?: string;
}

/** Paratext's own numbers for the numberings. */
const NUMBERING: Record<string, System> = { 1: 'org', 2: 'lxx', 3: 'vul', 4: 'eng', 5: 'rso', 6: 'rsc' };

const entities = (s: string) => s
  .replace(/&#x([0-9a-f]{1,6});/gi, (_all, h: string) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
  .replace(/&#(\d{1,7});/g, (_all, d: string) => String.fromCodePoint(Math.min(Number(d), 0x10ffff)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&');

const tag = (xml: string, name: string): string | undefined => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml);
  return (m && entities(m[1]!).trim()) || undefined;
};

/** A project's settings; null for any other XML file. */
export function paratextSettings(xml: string): ParatextProject | null {
  if (!/<ScriptureText[\s>]/i.test(xml)) return null;
  const short = tag(xml, 'Name'), name = tag(xml, 'FullName'), language = tag(xml, 'LanguageIsoCode')?.split(':')[0]?.toLowerCase();
  const numbering = NUMBERING[tag(xml, 'Versification') ?? ''];
  // Its copyright is HTML in the XML: "<p>© 2020 …</p>".
  const copyright = tag(xml, 'Copyright')?.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  return {
    ...(short ? { short } : {}), ...(name ? { name } : {}), ...(language && /^[a-z]{3}$/.test(language) ? { language } : {}),
    ...(numbering ? { numbering } : {}), ...(copyright ? { copyright } : {})
  };
}

/** What a project calls each book, by its code: the short name, else the long one. Null for any other XML file. */
export function paratextBookNames(xml: string): Record<string, string> | null {
  if (!/<BookNames[\s>]/i.test(xml)) return null;
  const out: Record<string, string> = {};
  for (const m of xml.matchAll(/<book\s+([^>]*?)\/?>/gi)) {
    const at = (k: string) => entities(new RegExp(`\\b${k}\\s*=\\s*"([^"]*)"`, 'i').exec(m[1]!)?.[1] ?? '').trim();
    const code = at('code').toUpperCase(), name = at('short') || at('long') || at('abbr');
    if (code && name) out[code] = name;
  }
  return out;
}
