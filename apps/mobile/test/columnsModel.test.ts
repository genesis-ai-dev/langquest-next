// Key Words in two columns (docs/decisions/2026-12-01-key-words-in-two-columns.md):
// Caleb (2026-12-01) wants the list as in the 11-30 mockups, a language on
// each side and the linked words beside each word, with + on every row. A
// row's right cell holds only words linked to it, never a chain; + suggests a
// chain's words first and lets a person link them.
import { describe, expect, it } from 'vitest';
import {
  applyLanguageSharedLinkEvent, emptyLanguageSharedLinks, emptyOrgState, foldOrg, type AnyEvent, type EventPayloads, type EventType, type KeyTermView
} from '@langquest-next/core';
import {
  alreadyThere, columnChoices, columnRows, columnWords, defaultColumns, linkIndex, pickColumn, pickOptions, sharedWord, TEAM, teamWord, type ColumnWord
} from '../src/keyTerms/columnsModel';

let n = 0;
const org = <T extends EventType>(type: T, payload: EventPayloads[T]): AnyEvent =>
  ({ id: `e${n}`, type, payload, orgId: 'o', streamId: '_org', actorId: 'lead', deviceId: 'dA', hlc: `${900000000000000 + n++}:000000:dA` }) as AnyEvent;
const abc = (a: string, b: string) => a.localeCompare(b);

const state = foldOrg([
  org('v1.OrgKeyTermDefined', { termId: 'eng-spirit', language: 'eng', term: 'spirit', gloss: 'The Spirit of God' }),
  org('v1.OrgKeyTermDefined', { termId: 'eng-wind', language: 'eng', term: 'wind', gloss: 'Moving air' }),
  org('v1.OrgKeyTermDefined', { termId: 'eng-old', language: 'eng', term: 'old', gloss: '' }),
  org('v1.OrgKeyTermDefined', { termId: 'npi-atma', language: 'npi', term: 'आत्मा', gloss: '' }),
  org('v1.OrgKeyTermDefined', { termId: 'npi-hawa', language: 'npi', term: 'हावा', gloss: '' }),
  org('v1.OrgKeyTermDefined', { termId: 'npi-sas', language: 'npi', term: 'सास', gloss: '' }),
  org('v1.OrgKeyTermArchived', { termId: 'eng-old', archived: true }),
  org('v1.OrgKeyTermLinked', { termId: 'eng-spirit', otherTermId: 'npi-atma', linked: true }),
  org('v1.OrgKeyTermLinked', { termId: 'eng-wind', otherTermId: 'npi-hawa', linked: true }),
  org('v1.OrgKeyTermLinked', { termId: 'eng-wind', otherTermId: 'npi-atma', linked: true }),
  org('v1.OrgKeyTermLinked', { termId: 'eng-wind', otherTermId: 'npi-sas', linked: true }),
  org('v1.OrgKeyTermLinked', { termId: 'eng-wind', otherTermId: 'npi-sas', linked: false })
], emptyOrgState()).sharedKeyTerms!;
const words = Object.keys(state.terms).map((termId) => {
  const t = state.terms[termId]!;
  return { termId, language: t.language.value, term: t.term.value, gloss: t.gloss.value, archived: !!t.archived?.value };
});

const term = (termId: string, word: string, rendering: string, status = ''): KeyTermView => ({
  termId, term: word, gloss: '', unitScope: [], adjustments: [], audioRenderings: [],
  renderings: rendering ? [{ renderingId: `r-${termId}`, rendering, context: '' }] : [],
  fields: { values: status ? { status: { value: status, actorId: 'a', hlc: '1' } } : {}, items: {}, history: [] }
});
const team = [term('ras-sem', 'आत्मा', 'सेम', 'preferred'), term('ras-lung', 'हावा', 'लुङ'), term('ras-none', 'ruach', '')];
const links = emptyLanguageSharedLinks();
let k = 0;
const linkTeam = (termId: string, sharedTermId: string, linked = true) => applyLanguageSharedLinkEvent(links, {
  id: `l${k}`, type: 'v1.KeyTermSharedLinked', payload: { termId, sharedTermId, linked }, orgId: 'o', streamId: 'L1', actorId: 't1', deviceId: 'dB', hlc: `${900000000000100 + k++}:000000:dB`
} as AnyEvent);
linkTeam('ras-sem', 'npi-atma');
linkTeam('ras-lung', 'npi-hawa');

const labels = (ws: readonly ColumnWord[]) => ws.map((w) => w.label);

describe('Key Words in two columns', () => {
  it('offers the shared languages, English first, then the language open', () => {
    expect(columnChoices(words, ['eng', null, 'Not a code'], ['eng'], false)).toEqual(['eng', 'npi']);
    expect(columnChoices(words, [], ['eng'], true)).toEqual(['eng', 'npi', TEAM]);
  });

  it('opens a language on the shared language its words link to most, and its own words on the right', () => {
    const choices = columnChoices(words, [], ['eng'], true);
    expect(defaultColumns(words, links, choices, true)).toEqual(['npi', TEAM]);
    // In the organization: its two shared languages.
    expect(defaultColumns(words, undefined, columnChoices(words, [], ['eng'], false), false)).toEqual(['eng', 'npi']);
  });

  it('the same language on both sides swaps them', () => {
    expect(pickColumn(['eng', 'npi'], 0, 'npi')).toEqual(['npi', 'eng']);
    expect(pickColumn(['eng', 'npi'], 1, TEAM)).toEqual(['eng', TEAM]);
  });

  it('a row holds its word and only the words linked to it, never a chain, and none taken out of the list', () => {
    const index = linkIndex(state, links);
    const left = columnWords('eng', words, team, abc);
    expect(labels(left)).toEqual(['spirit', 'wind']);
    const { rows, all, noLink } = columnRows(left, columnWords('npi', words, team, abc), index, '', 'all');
    expect(rows.map((r) => [r.left.label, labels(r.right)])).toEqual([['spirit', ['आत्मा']], ['wind', ['आत्मा', 'हावा']]]);
    expect([all, noLink]).toEqual([2, 0]);
    // The team's words: the team's word, else the key term; Preferred travels with it.
    const right = columnWords(TEAM, words, team, abc);
    const npi = columnRows(columnWords('npi', words, team, abc), right, index, '', 'all');
    expect(npi.rows.map((r) => [r.left.label, labels(r.right)])).toEqual([['आत्मा', ['सेम']], ['सास', []], ['हावा', ['लुङ']]]);
    expect(npi.rows[0]!.right[0]!.status).toBe('preferred');
    expect(teamWord(team[2]!).label).toBe('ruach');
    // English beside the team: spirit is linked to सेम only through आत्मा, so its cell is empty.
    expect(columnRows(left, right, index, '', 'all').rows.map((r) => r.right.length)).toEqual([0, 0]);
  });

  it('No link keeps the rows with nothing on the right; search finds a word on either side', () => {
    const index = linkIndex(state, links);
    const left = columnWords('npi', words, team, abc);
    const right = columnWords(TEAM, words, team, abc);
    expect(columnRows(left, right, index, '', 'noLink').rows.map((r) => r.left.label)).toEqual(['सास']);
    expect(columnRows(left, right, index, 'लुङ', 'all').rows.map((r) => r.left.label)).toEqual(['हावा']);
    expect(columnRows(columnWords('eng', words, team, abc), columnWords('npi', words, team, abc), index, 'moving AIR', 'all').rows.map((r) => r.left.label)).toEqual(['wind']);
  });

  it('+ suggests the words a chain reaches through a shared word first, then every word, the linked ones ticked', () => {
    const index = linkIndex(state, links);
    const all = new Map([...words.map((w) => sharedWord(w)), ...team.map(teamWord)].map((w) => [w.termId, w]));
    const right = columnWords(TEAM, words, team, abc);
    const [spirit] = columnRows(columnWords('eng', words, team, abc), right, index, '', 'all').rows;
    const { suggested, rest } = pickOptions(spirit!, right, all, index, '');
    expect(suggested.map((o) => [o.word.label, labels(o.via)])).toEqual([['सेम', ['आत्मा']]]);
    expect(rest.map((o) => [o.word.label, o.linked])).toEqual([['ruach', false], ['लुङ', false]]);
    const hawa = columnRows(columnWords('npi', words, team, abc), right, index, '', 'all').rows.find((r) => r.left.termId === 'npi-hawa')!;
    expect(pickOptions(hawa, right, all, index, '').rest.map((o) => [o.word.label, o.linked])).toEqual([['ruach', false], ['लुङ', true], ['सेम', false]]);
  });

  it('Add shows only for a typed word the right column does not have', () => {
    const right = columnWords('npi', words, team, abc);
    expect(alreadyThere(right, ' हावा ')).toBe(true);
    expect(alreadyThere(right, 'वायु')).toBe(false);
    expect(alreadyThere(right, '  ')).toBe(true);
  });
});
