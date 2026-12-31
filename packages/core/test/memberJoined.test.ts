// When a member joined (org.ts, joinedHlc): the members list says "joined 3 weeks ago".
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyOrgEvent, encodeHlc, foldOrg, joinedHlc, type AnyEvent, type OrgState } from '../src';

const ORG = { level: 'org' } as const;
const at = (n: number) => encodeHlc(1_700_000_000_000 + n * 1000, 0, 'd');
const ev = (n: number, type: 'v1.MemberAdded' | 'v1.MemberRemoved', roleId = 'translator') => ({
  id: `e${n}`, type, orgId: 'o', streamId: '_org', actorId: 'admin', deviceId: 'd', hlc: at(n),
  payload: type === 'v1.MemberAdded' ? { profileId: 'ruth', roleId, scope: ORG } : { profileId: 'ruth', scope: ORG }
}) as AnyEvent;
const added = (n: number, roleId?: string) => ev(n, 'v1.MemberAdded', roleId);
const removed = (n: number) => ev(n, 'v1.MemberRemoved');
const ruth = (s: OrgState) => s.members['ruth']!['org']!;

describe('when a member joined', () => {
  it('is not moved by a change of role', () => {
    // Why: a role changed today showed "joined just now" for someone on the team for months.
    const s = foldOrg([added(1), added(5, 'reviewer')]);
    expect(ruth(s).roleId.value).toBe('reviewer');
    expect(joinedHlc(ruth(s))).toBe(at(1));
  });

  it('starts again when someone removed is added again', () => {
    expect(joinedHlc(ruth(foldOrg([added(1), removed(3), added(5), added(7, 'reviewer')])))).toBe(at(5));
  });

  it('keeps the role before the change in a checkpoint from before the clocks were kept', () => {
    const old = foldOrg([added(1)]);
    delete ruth(old).clocks;
    expect(joinedHlc(ruth(old))).toBe(at(1));
    expect(joinedHlc(ruth(applyOrgEvent(old, added(5, 'reviewer'))))).toBe(at(1));
  });

  it('is the same whatever order the events come in', () => {
    const events = fc.uniqueArray(fc.integer({ min: 1, max: 40 }), { minLength: 1, maxLength: 8 })
      .chain((ns) => fc.tuple(...ns.map((n) => fc.boolean().map((add) => (add ? added(n, `r${n}`) : removed(n))))));
    fc.assert(fc.property(events.chain((es) => fc.tuple(fc.constant(es), fc.shuffledSubarray(es, { minLength: es.length }))), ([es, shuffled]) => {
      const a = ruth(foldOrg(es)), b = ruth(foldOrg(shuffled));
      expect(b).toEqual(a);
      const lastRemoved = Math.max(0, ...es.filter((e) => e.type === 'v1.MemberRemoved').map((e) => Number(e.id.slice(1))));
      const adds = es.filter((e) => e.type === 'v1.MemberAdded').map((e) => Number(e.id.slice(1))).filter((n) => n > lastRemoved);
      if (adds.length) expect(joinedHlc(a)).toBe(at(Math.min(...adds)));
    }));
  });
});
