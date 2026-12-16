/**
 * The research team as the Research page draws it before its first report:
 * each topic team's subject, when it runs and its scouts' model (docs/research-team.md).
 * scripts/research-team.mjs BEATS is the source the workflow runs;
 * apps/admin/test/research.test.ts holds this list to it.
 */
interface ResearchBeat {
  id: string;
  title: string;
  /** 'day', a day of the week (mon to sun), or a day of even or odd weeks ('sat-even', 'mon-odd'): every two weeks. */
  every: string;
  model: 'opus' | 'sonnet' | 'haiku';
}

export const RESEARCH_TEAM: readonly ResearchBeat[] = [
  { id: 'security', title: 'Security holes', every: 'day', model: 'sonnet' },
  { id: 'versions', title: 'New versions', every: 'day', model: 'haiku' },
  { id: 'twins', title: 'Same mistake in other places', every: 'day', model: 'opus' },
  { id: 'packages', title: 'Package health', every: 'mon-even', model: 'haiku' },
  { id: 'offline', title: 'Offline and sync safety', every: 'tue', model: 'sonnet' },
  { id: 'code-security', title: 'Code security', every: 'wed', model: 'sonnet' },
  { id: 'speed', title: 'Performance', every: 'thu', model: 'sonnet' },
  { id: 'platform', title: 'Store and platform rules', every: 'fri', model: 'haiku' },
  { id: 'alternatives', title: 'Better packages', every: 'sat-even', model: 'sonnet' },
  { id: 'supply-chain', title: 'Supply chain and licenses', every: 'mon-odd', model: 'haiku' },
  { id: 'tests', title: 'Test coverage', every: 'wed', model: 'sonnet' },
  { id: 'cleanup', title: 'Separation of concerns and dead code', every: 'thu', model: 'sonnet' },
  { id: 'react', title: 'React patterns', every: 'mon', model: 'sonnet' },
  { id: 'pen-auth', title: 'Pen test: sign-in and access', every: 'sun', model: 'sonnet' },
  { id: 'pen-server', title: 'Pen test: Worker and server', every: 'tue', model: 'sonnet' },
  { id: 'pen-web', title: 'Pen test: website and ops dashboard', every: 'fri', model: 'sonnet' },
  { id: 'data-safety', title: 'Data safety', every: 'sun', model: 'sonnet' },
  { id: 'privacy', title: 'Privacy promises', every: 'sat', model: 'sonnet' },
  { id: 'plain-words', title: 'Plain words', every: 'sat-odd', model: 'sonnet' }
];
