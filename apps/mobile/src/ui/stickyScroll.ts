import { createContext, type RefObject } from 'react';
import type { Animated, ScrollViewInstance } from 'react-native';

/**
 * What a heading that stays in view needs from the screen's scroll view on a
 * phone (`useStickyHead`): how far it is scrolled, as a value the native
 * side moves, the scroll view itself, to measure where the heading's part
 * is in it, and the height of what it scrolls, which changes when something
 * above opens or closes. A Screen with `sticky` gives it; null elsewhere and
 * on the web, where CSS `position: sticky` needs none of it.
 */
export interface StickyScroll { y: Animated.Value; scroller: RefObject<ScrollViewInstance | null>; contentHeight: number }

export const StickyScrollContext = createContext<StickyScroll | null>(null);

/**
 * How far below the top of the scroll view a heading stays: the height of
 * the headings that already stay above it (a kind's heading above its
 * languages' headings). 0 at the top.
 */
export const StickyOffsetContext = createContext(0);
