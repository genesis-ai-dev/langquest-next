import { CommandError, commands, type EventSpec } from '../src/commands';
import type { AnyEvent, EventPayloads, EventType } from '../src/events';
import { keyTermFieldsFor, keyTermFieldValues, type KeyTermField } from '../src/keyTermFields';
import { keyTermView } from '../src/materials';
import { EVENT_PRIVILEGE, emptyOrgState, foldOrg, ORG_EVENT_TYPES } from '../src/org';
import { foldLanguage } from '../src/reducer';
import { emptyLanguageState, type LanguageState } from '../src/state';
import { validateEvent } from '../src/validate';
import { buildFixture, buildStep11Fixture } from './fixtures';

/**
 * Why: Caleb (2026-11-30) wants a small set of key-word fields by default,
 * and organizations and languages adding their own, with admins choosing
 * which show. Two admins or two translators change these offline, so each
 * must fold the same on every phone in any order, and a value must never
 * be lost because someone else changed another field or item.
 */
const base = (): LanguageState => foldLanguage([...buildFixture(), ...buildStep11Fixture()].filter((e) => e.parentEventId === undefined), emptyLanguageState());
let n = 0;
const at = (s: EventSpec, actorId = 't1', hlc = `${900000000000000 + n++}:000000:dB`): AnyEvent =>
  ({ ...s, orgId: 'o', streamId: 'L1', actorId, deviceId: 'dB', hlc }) as AnyEvent;
const orgEvent = <T extends EventType>(id: string, type: T, payload: EventPayloads[T], hlc: string): AnyEvent =>
  ({ id, type, payload, orgId: 'o', streamId: '_org', actorId: 'lead', deviceId: 'dA', hlc }) as AnyEvent;
const ids = (fields: KeyTermField[]) => fields.map((f) => f.fieldId);

describe('key-word fields', () => {
  it('every language starts with the built-in fields, all shown', () => {
    const fields = keyTermFieldsFor(undefined, undefined);
    expect(ids(fields)).toEqual(['recording', 'definition', 'picture', 'properNoun', 'status', 'otherForms', 'notes', 'linkNotes', 'history']);
    expect(fields.every((f) => f.shown && f.shownBy === 'default')).toBe(true);
    expect(fields.find((f) => f.fieldId === 'status')!.options.map((o) => o.optionId)).toEqual(['preferred', 'inUse', 'doNotUse']);
  });

  it('the organization adds and hides fields; a language follows it until it says otherwise', () => {
    const org = foldOrg([
      orgEvent('a', 'v1.OrgKeyTermFieldDefined', { fieldId: 'f-pos', name: 'Part of speech', kind: 'choice' }, '900000000000001:000000:dA'),
      orgEvent('b', 'v1.OrgKeyTermFieldOptionSet', { fieldId: 'f-pos', optionId: 'o-verb', label: 'Verb', removed: false }, '900000000000003:000000:dA'),
      orgEvent('c', 'v1.OrgKeyTermFieldOptionSet', { fieldId: 'f-pos', optionId: 'o-noun', label: 'Noun', removed: false }, '900000000000002:000000:dA'),
      orgEvent('d', 'v1.OrgKeyTermFieldShown', { fieldId: 'status', shown: false }, '900000000000004:000000:dA')
    ], emptyOrgState()).keyTermFields;
    const orgView = keyTermFieldsFor(org, null);
    expect(ids(orgView)).toEqual(['recording', 'definition', 'picture', 'properNoun', 'status', 'otherForms', 'f-pos', 'notes', 'linkNotes', 'history']);
    expect(orgView.find((f) => f.fieldId === 'f-pos')).toMatchObject({ name: 'Part of speech', kind: 'choice', source: 'organization', options: [{ optionId: 'o-noun', label: 'Noun' }, { optionId: 'o-verb', label: 'Verb' }] });
    expect(orgView.find((f) => f.fieldId === 'status')).toMatchObject({ shown: false, shownBy: 'organization' });

    const s = base();
    const lang = foldLanguage([
      ...commands(s).showKeyTermField({ commandId: 'x', fieldId: 'status', state: 'shown' }),
      ...commands(s).showKeyTermField({ commandId: 'y', fieldId: 'f-pos', state: 'hidden' }),
      ...commands(s).defineKeyTermField({ commandId: 'z', fieldId: 'f-gender', name: 'Gender', kind: 'text' })
    ].map((e) => at(e, 'lead')), s);
    const langView = keyTermFieldsFor(org, lang.keyTermFields);
    expect(langView.find((f) => f.fieldId === 'status')).toMatchObject({ shown: true, shownBy: 'language', orgShown: false });
    expect(langView.find((f) => f.fieldId === 'f-pos')).toMatchObject({ shown: false, shownBy: 'language', orgShown: true });
    expect(langView.find((f) => f.fieldId === 'f-gender')).toMatchObject({ source: 'language', shown: true });
    expect(ids(langView).indexOf('f-pos')).toBeLessThan(ids(langView).indexOf('f-gender'));

    // Following the organization again.
    const back = foldLanguage(commands(lang).showKeyTermField({ commandId: 'w', fieldId: 'status', state: 'inherit' }).map((e) => at(e, 'lead')), lang);
    expect(keyTermFieldsFor(org, back.keyTermFields).find((f) => f.fieldId === 'status')).toMatchObject({ shown: false, shownBy: 'organization' });
  });

  it('a word keeps the latest value per field, items one by one, and every change for its history', () => {
    const s = base();
    const c = () => commands(s);
    const events = [
      ...c().setKeyTermValue({ commandId: 'a', termId: 'kt-sarx', fieldId: 'definition', value: ' The body ' }),
      ...c().setKeyTermItem({ commandId: 'b', termId: 'kt-sarx', fieldId: 'otherForms', item: 'sarkos', on: true }),
      ...c().setKeyTermItem({ commandId: 'c', termId: 'kt-sarx', fieldId: 'otherForms', item: 'sarki', on: true })
    ].map((e) => at(e));
    const one = foldLanguage(events, s);
    const later = foldLanguage([
      ...commands(one).setKeyTermValue({ commandId: 'd', termId: 'kt-sarx', fieldId: 'definition', value: 'Body, or human nature' }),
      ...commands(one).setKeyTermItem({ commandId: 'e', termId: 'kt-sarx', fieldId: 'otherForms', item: 'sarkos', on: false })
    ].map((e) => at(e, 'r1')), one);
    const fields = keyTermView(later, 'kt-sarx')!.fields;
    expect(fields.values['definition']).toMatchObject({ value: 'Body, or human nature', actorId: 'r1' });
    expect(fields.items['otherForms']).toEqual(['sarki']);
    expect(fields.history.map((h) => h.value ?? `${h.item}:${String(h.on)}`)).toEqual(['sarkos:false', 'Body, or human nature', 'sarki:true', 'sarkos:true', 'The body']);
  });

  it('folds to the same state in any order and when repeated', () => {
    const s = base();
    const events = [
      ...commands(s).setKeyTermValue({ commandId: 'a', termId: 'kt-logos', fieldId: 'definition', value: 'one' }),
      ...commands(s).setKeyTermValue({ commandId: 'b', termId: 'kt-logos', fieldId: 'definition', value: 'two' }),
      ...commands(s).setKeyTermItem({ commandId: 'c', termId: 'kt-logos', fieldId: 'f-pos', item: 'o-noun', on: true }),
      ...commands(s).defineKeyTermField({ commandId: 'd', fieldId: 'f-x', name: 'X', kind: 'choices', options: [{ optionId: 'o-1', label: 'One' }] }),
      ...commands(s).showKeyTermField({ commandId: 'e', fieldId: 'f-x', state: 'hidden' })
    ].map((e, i) => at(e, 't1', `900000000000100:000000:d${i % 2}`));
    const forward = foldLanguage(events, base());
    const reverse = foldLanguage([...events].reverse(), base());
    expect(reverse.keyTerms).toEqual(forward.keyTerms);
    expect(reverse.keyTermFields).toEqual(forward.keyTermFields);
    expect(foldLanguage([...events, ...events], base()).keyTerms).toEqual(forward.keyTerms);
    expect(keyTermFieldValues(forward.keyTerms['kt-logos']!.fieldChanges).values['definition']!.value)
      .toBe(keyTermFieldValues(reverse.keyTerms['kt-logos']!.fieldChanges).values['definition']!.value);
  });

  it('a command that changes nothing appends nothing, and a word or field that is not here is refused', () => {
    const s = base();
    expect(commands(s).setKeyTermItem({ commandId: 'a', termId: 'kt-sarx', fieldId: 'otherForms', item: 'x', on: false })).toEqual([]);
    expect(commands(s).setKeyTermValue({ commandId: 'a', termId: 'kt-sarx', fieldId: 'definition', value: '  ' })).toEqual([]);
    expect(() => commands(s).setKeyTermValue({ commandId: 'a', termId: 'nope', fieldId: 'definition', value: 'x' })).toThrow(CommandError);
    expect(() => commands(s).setKeyTermItem({ commandId: 'a', termId: 'kt-sarx', fieldId: 'otherForms', item: ' ', on: true })).toThrow(CommandError);
    expect(() => commands(s).defineKeyTermField({ commandId: 'a', fieldId: 'status', name: 'Status', kind: 'text' })).toThrow(CommandError);
    expect(() => commands(s).defineKeyTermField({ commandId: 'a', fieldId: 'f-1', name: ' ', kind: 'text' })).toThrow(CommandError);
    expect(() => commands(s).renameKeyTermField({ commandId: 'a', fieldId: 'f-none', name: 'X' })).toThrow(CommandError);
  });

  it('validates every payload, and admins choose fields while whoever fills in key words sets values', () => {
    const ok = at(commands(base()).defineKeyTermField({ commandId: 'a', fieldId: 'f-1', name: 'N', kind: 'words' })[0]!);
    expect(validateEvent(ok)).toBeNull();
    for (const bad of [{ kind: 'number' }, { fieldId: 'status' }, { fieldId: 'picture' }, { fieldId: 'has space' }, { name: '' }]) {
      expect(validateEvent({ ...ok, payload: { ...ok.payload, ...bad } } as AnyEvent), JSON.stringify(bad)).not.toBeNull();
    }
    const value = at({ id: 'v', type: 'v1.KeyTermValueSet', payload: { termId: 't', fieldId: 'definition', value: '' } });
    expect(validateEvent(value)).toBeNull();
    expect(validateEvent({ ...value, payload: { termId: 't', fieldId: 'definition' } } as AnyEvent)).not.toBeNull();
    const shown = at({ id: 's', type: 'v1.KeyTermFieldShown', payload: { fieldId: 'status', state: 'maybe' } } as unknown as EventSpec);
    expect(validateEvent(shown)).not.toBeNull();
    expect(EVENT_PRIVILEGE['v1.KeyTermValueSet']).toBe('fill_reference');
    expect(EVENT_PRIVILEGE['v1.KeyTermItemSet']).toBe('fill_reference');
    expect(EVENT_PRIVILEGE['v1.KeyTermFieldDefined']).toBe('manage_reference');
    expect(EVENT_PRIVILEGE['v1.OrgKeyTermFieldShown']).toBe('manage_reference');
    expect(ORG_EVENT_TYPES).toContain('v1.OrgKeyTermFieldDefined');
    expect(ORG_EVENT_TYPES).not.toContain('v1.KeyTermFieldDefined');
  });
});
