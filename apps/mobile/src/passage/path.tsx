// The passage path as Ryder drew it (decision 71; demo a-path, a-pathFeedback,
// a-pathLesson): the recording's own steps numbered down a line, the lit
// one in a card, then the team's checks on the same line, numbered on. Checks
// that happen at the same time share one number in one band; no words say the
// order (Caleb Koster, 2026-12-18). The steps come from pathModel.ts; this
// only draws them.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { HelpInfo, Ico, type IconName } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { C, radius, space, target, TINT } from '../ui/theme';
import { teamRuns, type PathStep, type PathStepKind, type TeamStep } from './pathModel';
import type { Ctx } from '../shell/ctx';
import { PeopleLine } from '../checks/parts';
import { a11yState } from '../ui/a11yModel';

const STEP_ICON: Record<PathStepKind, IconName> = { study: 'star', record: 'mic', publish: 'send', feedback: 'chat', fix: 'mic' };

/** What each step does, as help mode says it. */
function stepHelp(kind: PathStepKind): string {
  switch (kind) {
    case 'study': return t('passage.path.help.study');
    case 'record': return t('passage.path.help.record');
    case 'publish': return t('passage.path.help.publish');
    case 'feedback': return t('passage.path.help.feedback');
    case 'fix': return t('passage.path.help.fix');
  }
}

/** What a step's round mark says (its tick, number or dash), as help mode says it. */
function stateHelp(state: PathStep['state']): string {
  switch (state) {
    case 'done': return t('passage.path.help.state.done');
    case 'current': return t('passage.path.help.state.current');
    case 'todo': return t('passage.path.help.state.todo');
    case 'passed': return t('passage.path.help.state.passed');
  }
}

/** A team row with nothing to tap still explains itself while help is on (its icon and status). */
const INFO = () => undefined;

/** A team check's round mark, by its state: a check under way is a number in the brand colour, not the lit step's solid one. */
function teamDot(state: TeamStep['state']): PathStep['state'] | 'active' {
  switch (state) {
    case 'done': return 'done';
    case 'setAside': case 'movedPast': return 'passed';
    case 'waiting': case 'attention': return 'active';
    default: return 'todo';
  }
}

function Dot(props: { n: number; state: PathStep['state'] | 'active' }) {
  const { state } = props;
  if (state === 'active') {
    return <View style={[styles.dot, styles.dotActive]}><Text style={[styles.dotNum, { color: C.primary }]}>{props.n}</Text></View>;
  }
  if (state === 'done') {
    return <View style={[styles.dot, { backgroundColor: C.green }]}><Ico name="check" size={22} color={C.white} strokeWidth={3} /></View>;
  }
  if (state === 'current') {
    return <View style={[styles.dot, { backgroundColor: C.primary }]}><Text style={[styles.dotNum, { color: C.white }]}>{props.n}</Text></View>;
  }
  if (state === 'passed') {
    return <View style={[styles.dot, styles.dotTodo]}><Text style={[styles.dotNum, { color: C.faint }]}>–</Text></View>;
  }
  return <View style={[styles.dot, styles.dotTodo]}><Text style={[styles.dotNum, { color: C.muted }]}>{props.n}</Text></View>;
}

function StepRow(props: {
  step: PathStep;
  n: number;
  last: boolean;
  lineDone: boolean;
  onPress?: (() => void) | undefined;
  /** Inside the lit step's card: a note to hear, the feedback. */
  extra?: ReactNode;
}) {
  const { step } = props;
  const lit = step.state === 'current';
  const detail = t('passage.path.help.withMark', { help: stepHelp(step.kind), mark: stateHelp(step.state) });
  const spot = useHelpSpot(step.title, detail, props.onPress);
  const press = spot.onPress;
  // The card's own words are the step's button; what sits inside the lit card (a note or the feedback to
  // play) has buttons of its own, so it stays outside that button (a button in a button breaks the web).
  const head = (
    <>
      <View style={styles.titleRow}>
        <Ico name={STEP_ICON[step.kind]} size={20} color={step.state === 'done' ? C.dark : lit ? C.primary : C.muted} />
        <Text style={[styles.stepTitle, step.state === 'todo' || step.state === 'passed' ? { color: C.muted } : null]}>{step.title}</Text>
      </View>
      {step.sub ? <Text style={[txt.smMuted, { marginTop: 2 }]}>{step.sub}</Text> : null}
    </>
  );
  return (
    // An id for the whole row, its tick on the left too: a tutorial lights the step with it (follow-progress-as-a-viewer).
    <View style={styles.row} testID={`path-row-${step.kind}`}>
      <View style={styles.rail}>
        <Dot n={props.n} state={step.state} />
        {!props.last ? <View style={[styles.line, { backgroundColor: props.lineDone ? C.green : C.border }]} /> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, paddingBottom: props.last ? 0 : space.lg }}>
        <View style={lit ? styles.litCard : styles.plain}>
          {press ? (
            <Pressable testID={`path-step-${step.kind}`} onPress={press} accessibilityRole="button" accessibilityLabel={[`${props.n}. ${step.title}`, step.sub].filter(Boolean).join('. ')}
              {...a11yState({ selected: lit }, 'button', 'current')} style={({ pressed }) => pressed && { opacity: 0.75 }}>
              {head}
              <HelpBadge spot={spot} />
            </Pressable>
          ) : <HelpInfo label={step.title} detail={detail}>{head}</HelpInfo>}
          {props.extra ? <View style={{ marginTop: space.sm }}>{props.extra}</View> : null}
        </View>
      </View>
    </View>
  );
}

/**
 * One check by the team, as its own card with space around it: what people
 * do there in a round tile coloured by the state, the state's mark on the
 * tile, the check's name, what is happening with it, and who does it. Tapping
 * opens the step's sheet when there is something to do there.
 */
function TeamRow(props: { ctx: Ctx; step: TeamStep; n: number; together: boolean; people: string[] | null; onPress?: () => void }) {
  const { step } = props;
  const said = step.status
    ? (props.onPress ? t('passage.path.help.team', { status: step.status }) : t('passage.path.help.teamView', { status: step.status }))
    : (props.onPress ? t('passage.path.help.teamTodo') : t('passage.path.help.teamViewTodo'));
  // Checks at the same time say so in help mode: their shared number is the only other sign.
  const status = props.together ? t('passage.path.help.withMark', { help: said, mark: t('passage.path.help.sameNumber') }) : said;
  // The lock on a check that must pass says so; the other icons say what the status beside them says.
  const locked = step.checkpoint && step.state !== 'done' && step.state !== 'movedPast';
  // What the grey and amber marks mean, as History and the step sheet say it.
  const mark = locked ? t('passage.path.help.checkpoint') : step.state === 'movedPast' ? t('passage.record.sheet.movedPast')
    : step.state === 'setAside' ? t('passage.page.marks.skipped') : '';
  const spot = useHelpSpot(step.name, mark ? t('passage.path.help.withMark', { help: status, mark }) : status, props.onPress ?? INFO);
  const press = props.onPress || spot.id ? spot.onPress : undefined;
  const look = teamLook(step);
  return (
    <Pressable testID={step.part === 'check' ? `team-row-${step.kindId}-check` : `team-row-${step.kindId}`} onPress={press} disabled={!press} accessibilityRole="button"
      accessibilityLabel={[`${props.n}. ${step.name}`, step.status].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.teamCard, pressed && { opacity: 0.7 }]}>
      <View style={[styles.teamTile, { backgroundColor: look.tile }]} testID="team-row-icon">
        <Ico name={step.part === 'make' ? 'mic' : 'search'} size={20} color={look.color} strokeWidth={2.2} />
        {look.mark ? <View style={[styles.teamMark, { backgroundColor: look.tile }]}><Ico name={look.mark} size={14} color={look.color} strokeWidth={3} /></View> : null}
      </View>
      <HelpBadge spot={spot} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={styles.teamName}>{step.name}</Text>
        {step.status ? <Text style={[txt.smMuted, step.state === 'attention' ? { color: TINT.amberText } : null]}>{step.status}</Text> : null}
        {props.people && props.people.length ? <PeopleLine ctx={props.ctx} people={props.people} size={22} /> : null}
      </View>
      {props.onPress ? <Ico name="right" size={20} color={C.muted} /> : null}
    </Pressable>
  );
}

/**
 * A team check's colours and the small mark on its tile. The tile's icon says
 * what people do there: a microphone to make something, a magnifying glass to
 * check something (Caleb Koster, 2026-12-08). Only a check that passed gets
 * the green tick; one set aside is grey with the skip mark, as the step sheet
 * and the versions grid draw it, and a checkpoint moved past without its check
 * is an amber flag, as History marks it (UI audit, finding 86).
 */
function teamLook(step: TeamStep): { mark: IconName | null; color: string; tile: string } {
  switch (step.state) {
    case 'done': return { mark: 'check', color: TINT.greenText, tile: TINT.green };
    case 'setAside': return { mark: 'skip', color: TINT.grayText, tile: TINT.gray };
    case 'movedPast': return { mark: 'flag', color: TINT.amberText, tile: TINT.amber };
    case 'attention': return { mark: step.checkpoint ? 'lock' : 'chat', color: TINT.amberText, tile: TINT.amber };
    case 'waiting': return { mark: step.checkpoint ? 'lock' : 'clock', color: C.primary, tile: C.light };
    default: return { mark: step.state === 'locked' || step.checkpoint ? 'lock' : null, color: C.muted, tile: C.bg };
  }
}

/** May the line from one mark to the next be green: this one is behind the passage and the next has begun. */
const reached = (state: TeamStep['state'] | undefined) => state !== undefined && state !== 'todo' && state !== 'locked';

export function PassagePath(props: {
  ctx: Ctx;
  steps: PathStep[];
  /** Who is on each check (decision 91). */
  peopleOf?: (kindId: string) => string[];
  team: TeamStep[];
  onStep: (step: PathStep) => (() => void) | undefined;
  onTeamStep: (step: TeamStep) => (() => void) | undefined;
  /** Shown inside the lit step's card. */
  extraFor: (step: PathStep) => ReactNode;
}) {
  const { steps, team } = props;
  // The team's numbers go on from the recording's own; a run of checks at the same time shares one.
  const runs = teamRuns(team, steps.length);
  const flat = runs.flatMap((run) => run.rows);
  return (
    <View>
      {/* help-each: each step does something different (study, record, publish, feedback) */}
      {steps.map((s, i) => {
        const next = steps[i + 1];
        const last = i === steps.length - 1 && team.length === 0;
        const lineDone = s.state === 'done' && (next ? next.state !== 'todo' : reached(flat[0]?.state));
        return <StepRow key={s.kind} step={s} n={i + 1} last={last} lineDone={lineDone} onPress={props.onStep(s)} extra={props.extraFor(s)} />;
      })}
      {runs.map(({ n, rows: run }) => {
        const together = run.length > 1;
        const rows = run.map((step) => {
          const at = flat.indexOf(step);
          const last = at === flat.length - 1;
          return (
            <View key={step.key} style={styles.row}>
              <View style={styles.rail}>
                <Dot n={n} state={teamDot(step.state)} />
                {!last ? <View style={[styles.line, { backgroundColor: step.state === 'done' && reached(flat[at + 1]?.state) ? C.green : C.border }]} /> : null}
              </View>
              <View style={{ flex: 1, minWidth: 0, paddingBottom: last ? 0 : space.md }}>
                <HelpRow of="path.teamCheck">
                  <TeamRow ctx={props.ctx} step={step} n={n} together={together} people={props.peopleOf ? props.peopleOf(step.kindId) : null}
                    {...(props.onTeamStep(step) ? { onPress: props.onTeamStep(step)! } : {})} />
                </HelpRow>
              </View>
            </View>
          );
        });
        // A run of checks at the same time sits in one band, so the shared number reads as one step.
        return together ? <View key={run[0]!.key} style={styles.band} testID="path-same-time">{rows}</View> : rows;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.md },
  rail: { width: 44, alignItems: 'center' },
  line: { flex: 1, width: 3, borderRadius: 2, marginTop: space.xs, minHeight: 12 },
  dot: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  dotTodo: { backgroundColor: C.card, borderWidth: 1.5, borderColor: C.border },
  dotActive: { backgroundColor: C.light, borderWidth: 2, borderColor: C.primary },
  dotNum: { fontSize: 17, fontWeight: '800' },
  plain: { paddingTop: 10, minHeight: target.min },
  litCard: { backgroundColor: C.card, borderRadius: radius.xl, borderWidth: 2, borderColor: C.primary, padding: space.lg, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stepTitle: { fontSize: 19, fontWeight: '800', color: C.dark, flexShrink: 1 },
  // The band reaches a little past the line on each side, so the marks and cards inside keep their places.
  band: { backgroundColor: C.light, borderRadius: radius.xl, marginHorizontal: -space.sm, paddingHorizontal: space.sm, paddingTop: space.sm, marginBottom: space.md },
  teamCard: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: target.row, paddingVertical: space.md, paddingHorizontal: space.md + 2,
    borderRadius: radius.lg, borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  teamTile: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  // Big enough to cover a corner of the icon, so the state reads first (Caleb Koster, 2026-12-08).
  teamMark: { position: 'absolute', right: -6, bottom: -6, width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: C.card,
    alignItems: 'center', justifyContent: 'center' },
  teamName: { fontSize: 17, fontWeight: '800', color: C.dark }
});
