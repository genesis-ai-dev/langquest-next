// Layout: the screen, its header and the ? that turns help on, cards, groups, rows and folds. Part of the kit (kit.tsx).
import { Fragment, isValidElement, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Platform, Pressable, ScrollView, type ScrollViewInstance, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { Text } from './text';
import { useHold, type HoldSpec } from './useHold';
import { useHelpMode, useHelpOn, useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { HelpBadge, HelpClip, HelpLit } from '../helpMode/helpBadge';
import { shadow } from './shadow';
import { markedParts } from './textMatch';
import { C, measure, radius, space, target, TINT, type as T } from './theme';
import { useLayout, useOpenDetail, FooterHeightContext } from './useLayout';
import { ArrowClearContext } from './arrowClear';
import { MoreBelow } from './MoreBelow';
import { useMoreBelow } from './useMoreBelow';
import { useKeyboardCover } from './useKeyboardCover';
import { atStartOnWeb } from './alwaysLtr';
import { txt } from './textStyles';
import { HeaderExtraContext } from './headerExtra';
import { ScrollHoldContext } from './scrollHoldContext';
import { StickyOffsetContext, StickyScrollContext } from './stickyScroll';
import { useStickyHead } from './useStickyHead';
import { CLIP } from './clip';
import { useStickyScroll } from './useStickyScroll';
import { a11yState } from './a11yModel';
import { touches } from './touches';
import { Ico, type IconName } from './kitIcons';
import { SmallBtn, Toggle } from './kitButtons';
import { Badge } from './kitMarks';

/**
 * A phone screen: header, a scrolling body on the lavender ground, and an
 * optional footer pinned above the keyboard (one main button, ADR-012).
 */
export function Screen(props: {
  header?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Body without its own scroll view (a list that virtualizes). */
  fixed?: boolean;
  bodyStyle?: StyleProp<ViewStyle>;
  /** On a wide window, a column wider than the reading width (reports' tables and charts side by side). */
  columnWidth?: number;
  /** Show the scroll bar, where what is below the fold is a way on (Sign In on a short phone). */
  scrollBar?: boolean;
  /**
   * Which page is on screen, where one screen shows a task's pages in turn
   * (New language's steps, the pages of a question, an invite's steps): each
   * new page opens at its top, not scrolled as far down as the page before.
   */
  page?: string;
  /**
   * Headings that stay in view while their part scrolls (`useStickyHead`):
   * on a phone the scroll view tells them how far it is scrolled.
   */
  sticky?: boolean;
}) {
  // A wide window keeps the phone's reading width: the body sits in a
  // centred column and the footer's actions stop stretching (decisions.md 55).
  // The scroll view itself stays full width, so it scrolls from anywhere.
  const wide = useLayout().kind !== 'phone';
  const column = wide ? [styles.column, props.columnWidth ? { maxWidth: props.columnWidth } : null] : null;
  const reportFooter = useContext(FooterHeightContext);
  const hasFooter = !!props.footer;
  useEffect(() => { if (reportFooter && !hasFooter) reportFooter(0); }, [reportFooter, hasFooter]);
  // In help mode, Send feedback waits in a strip of its own at the foot of the screen
  // (decisions.md 145): the screen, its footer too, ends above it, so it covers nothing.
  const helpOn = useHelpOn();
  // Something drawn on with a finger stops the body scrolling meanwhile (scrollHoldContext.ts).
  const [held, setHeld] = useState(false);
  // Before the new page is drawn, so it never shows at the last page's scroll.
  const body = useRef<ScrollViewInstance>(null);
  const page = props.page;
  useLayoutEffect(() => {
    if (page !== undefined) body.current?.scrollTo({ y: 0, animated: false });
  }, [page]);
  // A page longer than the screen shows a down arrow at its foot until the person scrolls (MoreBelow.tsx).
  const more = useMoreBelow(body);
  const sticky = useStickyScroll(!!props.sticky, body, more.scrollProps);
  const Scroller = sticky.native ? Animated.ScrollView : ScrollView;
  return (
    <KeyboardSafe style={[styles.screen, helpOn && { paddingBottom: HELP_FOOT_ROOM }]}>
      {props.header}
      <HelpClip style={{ flex: 1 }}>
        {props.fixed ? (
          <View style={[{ flex: 1 }, column, props.bodyStyle]}>{props.children}</View>
        ) : (
          <Scroller ref={body} style={{ flex: 1 }} contentContainerStyle={[styles.body, column, props.bodyStyle]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={!!props.scrollBar}
            persistentScrollbar={!!props.scrollBar} scrollEnabled={!held} {...sticky.scrollProps}>
            <ScrollHoldContext.Provider value={setHeld}>
              <StickyScrollContext.Provider value={sticky.value}>
                <ArrowClearContext.Provider value={more.clear}>{props.children}</ArrowClearContext.Provider>
              </StickyScrollContext.Provider>
            </ScrollHoldContext.Provider>
          </Scroller>
        )}
        {props.fixed ? null : <MoreBelow show={more.show} onPress={more.scrollDown} clear={more.clear} />}
      </HelpClip>
      {props.footer ? (
        <View style={[styles.footer, { paddingBottom: space.md }]}
          onLayout={reportFooter ? (e) => reportFooter(e.nativeEvent.layout.height) : undefined}>
          {wide ? <View style={column}><View style={styles.footerActions}>{props.footer}</View></View> : props.footer}
        </View>
      ) : null}
    </KeyboardSafe>
  );
}

/**
 * Keeps its contents above the on-screen keyboard: the view measures where
 * it is on screen when the keyboard opens and pads its bottom by the part
 * the keyboard covers (useKeyboardCover.ts). React Native's
 * KeyboardAvoidingView, which iOS had, measures the view from its parent,
 * as if it started at the top of the screen; a screen starts below the
 * status bar, so on an iPhone the keyboard still covered most of the
 * footer's main button. Android draws edge to edge (Expo 54 on), so its
 * window no longer shrinks for the keyboard either. Without the keyboard
 * the view keeps its own bottom padding (help mode's room for Send
 * feedback, which KeyboardAvoidingView set to nothing).
 */
export function KeyboardSafe(props: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  if (Platform.OS === 'web') return <View style={props.style}>{props.children}</View>;
  return <PhoneKeyboardSafe {...props} />;
}

function PhoneKeyboardSafe(props: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const { ref, covered, onLayout } = useKeyboardCover();
  return (
    <View ref={ref} style={[props.style, covered ? { paddingBottom: covered } : null]} onLayout={onLayout}>
      {props.children}
    </View>
  );
}

/**
 * The header. `crumbs` puts tappable parents above the title: every screen
 * under a passage names it there, so the record is one tap away however deep
 * you are (ADR-021). `close` makes a task screen leave with ✕, not Back.
 */
export function Header(props: {
  title: string;
  sub?: string;
  /** The sub as drawn text of its own (a line with an organization's blue check, decisions.md 173), in place of `sub`. */
  subNode?: ReactNode;
  crumbs?: { label: string; onPress?: () => void }[];
  onBack?: () => void;
  close?: boolean;
  action?: ReactNode;
  /** Match a Screen given the same `columnWidth`. */
  columnWidth?: number;
  /** What help mode says Back does, where it is not the screen before (a card before, in a walk-through). */
  backHelp?: string;
}) {
  const layout = useLayout();
  const wide = layout.kind !== 'phone';
  // Ryder's header on a phone (demo ADR-032): a task screen centres its title between two round
  // buttons, Back (or ✕) and ?, on the screen's own ground; a tab's home keeps its big title at the left.
  const centred = !wide && !!props.onBack;
  // In a split, once: beside an open screen, a list pane leaves the ? (help for the whole window) to that screen's header.
  const openBeside = useOpenDetail();
  const helpBtn = useHelpMode() && !(layout.role === 'list' && openBeside) ? <HelpToggle testID="header-help" /> : null;
  // What the app shows in every header (headerExtra.ts): a Global Viewer's link, the sync status and the Share nearby
  // button, before the screen's own button and the ?. In a split, the list pane leaves them to the open screen's header,
  // as it does the ?.
  const extraNode = useContext(HeaderExtraContext);
  // They are the same in every header: a new screen's header starts from the width the last one on a phone measured,
  // so it is drawn from its first frame in the shape it keeps, not moved once measured (2026-12-02).
  const [extraWidth, setExtraWidth] = useState(() => (centred ? extraWidthSeen : 0));
  const onExtraLayout = (width: number) => {
    if (centred) extraWidthSeen = width;
    setExtraWidth(width);
  };
  const extra = extraNode && !(layout.role === 'list' && openBeside)
    ? <View style={[styles.headerExtra, { gap: centred ? space.sm : space.md }]} onLayout={(e) => onExtraLayout(e.nativeEvent.layout.width)}>{extraNode}</View> : null;
  // While help is on, Back explains itself like every other part; the ? is the way out.
  const back = useHelpSpot(props.close ? t('common.close') : t('common.back'), props.backHelp ?? (props.close ? t('help.details.close') : t('help.details.back')), props.onBack);
  const crumbs = props.crumbs && props.crumbs.length > 0 && wide ? (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.crumbs}>
      {/* help-each: each crumb goes back to a different place */}
      {props.crumbs.map((c, i) => (
        <View key={`${c.label}-${i}`} style={styles.crumb}>
          {i > 0 ? <Ico name="right" size={14} color={C.muted} /> : null}
          {c.onPress ? <Crumb label={c.label} onPress={c.onPress} /> : <Text style={txt.xs} numberOfLines={1}>{c.label}</Text>}
        </View>
      ))}
    </ScrollView>
  ) : null;
  // The screen's own button is at least one round button wide until it is measured.
  const [actionWidth, setActionWidth] = useState(() => (props.action ? target.min : 0));
  const action = props.action ? <View onLayout={(e) => setActionWidth(e.nativeEvent.layout.width)}>{props.action}</View> : null;
  const backBtn = (
    <Pressable testID={props.close ? 'header-close' : 'header-back'} onPress={back.onPress} accessibilityRole="button" accessibilityLabel={props.close ? t('common.close') : t('common.back')}
      style={({ pressed }) => [styles.roundBtn, pressed && styles.pressed]}>
      <Ico name={props.close ? 'close' : 'arrowL'} size={24} color={C.dark} />
      <HelpBadge spot={back} />
    </Pressable>
  );
  // Title and sub show in full, however long the language makes them (decisions.md 139).
  const centredTitle = (
    <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
      <Text style={styles.centredTitle} accessibilityRole="header">{props.title}</Text>
      {props.subNode ? <View style={{ marginTop: 2, alignItems: 'center' }}>{props.subNode}</View>
        : props.sub ? <Text style={[txt.xs, { marginTop: 2, textAlign: 'center' }]}>{props.sub}</Text> : null}
    </View>
  );
  // A worded button, or several buttons, beside the title would leave the title a sliver:
  // the title takes its own line under the buttons (decisions.md 139). The header's own buttons count with the screen's
  // (2026-11-30): with the Share nearby button and the sync status, most task screens on a phone have several.
  // What is not drawn takes no room, whatever it measured before.
  if (centred && (worded(props.action) || (action ? actionWidth : 0) + (extra ? extraWidth : 0) > WIDE_ACTION)) {
    return (
      <View style={styles.headerCentredTall}>
        <View style={styles.headerTop}>
          {backBtn}
          <View style={{ flex: 1 }} />
          {extra}
          {action}
          {helpBtn}
        </View>
        <View style={styles.headerUnder}>{centredTitle}</View>
      </View>
    );
  }
  const content = centred ? (
    <>
      {backBtn}
      {centredTitle}
      {extra}
      {action}
      {helpBtn ?? <View style={{ width: 48 }} />}
    </>
  ) : (
    <>
      {props.onBack ? (
        <Pressable testID={props.close ? 'header-close' : 'header-back'} onPress={back.onPress} accessibilityRole="button" accessibilityLabel={props.close ? t('common.close') : t('common.back')}
          style={({ pressed }) => [styles.headerBack, pressed && styles.pressed]}>
          <Ico name={props.close ? 'close' : 'left'} size={props.close ? 24 : 28} color={C.dark} />
          <HelpBadge spot={back} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1, minWidth: 0, paddingLeft: props.onBack ? 0 : space.xs }}>
        {crumbs}
        <Text style={[wide || props.onBack ? txt.title : styles.homeTitle, atStartOnWeb()]} accessibilityRole="header">{props.title}</Text>
        {props.subNode ? <View style={{ marginTop: 2 }}>{props.subNode}</View>
          : props.sub ? <Text style={[txt.xs, { marginTop: 2 }, atStartOnWeb()]}>{props.sub}</Text> : null}
      </View>
      {extra}
      {props.action}
      {helpBtn}
    </>
  );
  // Wide: the white bar spans the window, its contents line up with the body's column.
  if (wide) return <View style={styles.headerBar}><View style={[styles.headerRow, styles.column, props.columnWidth ? { maxWidth: props.columnWidth } : null]}>{content}</View></View>;
  return <View style={centred ? styles.headerCentred : styles.headerHome}>{content}</View>;
}

/** The strip a screen leaves at its foot while help is on, for Send feedback (52 pt) and a little air (feedback/FeedbackSheet.tsx). */
export const HELP_FOOT_ROOM = 52 + space.sm * 2;

/** Wider than one round button and its gap: two buttons, or a mark and a button. */
const WIDE_ACTION = 64;

/** The width the app's own header buttons (`HeaderExtraContext`) last measured in a phone's header, for the next header's first frame. */
let extraWidthSeen = 0;

/** Whether a header's action carries words (a worded button or a badge), alone or among others. */
function worded(node: ReactNode): boolean {
  if (Array.isArray(node)) return node.some(worded);
  if (!isValidElement(node)) return false;
  if (node.type === SmallBtn || node.type === Badge) return true;
  return node.type === Fragment && worded((node.props as { children?: ReactNode }).children);
}

/**
 * The round ? that turns help mode on and off (demo ADR-038), in every
 * header and sheet. While help is on it is filled and stays lit over the
 * dimmed screen: it is the way out.
 */
export function HelpToggle(props: { testID: string }) {
  const help = useHelpMode();
  if (!help) return null;
  return (
    <Pressable testID={props.testID} onPress={() => help.setOn(!help.on)} accessibilityRole="button" accessibilityLabel={help.on ? t('help.turnOff') : t('help.explainScreen')}
      {...a11yState({ selected: help.on }, 'button')}
      style={({ pressed }) => [styles.helpBtn, help.on && { backgroundColor: C.primary, borderColor: C.primary }, pressed && styles.pressed]}>
      <Ico name="help" size={24} color={help.on ? C.white : C.primary} />
      <HelpLit />
    </Pressable>
  );
}

/**
 * A screen with no header (Sign in, Welcome, Sign out?) still has its ?, at
 * the top on the reading end. `start` shares its line, at the other end (Sign
 * In's language), so the screen keeps its height for the ways in.
 */
export function HelpTop(props: { start?: ReactNode }) {
  const help = useHelpMode();
  if (!help && !props.start) return null;
  return (
    <View style={[styles.helpTop, props.start ? styles.helpTopShared : null]}>
      {props.start}
      {help ? <HelpToggle testID="header-help" /> : null}
    </View>
  );
}

/** A parent above a wide window's title, one tap away. */
function Crumb(props: { label: string; onPress: () => void }) {
  const spot = useHelpSpot(props.label, t('help.details.crumb'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} hitSlop={10} accessibilityRole="link" style={({ pressed }) => [styles.crumbTap, pressed && styles.pressed]}>
      <Text style={styles.crumbLink} numberOfLines={1}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/**
 * `current`: what this card opened is showing beside the list (a split on a
 * wide window, panes.ts), and a screen reader says so. `lead`: the usual
 * choice among several, drawn the same way but said as nothing, since nothing
 * has been chosen yet. A card that opens something says so in help mode: its
 * `accessibilityLabel` names it and `help` says what tapping does.
 */
export function Card(props: { children: ReactNode; onPress?: () => void; style?: StyleProp<ViewStyle>; accessibilityLabel?: string; current?: boolean;
  lead?: boolean;
  /** What help mode says tapping it does. */ help?: string;
  /** For the UI tests and the tutorials: a stable handle for the card. */ testID?: string }) {
  const spot = useHelpSpot(props.accessibilityLabel ?? '', props.help, props.onPress);
  const marked = (props.current || props.lead) && styles.cardCurrent;
  if (props.onPress) {
    return (
      <Pressable {...(props.testID ? { testID: props.testID } : {})} onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={props.accessibilityLabel}
        // aria-selected is not allowed on a button: a current card says aria-current, which a screen reader says as "current".
        {...a11yState(props.current ? { selected: true } : undefined, 'button', 'current')}
        style={({ pressed }) => [styles.card, props.style, marked, pressed && styles.pressed]}>
        {props.children}
        <HelpBadge spot={spot} />
      </Pressable>
    );
  }
  return <View {...(props.testID ? { testID: props.testID } : {})} style={[styles.card, props.style, marked]}>{props.children}</View>;
}

/** A group of rows on one white card. */
export function Group(props: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.group, props.style]}>{props.children}</View>;
}

export function SectionLabel(props: { label: string; action?: ReactNode }) {
  return (
    <View style={styles.sectionLabel}>
      <Text style={[txt.label, { flexShrink: 1 }]}>{props.label}</Text>
      {props.action}
    </View>
  );
}

/**
 * "──── or ────" between two ways to do one thing that never combine, such as
 * typing an email or scanning a code (the demo's ADR-031): nothing above it
 * carries below.
 */
export function OrDivider() {
  return (
    <View style={styles.orDivider} accessibilityRole="text" accessibilityLabel={t('shell.kit.or')}>
      <View style={styles.orRule} />
      <Text style={[txt.smMuted, { fontWeight: '600' }]}>{t('shell.kit.or')}</Text>
      <View style={styles.orRule} />
    </View>
  );
}

/** A row's icon tile is this wide and tall. */
const ICON_TILE = 44;

/** A tappable row: icon tile, label, sub, and a chevron (or `right`). 64pt tall. */
export function Row(props: {
  icon?: IconName;
  iconColor?: string;
  iconBg?: string;
  leading?: ReactNode;
  label: string;
  sub?: string;
  badge?: string;
  badgeTone?: 'default' | 'green' | 'amber' | 'red' | 'brand';
  /** Content under the label and sub, such as a progress bar. */
  below?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  last?: boolean;
  muted?: boolean;
  /** Taken back, kept to be seen: the label crossed out and muted. */
  struck?: boolean;
  /**
   * How a screen reader should treat it: a choice among several is a radio, a pick-many a checkbox.
   * A switch is the whole row (a 48pt target, not just the thumb) showing `checked` as a switch.
   */
  role?: 'button' | 'radio' | 'checkbox' | 'link' | 'switch';
  selected?: boolean;
  checked?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  /** What this row opened is showing beside the list (a split on a wide window, panes.ts). */
  current?: boolean;
  accessibilityLabel?: string;
  /** Text someone searched for: where it appears in the label and sub, it is bold (textMatch.ts). */
  highlight?: string;
  /** For the UI tests: a stable handle for the row (`person-<id>`). */
  testID?: string;
  /** What help mode says tapping it does, where `sub` (its line otherwise) is data rather than that. */
  help?: string;
  /** Drawn right after the label, in its line: an organization's blue check (decisions.md 173). */
  afterLabel?: ReactNode;
  /**
   * A button at the end of the row that is not the row's own tap (a download disc). It sits beside the
   * pressable row, not inside it: a button in a button is read as one by a screen reader and fails axe.
   */
  action?: ReactNode;
  /**
   * A button under the label and sub that is not the row's own tap (Undo on a history entry). On a row with a
   * tap it is drawn under the pressable row, lined up with its words, not inside it, for the reason `action` is.
   */
  belowAction?: ReactNode;
  /** A hold on the row as well as its tap, such as adding a note on it (useHold.ts); a screen reader gets it as a named action. */
  hold?: HoldSpec;
}) {
  const state = {
    ...(props.selected !== undefined ? { selected: props.selected } : props.current ? { selected: true } : {}),
    ...(props.checked !== undefined ? { checked: props.checked } : {}),
    ...(props.expanded !== undefined ? { expanded: props.expanded } : {}),
    ...(props.disabled ? { disabled: true } : {})
  };
  const spot = useHelpSpot(props.label, props.help ?? props.sub, props.onPress);
  const onPress = spot.onPress;
  // Help mode explains the row on a tap; a hold then does nothing.
  const hold = useHold(spot.id ? undefined : props.hold);
  // A button under a row with a tap goes under the pressable row, lined up with its words past the leading tile,
  // whose width is an icon tile's until it is measured.
  const under = props.onPress && props.belowAction ? props.belowAction : null;
  const [leadWidth, setLeadWidth] = useState(ICON_TILE);
  const right = props.right ?? (props.role === 'switch' ? (
    // Drawn only: the row takes the tap and speaks as the switch.
    <View style={touches.none} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Toggle on={props.checked === true} disabled={props.disabled} label={props.label} onToggle={() => {}} drawnOnly />
    </View>
  ) : props.onPress ? <Ico name="right" size={22} color={C.muted} /> : null);
  const leading = props.leading ?? (props.icon ? (
    <View style={[styles.iconTile, props.iconBg ? { backgroundColor: props.iconBg } : null]}>
      <Ico name={props.icon} size={22} color={props.iconColor ?? C.primary} />
    </View>
  ) : null);
  const body = (
    <>
      {under && leading ? <View onLayout={(e) => setLeadWidth(e.nativeEvent.layout.width)}>{leading}</View> : leading}
      <View style={{ flex: 1, minWidth: 0 }}>
        {/* Label and sub show in full, however long the language makes them (decisions.md 139). */}
        <Text style={[txt.body, { fontWeight: '600' }, (props.muted || props.struck) && { color: C.muted }, props.struck && { textDecorationLine: 'line-through' }]}>{marked(props.label, props.highlight)}{props.afterLabel}</Text>
        {props.sub ? <Text style={[txt.smMuted, { marginTop: 1 }]}>{marked(props.sub, props.highlight)}</Text> : null}
        {props.below ? <View style={{ marginTop: space.sm }}>{props.below}</View> : null}
        {props.belowAction && !under ? <View style={styles.belowAction}>{props.belowAction}</View> : null}
      </View>
      {/* A long badge wraps rather than squeezing the label to nothing. */}
      {props.badge ? <View style={styles.rowBadge}><Badge label={props.badge} {...(props.badgeTone ? { tone: props.badgeTone } : {})} /></View> : null}
      {right ? <View style={styles.rowRight}>{right}</View> : null}
    </>
  );
  const style = [styles.row, !props.last && styles.rowBorder, props.current && styles.rowCurrent];
  const id = props.testID ? { testID: props.testID } : {};
  if (!props.onPress) return <View {...id} style={style}>{body}{props.action}</View>;
  const beside = !!props.action;
  // With a button under it, the row's edge and colour go round both, and the pressable row is clear.
  const edge = [!props.last && styles.rowBorder, props.current && styles.rowCurrent];
  const rowStyle = beside ? [styles.row, styles.rowBeside, under ? styles.rowAbove : null] : under ? [styles.row, styles.rowClear, styles.rowAbove] : style;
  const pressable = (
    <Pressable {...id} onPress={onPress} disabled={props.disabled && !spot.id} accessibilityRole={props.role ?? 'button'} {...a11yState(state, props.role ?? 'button', 'current')} accessibilityLabel={props.accessibilityLabel}
      // react-native-web drops accessibilityState.selected, and aria-selected is not allowed on a button: a current row says aria-current.
      aria-current={props.current ? true : undefined}
      // The web reads only aria-*: a radio, checkbox or switch says whether it is on.
      aria-checked={props.role === 'radio' ? !!(props.selected ?? props.current) : props.role === 'switch' || props.role === 'checkbox' ? props.checked === true : undefined}
      {...hold.press}
      style={({ pressed }) => [...rowStyle, pressed && !props.hold && styles.pressed]}>
      {props.hold ? <HoldFillAt at={hold.fill} /> : null}
      {body}
      <HelpBadge spot={spot} inset />
    </Pressable>
  );
  const row = beside ? (
    <View style={[styles.rowWithAction, under ? styles.rowClear : edge]}>
      {pressable}
      <View style={styles.rowAction}>{props.action}</View>
    </View>
  ) : pressable;
  if (!under) return row;
  return (
    <View style={[styles.rowStack, edge]}>
      {row}
      {/* A spacer rather than a start padding: on the web a right-to-left page sets only its dir (i18n/start.ts). */}
      <View style={styles.rowUnder}>
        {leading ? <View style={{ width: leadWidth + space.md }} /> : null}
        <View style={styles.rowUnderAction}>{under}</View>
      </View>
    </View>
  );
}

/** How far a hold on a row has gone, as a fill from the left behind its content (useHold.ts; ui/hold.tsx draws the same). */
function HoldFillAt(props: { at: Animated.Value }) {
  const width = props.at.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return <Animated.View style={[touches.none, styles.holdFill, { width }]} />;
}

/** `text` with what matches `query` in bold dark type, or `text` as it is. */
function marked(text: string, query: string | undefined): ReactNode {
  if (!query?.trim()) return text;
  return markedParts(text, query).map((p, i) => (p.match ? <Text key={i} style={{ fontWeight: '800', color: C.dark }}>{p.text}</Text> : p.text));
}

/**
 * Details on request (ADR-013): a card with a title and a one-line summary
 * that opens in place. Pass `open`/`onToggle` from `ctx.details(key)` so a
 * card someone opened stays open when they come Back.
 */
/** A fold's summary needing attention: amber for something to do, red for something refused. */
type DisclosureTone = 'amber' | 'red';

/**
 * A fold: a title, a one-line summary and, tapped, what is inside. A `tone`
 * colours the summary and the icon when the line needs attention.
 */
export function Disclosure(props: { icon: IconName; title: string; summary: string; open: boolean; onToggle: () => void; children: ReactNode; testID?: string;
  tone?: DisclosureTone;
  /** What help mode says is inside, where the title alone does not. */ help?: string;
  /** Open, its heading stays at the top while what is inside scrolls under it (`useStickyHead`; the Screen needs `sticky`). */ sticky?: boolean }) {
  const { open } = props;
  const { active: sticks, box, onBoxLayout, onHeadLayout, headStyle, below } = useStickyHead(open && !!props.sticky);
  const spot = useHelpSpot(props.title, props.help ?? (open ? t('help.details.disclosureOpen') : t('help.details.disclosure')), props.onToggle);
  const tint = props.tone === 'red' ? TINT.redText : props.tone === 'amber' ? TINT.amberText : null;
  const head = (
    <>
      <View style={[styles.iconTile, tint ? { backgroundColor: props.tone === 'red' ? TINT.red : TINT.amber } : null]}><Ico name={props.icon} size={20} color={tint ?? C.primary} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[txt.body, { fontWeight: '600' }]}>{props.title}</Text>
        <Text style={[txt.xs, { marginTop: 2 }, tint ? { color: tint, fontWeight: '600' } : null]}>{props.summary}</Text>
      </View>
    </>
  );
  const label = t('shell.a11y.labelDetail', { label: props.title, detail: props.summary });
  const toggle = (
    <Pressable {...(props.testID ? { testID: props.testID } : {})} onPress={spot.onPress} accessibilityRole="button" {...a11yState({ expanded: open }, 'button')}
      accessibilityLabel={label} accessibilityHint={open ? t('shell.kit.hidesDetails') : t('shell.kit.showsDetails')}
      style={({ pressed }) => [styles.disclosureHead, pressed && styles.pressed]}>
      {head}
      <Text style={txt.link}>{open ? t('shell.kit.hide') : t('shell.kit.show')}</Text>
      <Ico name={open ? 'up' : 'down'} size={20} color={C.primary} />
      <HelpBadge spot={spot} inset />
    </Pressable>
  );
  if (sticks) {
    // The heading's line under it moves with it, so what scrolls under it stays apart from it.
    return (
      <View ref={box} onLayout={onBoxLayout} style={[styles.disclosure, CLIP]}>
        <Animated.View onLayout={onHeadLayout} style={[styles.stickyHead, headStyle]}>{toggle}</Animated.View>
        <StickyOffsetContext.Provider value={below}>{props.children}</StickyOffsetContext.Provider>
      </View>
    );
  }
  return (
    <View style={styles.disclosure}>
      {toggle}
      {open ? <View style={styles.disclosureBody}>{props.children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  body: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  footer: { paddingHorizontal: space.lg, paddingTop: space.md, gap: space.sm, backgroundColor: C.card, borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  column: { width: '100%', maxWidth: measure.column, alignSelf: 'center' },
  footerActions: { width: '100%', maxWidth: measure.action, alignSelf: 'center', gap: space.sm },
  pressed: { opacity: 0.7 },
  headerBar: { backgroundColor: C.card, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  headerCentred: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm, backgroundColor: C.bg },
  headerCentredTall: { gap: space.xs, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm, backgroundColor: C.bg },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  headerExtra: { flexDirection: 'row', alignItems: 'center' },
  headerUnder: { flexDirection: 'row', paddingHorizontal: space.sm },
  headerHome: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm, backgroundColor: C.bg },
  homeTitle: { fontSize: T.xxl, fontWeight: '800', color: C.dark },
  centredTitle: { fontSize: T.lg, fontWeight: '800', color: C.dark, textAlign: 'center' },
  roundBtn: { width: target.min, height: target.min, borderRadius: target.min / 2, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  headerBack: { width: target.min, height: target.min, borderRadius: target.min / 2, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', marginLeft: -space.xs },
  crumbs: { alignItems: 'center', gap: 2 },
  crumb: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  crumbTap: { minHeight: 32, justifyContent: 'center' },
  crumbLink: { fontSize: T.sm, fontWeight: '700', color: C.primary, maxWidth: 200 },
  card: { backgroundColor: C.card, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, padding: space.lg, gap: space.md, ...shadow },
  cardCurrent: { borderColor: C.primary, borderWidth: 2 },
  group: { backgroundColor: C.card, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, overflow: 'hidden', ...shadow },
  sectionLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, paddingHorizontal: space.xs, paddingTop: space.md },
  orDivider: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs },
  orRule: { flex: 1, height: StyleSheet.hairlineWidth * 2, backgroundColor: C.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: target.row, paddingHorizontal: space.lg, paddingVertical: space.md, backgroundColor: C.card },
  holdFill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: '#DDD0FA' },
  rowWithAction: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card },
  rowBeside: { flex: 1, minWidth: 0, backgroundColor: 'transparent', paddingRight: space.sm },
  rowAction: { paddingRight: space.lg },
  // A row with a button under it: the pressable part keeps a 48pt target, and the button keeps the gap `below` has.
  rowStack: { backgroundColor: C.card },
  rowClear: { backgroundColor: 'transparent' },
  rowAbove: { minHeight: target.min, paddingBottom: space.xs },
  rowUnder: { flexDirection: 'row', paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.md },
  rowUnderAction: { flex: 1, minWidth: 0, alignItems: 'flex-start' },
  belowAction: { marginTop: space.sm, alignSelf: 'flex-start', maxWidth: '100%' },
  rowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  rowCurrent: { backgroundColor: C.light },
  iconTile: { width: ICON_TILE, height: ICON_TILE, borderRadius: 14, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  disclosure: { backgroundColor: C.card, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, overflow: 'hidden', ...shadow },
  disclosureHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: target.row, paddingHorizontal: space.lg, paddingVertical: space.md },
  disclosureBody: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  stickyHead: { backgroundColor: C.card, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  helpTop: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: space.lg, paddingTop: space.sm },
  helpTopShared: { justifyContent: 'space-between', alignItems: 'center' },
  helpBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  rowBadge: { flexShrink: 1, maxWidth: '40%' },
  rowRight: { flexShrink: 1, maxWidth: '45%', alignItems: 'flex-end' }
});
