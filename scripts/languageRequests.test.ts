// The script only builds SQL; what staff may decide is held by server/languoidRequestsSmoke.sql.
import { languoidSql, parseArgs } from './language-requests';

describe('npm run language-requests (docs/languoids.md)', () => {
  it('reads the command, the request, the language it is and where to work', () => {
    expect(parseArgs(['found', '6f1c2d3e-0000-4000-8000-000000000001', 'kuta1234', '--hosted'])).toMatchObject({
      command: 'found', target: '6f1c2d3e-0000-4000-8000-000000000001', languoid: 'kuta1234', hosted: true, dialect: false
    });
    expect(parseArgs(['add', '6f1c2d3e-0000-4000-8000-000000000001', '--dialect', '--parent', 'tmg'])).toMatchObject({ command: 'add', parent: 'tmg', dialect: true, hosted: false });
    expect(parseArgs([]).command).toBe('list');
  });

  it('takes a code or a languoid id, never SQL', () => {
    expect(languoidSql('6F1C2D3E-0000-4000-8000-000000000001', 'x')).toBe("'6f1c2d3e-0000-4000-8000-000000000001'::uuid");
    expect(languoidSql('X-Rasuwa-Tamang', 'x')).toContain("lower(ls.unique_identifier) = 'x-rasuwa-tamang'");
    for (const bad of [undefined, '', "tmg'; drop table x; --", 'a']) expect(() => languoidSql(bad, 'x')).toThrow();
  });
});
