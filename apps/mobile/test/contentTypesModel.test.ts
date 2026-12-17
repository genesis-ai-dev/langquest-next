import { CONTENT_TYPES } from '@langquest-next/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { typeRows } from '../src/reference/contentTypesModel';

// Which types of reference material phones may download (docs/offline-content-plan.md section 4):
// what each level's switches show and what a tap writes.

const reg = (value: boolean) => ({ value, hlc: '001800000000000:000000:dA', eventId: 'e' });
const row = (rows: ReturnType<typeof typeRows>, id: string) => rows.find((r) => r.id === id)!;

describe('the switches for what phones may download', () => {
  it('shows the organization its own switches, whatever a language says', () => {
    const rows = typeRows('org', { contentTypes: { 'bible-audio': reg(false) } }, { contentTypes: { guides: reg(false) } });
    expect(rows.map((r) => r.id)).toEqual(CONTENT_TYPES.map((t) => t.id));
    expect(row(rows, 'bible-audio')).toEqual({ id: 'bible-audio', on: false, locked: false, next: true });
    expect(row(rows, 'guides')).toEqual({ id: 'guides', on: true, locked: false, next: false });
    // The organization offers videos until its admin turns them off; each language turns them on for itself.
    expect(row(rows, 'videos').on).toBe(true);
  });

  it('shows a language what its team is offered, and locks what the organization turned off', () => {
    const rows = typeRows('language', { contentTypes: { 'bible-audio': reg(false) } }, { contentTypes: { 'bible-audio': reg(true), guides: reg(false) } });
    expect(row(rows, 'bible-audio')).toEqual({ id: 'bible-audio', on: false, locked: true, next: false });
    expect(row(rows, 'guides')).toEqual({ id: 'guides', on: false, locked: false, next: true });
    expect(row(rows, 'bible-text')).toEqual({ id: 'bible-text', on: true, locked: false, next: false });
    expect(row(rows, 'videos')).toEqual({ id: 'videos', on: false, locked: false, next: true });
  });

  it('reads the videos setting it replaces', () => {
    const was = { videoDownloads: { value: 'person' as const, hlc: '001800000000000:000000:dA', eventId: 'v' } };
    expect(row(typeRows('language', null, was), 'videos')).toEqual({ id: 'videos', on: true, locked: false, next: false });
  });

  it('has a name in the catalog for every type core defines', () => {
    const en = JSON.parse(readFileSync(join(import.meta.dirname, '../src/i18n/en.json'), 'utf8')) as Record<string, unknown>;
    const at = (key: string) => key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en);
    for (const type of CONTENT_TYPES) expect(typeof at(type.nameKey), type.nameKey).toBe('string');
  });
});
