import type { ContentChoice } from '@langquest-next/core';

/**
 * The list a tap on "Download from Sam's phone" opens (docs/offline-content-plan.md section 6): which teammate's phone
 * (`teammate`, its install key; `name`, as the team knows them), the passages asked for and what they are called, and
 * what its buttons do. `map/useBookTeammate.native.ts` makes it and `map/TeammateListSheet.native.tsx` draws it.
 */
export interface TeammateList {
  what: string;
  name: string;
  teammate: string;
  unitIds: readonly string[];
  visible: boolean;
  close: () => void;
  download: (choice: ContentChoice) => void;
}
