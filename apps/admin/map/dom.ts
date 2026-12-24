/** Small helpers for the page's HTML (docs/stage-map.md). Everything a person or Claude wrote goes through `esc`. */
import type { BaseKind } from './model';

export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "1 issue waits", "3 issues wait". */
export const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const stillness = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const isPhone = (width: number) => width <= 820;

/** Line drawings, 24 by 24: one for each kind of stage, then the buttons. */
const DRAWINGS = {
  source: '<path d="M4 13l3-8h10l3 8v6H4zM4 13h5l1.5 2.5h3L15 13h5"/>',
  check: '<path d="M12 3l9 9-9 9-9-9zM9 12l2 2 4-4"/>',
  claude: '<path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5"/>',
  auto: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
  end: '<path d="M6 21V4h11l-2 4 2 4H6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  automatic: '<path d="M4 18h5a3 3 0 0 0 3-3V9a3 3 0 0 1 3-3h5M17 3l3 3-3 3"/>',
  arrange: '<rect x="3" y="4" width="7" height="6" rx="1.5"/><rect x="14" y="4" width="7" height="6" rx="1.5"/><rect x="14" y="14" width="7" height="6" rx="1.5"/><path d="M10 7h4M17.5 10v4"/>',
  undo: '<path d="M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3"/>',
  whole: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  grow: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>',
  shrink: '<path d="M20 10h-6V4M14 10l6.5-6.5M4 14h6v6M10 14l-6.5 6.5"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  history: '<path d="M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 4v4.5h4.5M12 8v4.5l3 2"/>',
  idea: '<path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V17h5v-1.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3zM10 20.5h4"/>',
  flow: '<path d="M3 7h12M3 12h17M3 17h9M17 9l3 3-3 3"/>',
  walk: '<circle cx="5" cy="18" r="2"/><circle cx="19" cy="6" r="2"/><path d="M7 18h6a3 3 0 0 0 3-3V9a3 3 0 0 1 1-2"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  left: '<path d="M15 6l-6 6 6 6"/>',
  hide: '<path d="M9 6l6 6-6 6"/>'
} as const;
export type Drawing = keyof typeof DRAWINGS;
export const icon = (name: Drawing | BaseKind) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${DRAWINGS[name]}</svg>`;

/** The options of a select. A value that is not among them stays, so that a form never changes it by itself. */
export function optionsHtml(options: readonly (string | readonly [string, string])[], value: string): string {
  const all = options.map((o) => (typeof o === 'string' ? [o, o] as const : o));
  const known = all.some(([v]) => v === value);
  return (known ? all : [[value, value || 'Choose'] as const, ...all])
    .map(([v, words]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(words)}</option>`).join('');
}
