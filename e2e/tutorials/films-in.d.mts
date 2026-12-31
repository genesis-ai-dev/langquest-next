// Types for films-in.mjs, which node runs as it is in tutorials.yml.
import type { OpenItems } from '../../server/tutorialRefilm';
export const FILMED_API: string;
export function sayFilmsIn(
  env: Record<string, string | undefined>,
  fetcher?: (input: string, init?: RequestInit) => Promise<Response>
): Promise<{ ok: boolean; said: string }>;
export function askLanguages(
  env: Record<string, string | undefined>,
  fetcher?: (input: string, init?: RequestInit) => Promise<Response>
): Promise<{ languages: string[] | null; atOnce?: number | null; said: string }>;
export function askOpen(
  env: Record<string, string | undefined>,
  fetcher?: (input: string, init?: RequestInit) => Promise<Response>
): Promise<{ open: OpenItems | null; said: string }>;
