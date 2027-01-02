import { Platform, type TextStyle, type ViewStyle } from 'react-native';
import { isRtl } from '../i18n';

/**
 * A view laid out left to right in every language, for what follows the
 * screen rather than the reading direction (a time axis, a row that slides).
 * react-native-web calls this `writingDirection` on a view: in a dev build its
 * validator reports and deletes `direction`, so an RTL page would flip it.
 * Native has `writingDirection` only on text.
 */
export const alwaysLtr = (Platform.OS === 'web' ? { writingDirection: 'ltr' } : { direction: 'ltr' }) as ViewStyle;

/**
 * For Arabic on the web, a part without words whose pieces are placed by
 * `left` (a switch, a bar's bands and marks): drawn left to right, then
 * mirrored whole. A phone turns `left` round itself (i18n/start.ts), the web
 * does not, and react-native-web reads `start` as `left` (LAN-649).
 */
export const mirroredOnWeb = (): ViewStyle | undefined => (Platform.OS === 'web' && isRtl() ? { ...alwaysLtr, transform: [{ scaleX: -1 }] } : undefined);

/**
 * For Arabic on the web, a name or a figure that stands alone: it starts at
 * the right, as the Arabic lines around it. A browser puts a line on the side
 * of its own first letter, so a language's name sat at the far left of the
 * page's header, away from Back (LAN-673). Its letters keep their own order.
 * Phones start every line on the app's side.
 */
export const atStartOnWeb = (): TextStyle | undefined => (Platform.OS === 'web' && isRtl() ? { textAlign: 'right' } : undefined);
