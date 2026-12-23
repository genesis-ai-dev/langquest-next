// The UX demo's UI primitives (ng-langquest-ux src/ui.tsx and the shared
// widgets in screens/shared.tsx), in React Native. Every screen builds on
// these so the app reads as one product: a white header with the passage
// named above the title, cards on a lavender ground, one main button per
// screen, details behind one-line summaries (ADR-013), status in fixed
// colours with an icon (ADR-010), and field-sized targets (ADR-008).
//
// Each part lives in a file of its own (kitIcons, kitLayout, kitButtons,
// kitFields, kitMarks, kitSheets, kitToast, kitChoices); screens import them
// from here.
export { Ico, PlayGlyph, type IconName } from './kitIcons';
export { Screen, Header, HELP_FOOT_ROOM, HelpToggle, HelpTop, Card, Group, SectionLabel, OrDivider, Row, Disclosure } from './kitLayout';
export { PrimaryBtn, GhostBtn, SmallBtn, LinkBtn, QuietLinks, IconBtn, Chip, RemovableChip, ChipRow, ChipWrap, Toggle, HelpInfo } from './kitButtons';
export { Field, SearchField, ShowMore } from './kitFields';
export { FoldHeading } from './FoldHeading';
export { Badge, ProgressBar, MovingBar, Segments, EmptyState, StateMark, StepMarks, KindIcon, NoteCard, Banner } from './kitMarks';
export { Sheet, ReasonSheet } from './kitSheets';
export { ToastView } from './kitToast';
export {
  Glyph, IconTile, BigTop, Question, QuietLink, WorkSteps, ChoiceCard, NumberedSteps, RadioRow, PickCard, DashedRow, Pills, CheckRow, SwitchRow,
  RowLink, CountBadge, LockToggle, type GlyphName
} from './kitChoices';
export type { ToastSpec } from './toastModel';
