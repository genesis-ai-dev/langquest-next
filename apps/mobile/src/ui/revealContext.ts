import { createContext } from 'react';
import type { ViewInstance } from 'react-native';

/** Scrolls the pane around a view until the view shows whole (RevealScroll.tsx); null outside such a pane. */
export const RevealContext = createContext<((view: ViewInstance) => void) | null>(null);
