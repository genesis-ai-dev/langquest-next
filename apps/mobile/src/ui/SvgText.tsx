// Letters inside a drawing (an avatar's initials, a chart's axis), in the
// app's font. A browser gives an SVG's text the font of the element around
// it: a button's own, or a serif on a plain page, never the font React Native
// gives the app's Text. A phone draws its system font already. Every drawing
// imports SvgText from here (apps/mobile/test/i18n.test.ts holds them to it).
import { Platform } from 'react-native';
import { Text, type TextProps } from 'react-native-svg';

// i18n-ignore: a font's name. React Native's web build writes it out as the font list the app's Text has.
const FONT = Platform.OS === 'web' ? { fontFamily: 'System' } : null;

export function SvgText(props: TextProps) {
  return <Text {...FONT} {...props} />;
}
