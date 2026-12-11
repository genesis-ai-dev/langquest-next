// Pure reading behind the admin's simple screens (decision 71, demo ADR-039):
// getting a language ready as four plain questions, what each answer says on
// the ready language's summary, and when someone asked to join. The words
// here are the admin's, never the model's (no "template", "flow" or
// "reference material"): each function turns a library document or a
// language's state into what an admin who knows nothing about the app would
// say. A flow's checks in those words are flows/kindsModel.ts, the plain
// role choices and a role's switches roles/model.ts, and language names
// reference/languages.ts. No React, no I/O, so it is tested on its own
// (test/adminModel.test.ts). The words are in the language showing (LAN-42):
// whole catalog sentences, never English grammar put together here.
import { bookNameOf, canonIndex } from '../templates/contentTemplatesModel';
import { languagePeople, templateBooks, type OrgState, type TemplateDoc } from '@langquest-next/core';
import { t } from '../i18n';
import { joinAnd } from '../i18n/format';
import { booksInScope, languageScopeLabel, type LanguageScope } from '../org/orgAdmin';

// ---- the four questions -------------------------------------------------------------

/** The four questions, in the order an admin thinks (demo ADR-039). */
export const QUESTIONS = [
  { id: 'record', icon: 'template' },
  { id: 'helps', icon: 'listen' },
  { id: 'checks', icon: 'flow' },
  { id: 'invite', icon: 'qr' }
] as const;
type QuestionId = (typeof QUESTIONS)[number]['id'];

/** A question as the admin reads it: "What will they record?". */
export function questionLabel(id: QuestionId): string {
  switch (id) {
    case 'record': return t('admin.questions.record');
    case 'helps': return t('admin.questions.helps');
    case 'checks': return t('admin.questions.checks');
    case 'invite': return t('admin.questions.invite');
  }
}

interface ReadyFacts {
  /** The language records against a template. */
  template: boolean;
  /** Bibles, guides or notes are offered to its team (recommended for it). */
  helps: boolean;
  /** It has a way of checking (a flow, even one with no checks). */
  flow: boolean;
  /** People given a role that translates in this language (`languageTranslators`). */
  translators: number;
  /** An invite was issued for it (someone may be about to join). */
  invited: boolean;
}

export interface Readiness {
  /** Per question, in QUESTIONS order. */
  done: boolean[];
  /** The first question not answered yet, or -1 when all are. */
  current: number;
  /**
   * Ready for translators: something to record, a way to check it, and
   * someone to do it. What helps them is offered, never required: a team
   * can start without a Bible chosen (they still explore any Bible).
   */
  ready: boolean;
}

export function readiness(f: ReadyFacts): Readiness {
  const people = f.translators > 0 || f.invited;
  const done = [f.template, f.helps, f.flow, people];
  return { done, current: done.findIndex((d) => !d), ready: f.template && f.flow && people };
}

/**
 * The people who translate in a language: whoever holds Translate there
 * (at the language or the organization), not counting those who run the
 * team (Assign Work), who hold it too.
 */
export function translatorsOf(org: OrgState | null, languageId: string): string[] {
  return [...languagePeople(org, languageId).values()]
    .filter((p) => p.privileges.has('translate') && !p.privileges.has('assign_work'))
    .map((p) => p.profileId)
    .sort();
}

/**
 * People given a role that translates in this language itself (not the
 * organization's translators, who cover every language): whether someone
 * was invited for it yet.
 */
export function languageTranslators(org: OrgState | null, languageId: string): string[] {
  if (!org) return [];
  const out = new Set<string>();
  for (const [profileId, scopes] of Object.entries(org.members)) {
    for (const m of Object.values(scopes)) {
      if (m.removed.value !== false || m.scope.level !== 'language' || m.scope.languageId !== languageId) continue;
      const role = org.roles[m.roleId.value];
      if (role && !role.retired && role.privileges.value?.includes('translate')) out.add(profileId);
    }
  }
  return [...out].sort();
}

/** Was an invite issued for this language? */
export function invitedTo(org: OrgState | null, languageId: string): boolean {
  return Object.values(org?.invites ?? {}).some((i) => !!i.roleId && i.scope.level === 'language' && i.scope.languageId === languageId);
}

// ---- what they record ---------------------------------------------------------------

/** What a template divides the work into, in an admin's words. */
export type RecordKind = 'stories' | 'chapters' | 'books' | 'outline';

export function recordKind(doc: TemplateDoc | null | undefined): RecordKind | null {
  if (!doc) return null;
  if (doc.structure === 'outline') return 'outline';
  // A template@2 breaks up each book its own way: passages anywhere read as stories.
  const divides = new Set(templateBooks(doc).map((b) => b.divide));
  if (divides.has('passages')) return 'stories';
  if (divides.has('chapters')) return 'chapters';
  if (divides.has('book')) return 'books';
  return doc.format === 'template@2' ? 'chapters' : null;
}

/** What a template divides the work into, as a choice's title: "Bible stories". */
function recordTitle(kind: RecordKind): string {
  switch (kind) {
    case 'stories': return t('admin.record.stories');
    case 'chapters': return t('admin.record.chapters');
    case 'books': return t('admin.record.books');
    case 'outline': return t('admin.record.outline');
  }
}


/** Which part of the Bible a language's books are, as the testament pills read it. */
export function scopeOfBooks(doc: TemplateDoc | null | undefined, books: readonly string[] | undefined): LanguageScope {
  if (!doc?.bible || books === undefined) return 'all';
  const same = (a: readonly string[], b: readonly string[] | undefined) => !!b && a.length === b.length && a.every((x) => b.includes(x));
  if (same(books, booksInScope(doc, 'nt'))) return 'nt';
  if (same(books, booksInScope(doc, 'ot'))) return 'ot';
  if (same(books, doc.bible.books.map((b) => b.book))) return 'all';
  return 'custom';
}

/** "New Testament", or for chosen books "Luke and Acts" / "5 books". */
export function scopeLabel(scope: LanguageScope, books: readonly string[] = []): string {
  if (scope !== 'custom') return languageScopeLabel(scope);
  const sorted = [...books].sort((a, b) => canonIndex(a) - canonIndex(b)).map(bookNameOf);
  if (sorted.length === 0) return t('admin.record.noBooks');
  if (sorted.length <= 2) return joinAnd(sorted);
  return t('admin.record.someBooks', { count: sorted.length });
}

/**
 * "FIA passages (English) · New Testament" for the checklist and the language
 * page: the template by the name its own page gives it (one name each,
 * decision 138), or what it divides the work into ("Bible stories") when it
 * has none.
 */
export function recordSummary(doc: TemplateDoc | null | undefined, books: readonly string[] | undefined, name?: string): string {
  const kind = recordKind(doc);
  if (!kind) return name ?? t('admin.record.chosen');
  if (kind === 'outline') return name ?? doc?.name ?? t('admin.record.ownList');
  return `${name || recordTitle(kind)} · ${scopeLabel(scopeOfBooks(doc, books), books)}`;
}

// ---- who asked, and what helps them ------------------------------------------------------

/** "Asked 10 minutes ago", "Asked just now", "Asked yesterday". */
export function askedAgo(createdAt: string | undefined, now: number): string {
  const at = createdAt ? Date.parse(createdAt) : NaN;
  if (!Number.isFinite(at)) return t('admin.asked.toJoin');
  const min = Math.max(0, Math.round((now - at) / 60000));
  if (min < 1) return t('admin.asked.justNow');
  if (min < 60) return t('admin.asked.minutes', { count: min });
  const h = Math.round(min / 60);
  if (h < 24) return t('admin.asked.hours', { count: h });
  const d = Math.round(h / 24);
  return d === 1 ? t('admin.asked.yesterday') : t('admin.asked.days', { count: d });
}

/**
 * "Amharic and English Bibles · FIA guides in French", or what is missing.
 * A guide is its short name, with the language it is in when it says one.
 */
export function helpsSummary(bibleLanguages: readonly string[], guides: readonly (string | { name: string; language: string })[], notes: number): string {
  const parts: string[] = [];
  if (bibleLanguages.length) parts.push(t('admin.helps.bibles', { count: bibleLanguages.length, languages: joinAnd(bibleLanguages) }));
  const plain = guides.filter((g): g is string => typeof g === 'string');
  if (plain.length) parts.push(t('admin.helps.guides', { names: joinAnd(plain) }));
  // One guide in two languages reads as one part: "FIA guides in French and English".
  const inLanguages = new Map<string, string[]>();
  for (const g of guides) if (typeof g !== 'string') inLanguages.set(g.name, [...(inLanguages.get(g.name) ?? []), g.language]);
  for (const [name, languages] of inLanguages) parts.push(t('admin.helps.guidesIn', { name, languages: joinAnd(languages) }));
  if (notes) parts.push(t('admin.helps.notes', { count: notes }));
  return parts.length ? parts.join(' · ') : t('admin.helps.nothing');
}
