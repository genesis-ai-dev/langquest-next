import { projectRef } from './env-files.mjs';

describe('env files', () => {
  it('reads a hosted project ref from its [remotes.<env>] block only', () => {
    const toml = [
      'project_id = "local-name"',
      '[remotes.production]',
      'project_id = "prodref"',
      '',
      '[remotes.other]',
      '# another project',
      'project_id = "otherref"',
      '[auth]',
      'project_id = "nope"'
    ].join('\n');
    expect(projectRef(toml, 'production')).toBe('prodref');
    expect(projectRef(toml, 'other')).toBe('otherref');
    expect(projectRef(toml, 'staging')).toBeNull();
  });
});
