import { Platform } from 'react-native';

/**
 * Whether this phone keeps its copy on the memory card inside it, which updates by itself (Android); an iPhone's is on a
 * stick, updated by hand. In a file of its own, so the web build that films the tutorials can show the Android screens
 * (film/README.md).
 */
export const CARD = Platform.OS === 'android';
