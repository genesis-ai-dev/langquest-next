import { createContext } from 'react';
import type { Ctx, RecentPassage } from './ctx';
import type { SplitSpec } from './panes';

/**
 * Screens read the shared context through React context rather than props,
 * so the navigator can own the component tree (and its transitions) while
 * the Shell still owns state. `params` comes from the route, so a screen
 * below the top keeps its own params while another is pushed over it.
 */
export const CtxContext = createContext<Ctx | null>(null);

/**
 * Passages this person opened lately, newest first (WORK-2). Opening one
 * changes what `list` gives and redraws nothing: a screen that lists them is the one
 * being left, and is drawn again when it is come back to (stackHosts.tsx).
 */
export interface RecentPassages { loaded: boolean; list: () => readonly RecentPassage[] }
export const RecentPassagesContext = createContext<RecentPassages>({ loaded: false, list: () => [] });

/**
 * The stack entry whose screen is drawn in the list pane of a split
 * (panes.ts). Its own place in the stack shows the split's empty state
 * instead, so a list is never mounted twice.
 */
export const PaneKeyContext = createContext<{ key: string; empty?: SplitSpec['empty'] } | null>(null);

/**
 * Wide windows: each stack screen reports its footer's height under its
 * route key, so the toast clears the buttons of whichever screen is on top.
 */
export const FooterReportContext = createContext<((key: string, height: number) => void) | null>(null);
