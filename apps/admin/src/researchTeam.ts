/**
 * The research team as the Research page draws it before its first report:
 * each topic team's subject, when it runs and its scouts' model (docs/research-team.md).
 * scripts/research-team.mjs BEATS is the source the workflow runs;
 * apps/admin/test/research.test.ts holds this list to it.
 */
interface ResearchBeat {
  id: string;
  title: string;
  /** A day of the week (mon to sun), a day of even or odd weeks ('sun-even', 'sun-odd'): every two weeks, or 'asked': only when a person starts it. */
  every: string;
  model: 'opus' | 'sonnet' | 'haiku';
}

export const RESEARCH_TEAM: readonly ResearchBeat[] = [
  { id: 'security', title: 'Security holes', every: 'sun', model: 'sonnet' },
  { id: 'offline', title: 'Offline and sync safety', every: 'sun', model: 'sonnet' },
  { id: 'twins', title: 'Same mistake in other places', every: 'sun', model: 'opus' },
  { id: 'code-security', title: 'Code security', every: 'sun-even', model: 'sonnet' },
  { id: 'pen-auth', title: 'Pen test: sign-in and access', every: 'sun-even', model: 'sonnet' },
  { id: 'pen-server', title: 'Pen test: Worker and server', every: 'sun-odd', model: 'sonnet' },
  { id: 'pen-web', title: 'Pen test: website and ops dashboard', every: 'sun-odd', model: 'sonnet' },
  { id: 'data-safety', title: 'Data safety', every: 'sun-even', model: 'sonnet' },
  { id: 'privacy', title: 'Privacy promises', every: 'sun-odd', model: 'sonnet' },
  { id: 'versions', title: 'New versions', every: 'asked', model: 'haiku' },
  { id: 'packages', title: 'Package health', every: 'asked', model: 'haiku' },
  { id: 'speed', title: 'Performance', every: 'asked', model: 'sonnet' },
  { id: 'platform', title: 'Store and platform rules', every: 'asked', model: 'haiku' },
  { id: 'alternatives', title: 'Better packages', every: 'asked', model: 'sonnet' },
  { id: 'supply-chain', title: 'Supply chain and licenses', every: 'asked', model: 'haiku' },
  { id: 'tests', title: 'Test coverage', every: 'asked', model: 'sonnet' },
  { id: 'cleanup', title: 'Separation of concerns and dead code', every: 'asked', model: 'sonnet' },
  { id: 'react', title: 'React patterns', every: 'asked', model: 'sonnet' },
  { id: 'plain-words', title: 'Plain words', every: 'asked', model: 'sonnet' }
];
