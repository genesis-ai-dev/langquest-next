import { describe, expect, it } from 'vitest';
import { formatDay } from '../src/i18n/format';
import { t } from '../src/i18n';
import { openLinkRows } from '../src/passage/openLinksModel';
import { passageView } from '../src/passage/passageView';
import { ID, passageWorld, unitOf } from './passageWorld';

const w = passageWorld();
const v = passageView(w.state, unitOf('P-SUBMITTED'), w.languageId, 'Alpha');
const now = Date.parse('2026-12-27T12:00:00Z');
const later = '2027-01-10T12:00:00Z';
const link = (id: string, over: object = {}) => ({
  id, takeId: v.p.latest!.takeId, kindId: 'peer', label: null, createdBy: ID.TRANS, expiresAt: later, revokedAt: null, ...over
});
const rows = (links: ReturnType<typeof link>[], me: string, assigns: boolean) => openLinkRows(links, { v, me, name: w.nameFor('TRANS'), assigns, now });

describe('the open review links a person may close (openLinksModel.ts)', () => {
  const links = [link('mine'), link('theirs', { createdBy: ID.COORD }), link('closed', { revokedAt: '2026-12-26T00:00:00Z' }), link('ended', { expiresAt: '2026-12-27T11:59:00Z' })];

  it("lists a sharer's own links, and everyone's for whoever gives out work; never a closed or ended one", () => {
    expect(rows(links, ID.TRANS, false).map((r) => r.id)).toEqual(['mine']);
    expect(rows(links, ID.COORD, true).map((r) => r.id)).toEqual(['mine', 'theirs']);
    expect(rows(links, ID.REV, false)).toEqual([]);
  });

  it('says who it is for, the check, the version, who sent it and when it closes', () => {
    const version = t('passage.view.version', { n: v.p.latest!.n });
    const closes = t('passage.ask.linkCloses', { date: formatDay(later) });
    expect(rows([link('a', { label: 'Kijiji group' })], ID.TRANS, false)[0]).toEqual({ id: 'a', label: 'Kijiji group', sub: `Peer check · ${version} · ${closes}` });
    const [coord] = rows([link('b')], ID.COORD, true);
    expect(coord!.label).toBe('Peer check');
    expect(coord!.sub).toBe([version, w.nameFor('TRANS')(ID.TRANS), closes].join(' · '));
  });
});
