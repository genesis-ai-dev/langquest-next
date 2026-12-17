import type { LocalPerson } from '../server/localPerson';

/**
 * Forgets a joined person's record once their session has gone (useForgetLeftRecord.android.ts).
 * Joining offline is Android only, so here there is never a record to forget.
 */
export function useForgetLeftRecord(_authId: string | null | undefined, _local: LocalPerson | null | undefined): void {}
