// Key-word fields as the screens show them (docs/decisions/2026-11-30-key-word-fields.md):
// what a switch writes at the organization and in a language, where a field
// may be changed, and how a word's values and changes read.
import { describe, expect, it } from 'vitest';
import { keyTermDefinition, keyTermFieldsFor, keyTermFieldValues, type KeyTermField, type KeyTermFieldChange } from '@langquest-next/core';
import { changeLine, choicesReady, differsFromOrg, editableAt, fieldName, fieldValueLine, isValueField, shownWrite } from '../src/keyTerms/fieldsModel';

const field = (over: Partial<KeyTermField>): KeyTermField => ({
  fieldId: 'f-x', name: 'X', kind: 'text', options: [], source: 'organization', shown: true, shownBy: 'default', orgShown: true, ...over
});
const change = (over: Partial<KeyTermFieldChange>): KeyTermFieldChange => ({ fieldId: 'f-x', actorId: 'a', hlc: '900000000000001:000000:dA', ...over });

describe('key-word fields on screen', () => {
  it('shows the built-in fields that hold a value as rows, and the rest as sections of their own', () => {
    const fields = keyTermFieldsFor(undefined, undefined);
    expect(fields.filter(isValueField).map((f) => f.fieldId)).toEqual(['properNoun', 'status', 'otherForms']);
    expect(fieldName(fields.find((f) => f.fieldId === 'notes')!)).toBe('Notes on this word');
    expect(isValueField(field({ source: 'language' }))).toBe(true);
  });

  it('a switch at the organization says shown or hidden for every language', () => {
    expect(shownWrite(field({ shown: true }), false)).toEqual({ to: 'org', payload: { fieldId: 'f-x', shown: false } });
    expect(shownWrite(field({ shown: false }), false)).toEqual({ to: 'org', payload: { fieldId: 'f-x', shown: true } });
  });

  it('a switch in a language differs from the organization, or follows it again when it matches', () => {
    // The organization shows it; the language hides it.
    expect(shownWrite(field({ shown: true, orgShown: true }), true)).toEqual({ to: 'language', payload: { fieldId: 'f-x', state: 'hidden' } });
    // Hidden here only: turning it on again follows the organization.
    expect(shownWrite(field({ shown: false, orgShown: true, shownBy: 'language' }), true)).toEqual({ to: 'language', payload: { fieldId: 'f-x', state: 'inherit' } });
    // The organization hides it; the language shows it.
    expect(shownWrite(field({ shown: false, orgShown: false }), true)).toEqual({ to: 'language', payload: { fieldId: 'f-x', state: 'shown' } });
    // A language's own field has no organization to follow.
    expect(shownWrite(field({ source: 'language', shown: false, orgShown: true }), true)).toEqual({ to: 'language', payload: { fieldId: 'f-x', state: 'shown' } });
    expect(differsFromOrg(field({ shown: false, orgShown: true }))).toBe(true);
    expect(differsFromOrg(field({ source: 'language', shown: false, orgShown: true }))).toBe(false);
  });

  it('a field is changed only where it was made', () => {
    expect(editableAt(field({ source: 'organization' }), false)).toBe(true);
    expect(editableAt(field({ source: 'organization' }), true)).toBe(false);
    expect(editableAt(field({ source: 'language' }), true)).toBe(true);
    expect(editableAt(field({ source: 'builtIn' }), false)).toBe(false);
    expect(choicesReady('choice', 'Part of speech', [{ optionId: 'o', label: ' ' }])).toBe(false);
    expect(choicesReady('choice', 'Part of speech', [{ optionId: 'o', label: 'Noun' }])).toBe(true);
    expect(choicesReady('text', ' ', [])).toBe(false);
  });

  it("reads a word's values as one line, and each change as one line", () => {
    const pos = field({ kind: 'choice', options: [{ optionId: 'o-n', label: 'Noun' }, { optionId: 'o-v', label: 'Verb' }] });
    const tags = field({ fieldId: 'f-t', kind: 'choices', options: [{ optionId: 'o-a', label: 'Old' }, { optionId: 'o-b', label: 'New' }] });
    const links = field({ fieldId: 'f-l', kind: 'words' });
    const values = keyTermFieldValues({
      e1: change({ value: 'o-v' }),
      e2: change({ fieldId: 'f-t', item: 'o-b', on: true }),
      e3: change({ fieldId: 'f-l', item: 'kt-2', on: true, hlc: '900000000000002:000000:dA' }),
      e4: change({ fieldId: 'status', value: 'doNotUse' })
    });
    const names = (id: string) => (id === 'kt-2' ? 'grace' : null);
    expect(fieldValueLine(pos, values, names)).toBe('Verb');
    expect(fieldValueLine(tags, values, names)).toBe('New');
    expect(fieldValueLine(links, values, names)).toBe('grace');
    const status = keyTermFieldsFor(undefined, undefined).find((f) => f.fieldId === 'status')!;
    expect(fieldValueLine(status, values, names)).toBe('Do not use');
    expect(changeLine(pos, change({ value: 'o-n' }), names)).toBe('Noun');
    expect(changeLine(pos, change({ value: '' }), names)).toBe('Cleared');
    expect(changeLine(links, change({ item: 'kt-2', on: false }), names)).toBe('Removed grace');
  });

  it('a definition set on the word wins over the meaning written when it was made', () => {
    const empty = keyTermFieldValues({});
    expect(keyTermDefinition({ gloss: 'Body', fields: empty })).toBe('Body');
    expect(keyTermDefinition({ gloss: 'Body', fields: keyTermFieldValues({ e: change({ fieldId: 'definition', value: 'Human nature' }) }) })).toBe('Human nature');
  });
});
