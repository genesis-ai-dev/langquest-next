// A count of one takes the singular in the languages that need it: the
// language row's progress line (src/org/orgAdmin.ts `progressLine`) and a
// review step's line in Reports → Flow (src/reports/labels.ts
// `flowCountText`). The nightly films' frame check held French and Spanish
// videos for "1 terminés", "1 listos" and "1 passés" (LAN-295).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addCatalog, showLanguage } from '../src/i18n';
import { progressLine } from '../src/org/orgAdmin';
import { flowCountText } from '../src/reports/labels';

const inLanguage = <T>(code: 'fr' | 'es', run: () => T): T => {
  addCatalog(code, JSON.parse(readFileSync(join(import.meta.dirname, `../src/i18n/${code}.json`), 'utf8')) as object);
  showLanguage(code);
  try {
    return run();
  } finally {
    showLanguage('en');
  }
};

describe('a count of one says the singular', () => {
  it('in the language row of the organization', () => {
    expect(inLanguage('fr', () => progressLine({ total: 5, recorded: 2, done: 1 }))).toBe('2 sur 5 enregistrés · 1 terminé');
    expect(inLanguage('fr', () => progressLine({ total: 5, recorded: 3, done: 2 }))).toBe('3 sur 5 enregistrés · 2 terminés');
    expect(inLanguage('es', () => progressLine({ total: 5, recorded: 2, done: 1 }))).toBe('2 de 5 grabados · 1 listo');
    expect(inLanguage('es', () => progressLine({ total: 5, recorded: 3, done: 2 }))).toBe('3 de 5 grabados · 2 listos');
    expect(progressLine({ total: 5, recorded: 2, done: 1 })).toBe('2 of 5 recorded · 1 done');
  });

  it('in each review step of Reports → Flow, for each count on its own', () => {
    expect(inLanguage('fr', () => flowCountText(1, 0))).toBe('1 passé');
    expect(inLanguage('fr', () => flowCountText(1, 1))).toBe('1 passé · 1 en attente');
    expect(inLanguage('fr', () => flowCountText(3, 2))).toBe('3 passés · 2 en attente');
    expect(inLanguage('es', () => flowCountText(1, 1))).toBe('1 pasó · 1 espera');
    expect(inLanguage('es', () => flowCountText(2, 3))).toBe('2 pasaron · 3 esperan');
    expect(flowCountText(4, 0)).toBe('4 cleared');
    expect(flowCountText(1, 2)).toBe('1 cleared · 2 waiting');
  });
});
