// What one check's page writes (checks/oneCheckActions.ts): a check named by the
// app follows its languages when a step's language changes, whatever words its
// name was saved in, and a name someone typed stays.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { commands, DEFAULT_KINDS, deriveFlow, foldLanguage, HlcClock, type AnyEvent, type EventSpec } from '@langquest-next/core';
import { oneCheckActions } from '../src/checks/oneCheckActions';
import { rowsOf } from '../src/checks/model';
import { addCatalog, showLanguage, t } from '../src/i18n';
import { deriveKinds } from '../src/i18n/coreText';
import type { Ctx } from '../src/shell/ctx';

vi.mock('../src/diagnostics/report', () => ({ failureMessage: (_where: string, e: unknown) => String(e) }));
vi.mock('expo-crypto', () => ({ randomUUID: () => randomUUID() }));

/** The names of the checks written when the back translation, checked by a check saved as `saved`, is set to go into French. */
function renamed(saved: string): string[] {
  const clock = new HlcClock('d', () => 1_700_000_000_000);
  const log: AnyEvent[] = [];
  const run = (specs: EventSpec[]) => {
    for (const s of specs) log.push({ id: s.id, type: s.type, orgId: 'o', streamId: 'L1', actorId: 'admin', deviceId: 'd', hlc: clock.next(), payload: s.payload } as AnyEvent);
  };
  const bt = DEFAULT_KINDS.find((k) => k.id === 'bt')!;
  const c = commands(foldLanguage(log));
  run(c.copyFlow({ commandId: 'flow', name: 'Checks', kinds: DEFAULT_KINDS, steps: [{ kindIds: ['bt'] }] }));
  run(c.defineKind({ commandId: 'own', kindId: 'own', name: saved, description: '', usualReviewer: '' }));
  run(c.defineKind({ commandId: 'bt', kindId: 'bt', name: bt.name, description: bt.description, usualReviewer: bt.usualReviewer, produces: { ...bt.produces!, checkedBy: 'own' } }));
  const state = foldLanguage(log);
  const written: EventSpec[] = [];
  const ctx = { language: { state, languageId: 'L1' }, session: { actorId: 'admin' }, toast: () => undefined, act: async (specs: EventSpec[]) => { written.push(...specs); } } as unknown as Ctx;
  addCatalog('fr', JSON.parse(readFileSync(join(import.meta.dirname, '../src/i18n/fr.json'), 'utf8')) as object);
  showLanguage('fr');
  try {
    const known = deriveKinds(state);
    const kind = known.find((k) => k.id === 'bt')!;
    oneCheckActions(ctx, { kindId: 'bt', kind, known, rows: rowsOf(deriveFlow(state).steps), i: 0, name: kind.name, language: 'Kabwa' }).setInto({ name: t('uiLanguage.names.fr') });
  } finally { showLanguage('en'); }
  return written.flatMap((s) => (s.type === 'v1.ReviewKindDefined' && (s.payload as { kindId: string }).kindId === 'own' ? [(s.payload as { name: string }).name] : []));
}

describe('a back translation\'s own check, when its language changes in French', () => {
  it.each(['rétrotraduction de Kabwa vers Anglais', 'rétrotraduction de Kabwa vers anglais', 'rétrotraduction de Kabwa vers l’anglais', 'la rétrotraduction de Kabwa vers l’anglais'])('is named again when it was saved as "Vérifier %s"', (made) => {
    expect(renamed(`Vérifier ${made}`)).toEqual(['Vérifier la rétrotraduction de Kabwa vers le français']);
  });

  it('keeps a name someone typed', () => {
    expect(renamed('Écoute des anciens')).toEqual([]);
  });
});
