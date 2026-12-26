// A check's team is called by the check's name in the language showing, on
// every line that names the team, though the name was saved in the language of
// whoever put its people there (LAN-654). An organization's own check and an
// older team keep the name someone typed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  commands, derivePassage, foldLanguage, HlcClock, languageLines, passageLine, recordTimeline,
  type AnyEvent, type EventSpec, type LanguageState
} from '@langquest-next/core';
import { addCatalog, showLanguage } from '../src/i18n';
import { deriveKinds, passageSummary } from '../src/i18n/coreText';
import { teamSteps } from '../src/passage/pathModel';
import { askButtonLabel, recordPathInput, sentText } from '../src/passage/recordModel';
import { describeEntry, sendTargetLabel } from '../src/passage/recordTextModel';
import { teamNameIn, usualTargetFor } from '../src/passage/sendTarget';
import { ID, passageWorld, unitOf } from './passageWorld';

/** The world's language with more on its record, written by its coordinator. */
function adding(state: LanguageState, specs: EventSpec[]): LanguageState {
  const clock = new HlcClock('later', () => 4_000_000_000_000);
  return foldLanguage(specs.map((s) => ({
    id: s.id, type: s.type, orgId: 'o', streamId: 'alpha', actorId: ID.COORD, deviceId: 'later', hlc: clock.next(), payload: s.payload
  }) as AnyEvent), structuredClone(state));
}

/** What `read` gives with the app in `code`. */
function inLanguage<T>(code: string, read: () => T): T {
  addCatalog(code, JSON.parse(readFileSync(join(import.meta.dirname, `../src/i18n/${code}.json`), 'utf8')) as object);
  showLanguage(code);
  try { return read(); } finally { showLanguage('en'); }
}

/** Every line that names the peer check's team to P-ASIDE's translator: sending to it, then once it was asked. */
function lines() {
  const w = passageWorld();
  const unitId = unitOf('P-ASIDE');
  const me = ID.TRANS;
  const name = w.nameFor('TRANS');
  const kinds = deriveKinds(w.state);
  const target = usualTargetFor(w.state, w.org, { languageId: w.languageId, kindId: 'peer', me, lines: languageLines(w.state) })!;
  expect(target).toMatchObject({ teamId: 'check:peer' });
  // The name on the record is English: the coordinator who put its people there had the app in English.
  expect(w.state.teams['check:peer']!.name.value).toBe('Peer check');

  const asked = adding(w.state, commands(w.state).ask({ commandId: 'ask', unitId, what: 'review', kindId: 'peer', teamId: 'check:peer' }));
  const p = derivePassage(asked, unitId);
  const entry = recordTimeline(asked, p).find((e) => e.type === 'request' && e.request.teamId === 'check:peer')!;
  const row = teamSteps(recordPathInput({ p, kinds, me, name, teamName: teamNameIn(asked, kinds) })).find((r) => r.kindId === 'peer')!;
  return {
    button: askButtonLabel({ target, kindId: 'peer', kinds, name }),
    toast: sentText(target, sendTargetLabel(target, name)),
    row: row.status,
    history: describeEntry(entry, { p, kinds, name, anchor: () => '' }).title,
    list: passageSummary(passageLine(p), kinds, me, name)
  };
}

describe('a check\'s team, saved in English', () => {
  it('reads as before in English', () => {
    expect(lines()).toEqual({
      button: 'Ask the Peer check team',
      toast: 'Sent to the Peer check team — anyone on it will see it on My Work',
      row: 'asked the Peer check team',
      history: 'Asked the Peer check team for Peer check',
      list: 'Waiting on Peer Check · Peer Check'
    });
  });

  it.each([['fr', 'Vérification par un pair'], ['zh-Hans', '同伴检查']])('is named in the reader\'s language on every line (%s)', (code, check) => {
    for (const [where, line] of Object.entries(inLanguage(code, lines))) {
      expect(line.toLowerCase(), where).toContain(check.toLowerCase());
      expect(line, where).not.toContain('Peer');
    }
  });
});

describe('a name someone typed', () => {
  const w = passageWorld();
  const named = (state: LanguageState, teamId: string) => inLanguage('fr', () => teamNameIn(state, deriveKinds(state))(teamId));

  it('stays on the team of an organization\'s own check, by the name the check has now', () => {
    const kind = (name: string, id: string) => ({ id, type: 'v1.ReviewKindDefined', payload: { kindId: 'elders', name, description: '', usualReviewer: '' } }) as EventSpec;
    const made = adding(w.state, [kind('Elders listen', 'k1'), { id: 't1', type: 'v1.ReviewTeamDefined', payload: { teamId: 'check:elders', name: 'Elders listen' } }]);
    expect(named(made, 'check:elders')).toBe('Elders listen');
    expect(named(adding(made, [kind('Elders and youth listen', 'k2')]), 'check:elders')).toBe('Elders and youth listen');
  });

  it('stays on an older team, and on the team of a check this language does not know', () => {
    const state = adding(w.state, [
      { id: 't2', type: 'v1.ReviewTeamDefined', payload: { teamId: 'old', name: 'Community team' } },
      { id: 't3', type: 'v1.ReviewTeamKindSet', payload: { teamId: 'old', kindId: 'community' } },
      { id: 't4', type: 'v1.ReviewTeamDefined', payload: { teamId: 'check:gone', name: 'Night readers' } }
    ]);
    expect(named(state, 'old')).toBe('Community team');
    expect(named(state, 'check:gone')).toBe('Night readers');
    expect(named(state, 'nobody')).toBeUndefined();
  });
});
