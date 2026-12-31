// The rules beside the preview (docs/own-content.md): where a new step
// starts, what each look in the file shows as, one part by itself, and what
// a table's columns hold. A change is made in every file the rule is for,
// and all the content is made and counted again.
import { documentRuleFor, fieldsOf, neededFields, tableRuleFor, SHOWN, type BuiltGuide, type Shown, type SourceFile, type TableField, type TableRule, type TextPart } from '@langquest-next/own-content';
import { useState } from 'react';
import { View } from 'react-native';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { Card, Chip, ChipWrap, Field, Group, Row, SectionLabel, Sheet, SmallBtn, SwitchRow } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { bringBack, leaveOut, levelsIn, looksOf, setColumn, setLook, setPlace, setSteps, setTable, startOf, stepRuleOf, type Look } from './ownContentModel';
import type { OwnContent } from './useOwnContent';
import { fieldName, makesName, shownName } from './words';

function ShownChips(props: { value: Shown | null; onPick: (as: Shown | null) => void }) {
  return (
    <ChipWrap>
      {[null, ...SHOWN].map((as) => (
        <HelpRow key={as ?? 'same'} of="ownContent.look">
          <Chip label={shownName(as)} on={as === props.value} help={t('ownContent.looks.chipHelp')} onPress={() => props.onPick(as)} />
        </HelpRow>
      ))}
    </ChipWrap>
  );
}

/** One paragraph chosen in the file: what it shows as, by itself or with every one that looks the same. */
function PartRules(props: { own: OwnContent; file: SourceFile; part: TextPart; onDone: () => void }) {
  const { own, file, part } = props;
  const starts = startOf(part.text);
  const rule = documentRuleFor(own.rules, file.path);
  // Its first word when a rule goes by that already; else its style, when it has one.
  const look = starts && (rule?.paragraphs.some((r) => r.starts === starts) || !part.style) ? { starts } : part.style ? { style: part.style } : null;
  const alone = own.rules.places[part.id]?.as;
  const [all, setAll] = useState(!!look && !alone);
  const now = alone ?? (look ? rule?.paragraphs.find((r) => r.starts === look.starts && r.style === look.style)?.as : undefined) ?? null;
  const pick = (as: Shown | null) => {
    const clear = setPlace(own.rules, part.id, null);
    own.setRules(all && look ? setLook(clear, file.path, look, as) : setPlace(own.rules, part.id, as ? { as } : null));
  };
  return (
    <Card>
      <View style={{ gap: space.md }}>
        <Text style={txt.xsStrong}>{t('ownContent.looks.shows')}</Text>
        <Text style={txt.smMuted} numberOfLines={3}>{part.text.replace(/\*\*/g, '')}</Text>
        <ShownChips value={now} onPick={pick} />
        {look ? <SwitchRow label={t('ownContent.looks.all')} sub={look.starts ?? look.style ?? ''} on={all} last onToggle={() => setAll(!all)} help={t('ownContent.looks.allHelp')} /> : null}
        <SmallBtn label={t('common.done')} help={t('help.details.done')} onPress={props.onDone} />
      </View>
    </Card>
  );
}

export function DocumentRules(props: { own: OwnContent; guide: BuiltGuide; file: SourceFile; part: TextPart | null; onDone: () => void }) {
  const { own, guide, file } = props;
  const [look, setOpenLook] = useState<Look | null>(null);
  const steps = stepRuleOf(own.rules, file.path);
  const looks = looksOf(file.parts, documentRuleFor(own.rules, file.path));
  if (props.part) return <PartRules key={props.part.id} own={own} file={file} part={props.part} onDone={props.onDone} />;
  const choose = (s: typeof steps) => own.setRules(setSteps(own.rules, file.path, s));
  return (
    <View style={{ gap: space.md }}>
      <Text style={txt.h3}>{t('ownContent.panel.title')}</Text>
      <Text style={txt.smMuted}>{t('ownContent.panel.tap')}</Text>
      <SectionLabel label={t('ownContent.panel.steps')} />
      <ChipWrap>
        {levelsIn(file.parts).map((level) => (
          <HelpRow key={level} of="ownContent.steps">
            <Chip label={t('ownContent.panel.heading', { level })} on={steps.at === 'heading' && steps.level === level} help={t('ownContent.panel.stepsHelp')} onPress={() => choose({ at: 'heading', level })} />
          </HelpRow>
        ))}
        <Chip label={t('ownContent.panel.bold')} on={steps.at === 'bold'} help={t('ownContent.panel.stepsHelp')} onPress={() => choose({ at: 'bold' })} />
        {steps.at === 'starts' ? <Chip label={`${steps.words}…`} on help={t('ownContent.panel.stepsHelp')} onPress={() => undefined} /> : null}
        <Chip label={t('ownContent.panel.one')} on={steps.at === 'none'} help={t('ownContent.panel.oneHelp')} onPress={() => choose({ at: 'none' })} />
      </ChipWrap>
      {looks.length ? (
        <>
          <SectionLabel label={t('ownContent.panel.looks')} />
          <Group>
            {looks.map((l, i) => (
              <HelpRow key={`${l.starts ?? ''}/${l.style ?? ''}`} of="ownContent.lookRow">
                <Row label={l.starts ?? l.style ?? ''} sub={l.example} last={i === looks.length - 1} badge={shownName(l.as)} badgeTone="brand" help={t('ownContent.panel.lookHelp')} onPress={() => setOpenLook(l)} />
              </HelpRow>
            ))}
          </Group>
        </>
      ) : null}
      <PassageField key={guide.key} own={own} id={guide.file} value={guide.ref} />
      {look ? (
        <Sheet visible title={look.starts ?? look.style ?? ''} sub={look.example} onClose={() => setOpenLook(null)}>
          <Text style={txt.xsStrong}>{t('ownContent.looks.shows')}</Text>
          <ShownChips value={look.as} onPick={(as) => { own.setRules(setLook(own.rules, file.path, look, as)); setOpenLook(null); }} />
        </Sheet>
      ) : null}
    </View>
  );
}

/** Which passage a document, a row or a file is about, in the admin's own words ("Luke 10:25-37"). */
export function PassageField(props: { own: OwnContent; id: string; value?: string; label?: string }) {
  const { own } = props;
  const say = (ref: string) => `${own.names.name(ref.slice(0, 3))} ${ref.slice(4)}`;
  const [text, setText] = useState(props.value ? say(props.value) : '');
  const hit = text.trim() ? own.names.find(text) : null;
  const changed = !!hit && hit.ref !== props.value;
  const save = () => { if (hit) own.setRules(setPlace(own.rules, props.id, { ...own.rules.places[props.id], ref: hit.ref })); };
  return (
    <View style={{ gap: space.sm }}>
      <Field label={props.label ?? t('ownContent.passage.label')} value={text} onChangeText={setText} placeholder={t('ownContent.passage.example')} help={t('ownContent.fix.passageHelp')} onSubmit={save} />
      {text.trim() && !hit ? <Text style={txt.smMuted}>{t('ownContent.passage.unknown')}</Text> : null}
      {changed ? <SmallBtn tone="primary" label={t('ownContent.passage.use', { passage: say(hit.ref) })} help={t('ownContent.passage.useHelp')} onPress={save} /> : null}
    </View>
  );
}

const MAKES: TableRule['makes'][] = ['guides', 'notes', 'questions', 'key_words', 'none'];

/** What each row of a table is, and which column holds what. */
export function TableRules(props: { own: OwnContent; file: SourceFile }) {
  const { own, file } = props;
  const [field, setField] = useState<TableField | null>(null);
  const rule = tableRuleFor(own.rules, file);
  const makes = rule?.makes ?? 'none';
  const needed = neededFields(makes);
  const out = own.rules.leaveOut.includes(file.path);
  const choose = (m: TableRule['makes']) => {
    const back = bringBack(own.rules, [file.path]);
    if (m === 'none') { own.setRules(leaveOut(setTable(back, file, { makes: 'none', columns: {} }), [file.path])); return; }
    const keep = Object.fromEntries(Object.entries(rule?.columns ?? {}).filter(([k]) => (fieldsOf(m) as readonly string[]).includes(k)));
    own.setRules(setTable(back, file, { makes: m, columns: keep }));
  };
  const fields = fieldsOf(makes);
  return (
    <View style={{ gap: space.md }}>
      <Text style={txt.h3}>{t('ownContent.table.title')}</Text>
      <ChipWrap>
        {MAKES.map((m) => (
          <HelpRow key={m} of="ownContent.makes">
            <Chip label={makesName(m)} on={m === 'none' ? out : !out && makes === m} help={t('ownContent.table.makesHelp')} onPress={() => choose(m)} />
          </HelpRow>
        ))}
      </ChipWrap>
      {fields.length && !out ? (
        <>
          <SectionLabel label={t('ownContent.table.columns')} />
          <Group>
            {fields.map((f, i) => (
              <HelpRow key={f} of="ownContent.column">
                <Row label={fieldName(f)} last={i === fields.length - 1} sub={rule?.columns[f] ?? t('ownContent.table.noColumn')} {...(needed.includes(f) && !rule?.columns[f] ? { badge: t('common.required'), badgeTone: 'amber' as const } : {})}
                  help={t('ownContent.table.columnHelp')} onPress={() => setField(f)} />
              </HelpRow>
            ))}
          </Group>
        </>
      ) : null}
      {field ? (
        <Sheet visible title={fieldName(field)} sub={t('ownContent.table.which')} onClose={() => setField(null)}>
          <Group>
            {[...(file.columns ?? []), null].map((c, i) => (
              <HelpRow key={c ?? ''} of="ownContent.columnPick">
                <Row role="radio" selected={(rule?.columns[field] ?? null) === c} label={c ?? t('ownContent.table.noColumn')} last={i === (file.columns ?? []).length} help={t('ownContent.table.columnHelp')}
                  {...(c ? { sub: file.parts.flatMap((p) => (p.kind === 'row' ? [p.cells[i] ?? ''] : [])).find(Boolean)?.replace(/<[^>]+>/g, ' ').slice(0, 80) ?? '' } : {})}
                  onPress={() => { own.setRules(setColumn(own.rules, file, field, c)); setField(null); }} />
              </HelpRow>
            ))}
          </Group>
        </Sheet>
      ) : null}
    </View>
  );
}
