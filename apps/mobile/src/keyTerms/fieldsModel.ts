// Key-word fields as the screens show them (docs/decisions/2026-11-30-key-word-fields.md):
// a field's name and icon, what a word holds in it, and what a switch on
// the Key word fields page writes at the organization or in a language.
// What the fields are, and their values, is core's (keyTermFields.ts).
import { keyTermFieldsFor, type KeyTermField, type KeyTermFieldChange, type KeyTermFieldKind, type KeyTermFieldLanguageSay, type KeyTermFieldValues, type KeyTermView, type LanguageState, type OrgState } from '@langquest-next/core';
import { t } from '../i18n';
import type { IconName } from '../ui/kit';

/** Fields a word holds a value in, shown as rows; Recording, the notes and History are sections of their own. */
export const VALUE_FIELDS: ReadonlySet<string> = new Set(['properNoun', 'status', 'otherForms']);

export const isValueField = (f: KeyTermField): boolean => f.source !== 'builtIn' || VALUE_FIELDS.has(f.fieldId);

/** Every field of the open language's key words (or the organization's, with no language), in the order a word shows them. */
export function fieldsAt(org: OrgState | null | undefined, language: LanguageState | null | undefined, languageView: boolean): KeyTermField[] {
  return keyTermFieldsFor(org?.keyTermFields, languageView ? (language?.keyTermFields ?? { defs: {}, shown: {} }) : null);
}

/** Whether a language's words show a field (every field shows until someone hides it). */
export function shows(fields: readonly KeyTermField[], fieldId: string): boolean {
  return fields.find((f) => f.fieldId === fieldId)?.shown ?? true;
}

export function fieldName(f: Pick<KeyTermField, 'fieldId' | 'name' | 'source'>): string {
  if (f.source !== 'builtIn') return f.name;
  switch (f.fieldId) {
    case 'recording': return t('keyWordFields.builtIn.recording');
    case 'definition': return t('keyWordFields.builtIn.definition');
    case 'properNoun': return t('keyWordFields.builtIn.properNoun');
    case 'status': return t('keyWordFields.builtIn.status');
    case 'otherForms': return t('keyWordFields.builtIn.otherForms');
    case 'notes': return t('keyWordFields.builtIn.notes');
    case 'history': return t('keyWordFields.builtIn.history');
    default: return f.fieldId;
  }
}

export function fieldIcon(f: Pick<KeyTermField, 'fieldId' | 'kind' | 'source'>): IconName {
  if (f.source === 'builtIn') {
    const icons: Record<string, IconName> = { recording: 'mic', definition: 'book', properNoun: 'user', status: 'star', otherForms: 'layers', notes: 'chat', history: 'history' };
    return icons[f.fieldId] ?? 'list';
  }
  return kindIcon(f.kind as KeyTermFieldKind);
}

export function kindIcon(kind: KeyTermFieldKind): IconName {
  return kind === 'text' ? 'edit' : kind === 'choice' ? 'list' : kind === 'choices' ? 'check' : 'link';
}

export function kindName(kind: KeyTermFieldKind): string {
  return kind === 'text' ? t('keyWordFields.kind.text') : kind === 'choice' ? t('keyWordFields.kind.choice')
    : kind === 'choices' ? t('keyWordFields.kind.choices') : t('keyWordFields.kind.words');
}

/** A choice's name: Status's from the catalog, an added field's as its admin wrote it. */
export function optionName(f: Pick<KeyTermField, 'fieldId'>, o: { optionId: string; label: string }): string {
  if (f.fieldId === 'status') {
    return o.optionId === 'preferred' ? t('keyWordFields.status.preferred') : o.optionId === 'inUse' ? t('keyWordFields.status.inUse') : t('keyWordFields.status.doNotUse');
  }
  return o.label;
}

/** What a word holds in a field, as one line; '' when it holds nothing. `termName` names a linked word. */
export function fieldValueLine(f: KeyTermField, values: KeyTermFieldValues, termName: (termId: string) => string | null): string {
  const value = values.values[f.fieldId]?.value ?? '';
  const items = values.items[f.fieldId] ?? [];
  switch (f.kind) {
    case 'yesNo': return value === 'yes' ? t('common.yes') : value === 'no' ? t('common.no') : '';
    case 'text': return value;
    case 'choice': {
      const o = f.options.find((x) => x.optionId === value);
      return o ? optionName(f, o) : '';
    }
    case 'choices': return f.options.filter((o) => items.includes(o.optionId)).map((o) => optionName(f, o)).join(', ');
    case 'words': return items.map((id) => termName(id)).filter((n): n is string => !!n).join(', ');
    case 'forms': return items.join(', ');
    default: return '';
  }
}

/**
 * One change in a word's history, as a line: the value set ("Preferred",
 * "Body, or human nature"), "Cleared", or an item put on or taken off
 * ("Added sarki", "Taken off sarkos"). `termName` names a linked word.
 */
export function changeLine(f: KeyTermField | undefined, c: KeyTermFieldChange, termName: (termId: string) => string | null): string {
  if (c.value !== undefined) {
    if (c.value === '') return t('keyWordFields.history.cleared');
    if (f?.kind === 'yesNo') return c.value === 'yes' ? t('common.yes') : t('common.no');
    const o = f?.kind === 'choice' ? f.options.find((x) => x.optionId === c.value) : undefined;
    return o && f ? optionName(f, o) : c.value;
  }
  const item = c.item ?? '';
  const o = f && (f.kind === 'choices') ? f.options.find((x) => x.optionId === item) : undefined;
  const name = o && f ? optionName(f, o) : f?.kind === 'words' ? (termName(item) ?? item) : item;
  return c.on ? t('keyWordFields.history.added', { item: name }) : t('keyWordFields.history.removed', { item: name });
}

/** The badge tone of a word's status: the word to use green, one not to use red. */
export function statusTone(value: string | undefined): 'green' | 'red' | 'default' {
  return value === 'preferred' ? 'green' : value === 'doNotUse' ? 'red' : 'default';
}

/** A word's definition: what someone set in the field, else the meaning written when the word was made. */
export function definitionOf(term: Pick<KeyTermView, 'gloss' | 'fields'>): string {
  return term.fields.values['definition']?.value ?? term.gloss;
}

/**
 * What turning a field's switch writes. At the organization: shown or not
 * for every language. In a language: back to following the organization
 * when that is what the switch now says, else the language's own say.
 */
export type FieldShownWrite =
  | { to: 'org'; payload: { fieldId: string; shown: boolean } }
  | { to: 'language'; payload: { fieldId: string; state: KeyTermFieldLanguageSay } };

export function shownWrite(f: KeyTermField, languageView: boolean): FieldShownWrite {
  const on = !f.shown;
  if (!languageView) return { to: 'org', payload: { fieldId: f.fieldId, shown: on } };
  const state: KeyTermFieldLanguageSay = f.source !== 'language' && on === f.orgShown ? 'inherit' : on ? 'shown' : 'hidden';
  return { to: 'language', payload: { fieldId: f.fieldId, state } };
}

/** The language shows or hides this field unlike the organization. */
export const differsFromOrg = (f: KeyTermField): boolean => f.source !== 'language' && f.shown !== f.orgShown;

/** A field may be renamed and its choices changed only where it was made: the organization's at the organization, a language's in it. */
export function editableAt(f: KeyTermField, languageView: boolean): boolean {
  return languageView ? f.source === 'language' : f.source === 'organization';
}

/** One choice as the editor holds it before it is saved. */
export interface ChoiceDraft { optionId: string; label: string }

export function choicesReady(kind: KeyTermFieldKind, name: string, choices: readonly ChoiceDraft[]): boolean {
  if (!name.trim()) return false;
  return kind === 'choice' || kind === 'choices' ? choices.some((c) => c.label.trim()) : true;
}
