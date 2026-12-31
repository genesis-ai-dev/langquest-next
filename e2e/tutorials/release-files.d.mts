/** What gh answered. */
export interface Said { status: number | null; stdout: string; stderr: string }
/** For tests: what runs gh, and what waits between the tries. */
export interface Tries { run?: (args: string[]) => Said; wait?: (ms: number) => void }
export const WAITS_MS: number[];
export function gh(args: string[], tries?: Tries): string;
export function ghDid(args: string[], tries?: Tries): boolean;
export function takeOut(tag: string, names: string[], tries?: Tries): number;
