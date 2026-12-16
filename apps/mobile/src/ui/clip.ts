import { Platform, type ViewStyle } from 'react-native';

/**
 * A card's rounded corners still cut what is inside, but on the web without
 * `overflow: hidden`, which would stop a heading inside it staying in view
 * (CSS `position: sticky` sticks to the nearest box that hides overflow).
 */
export const CLIP = (Platform.OS === 'web' ? { overflow: 'clip' } : {}) as ViewStyle;
