// Everything a key word's fields draw (docs/decisions/2026-11-30-key-word-fields.md),
// in one module that loads when first needed (lazyFields.tsx), so the web
// app's first visit does not carry it (decision 123):
// - WordFields: the fields a word's language shows that hold a value
//   (Proper noun, Status, Other forms, and any field the organization or the
//   language added), one row each, on the word's page and in its sheet over
//   the recorder. On the page, whoever fills in key words taps a row to set
//   it (FieldEditor); a switch sets Proper noun at once. Recording,
//   Definition, the notes and History are the page's own parts, shown or not
//   by the same choice. Someone who may not set them, and the sheet over the
//   recorder, see only the fields that hold something. FieldHistory lists
//   who changed them.
// - KeyWordFieldsPage: the Key word fields screen. From the organization's
//   Reference material a switch shows or hides a field in every language;
//   from a language's, a switch differs from the organization only there,
//   and turning it back follows the organization again. A field is renamed
//   and its choices changed only where it was made.
// The writes, a field's switch, a new field and its choices and a word's
// values, are fieldWrites.ts.
import { KEY_TERM_FIELD_KINDS, languageName, type KeyTermField, type KeyTermFieldKind, type KeyTermView } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Disclosure, Field, Group, Header, IconBtn, Ico, PrimaryBtn, Row, Screen, SearchField, SectionLabel, Sheet, SmallBtn, Toggle } from '../ui/kit';
import { C, space } from '../ui/theme';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { when } from '../passage/passageView';
import {
  changeLine, choicesReady, differsFromOrg, editableAt, fieldIcon, fieldName, fieldsAt, fieldValueLine, isValueField, kindIcon, kindName, optionName,
  statusTone, type ChoiceDraft
} from './fieldsModel';
import { addField, newChoiceId, saveField, setWordItem, setWordValue, toggleField } from './fieldWrites';

/** The mark at the end of a choice's row: a tick when it is picked. */
const tick = (on: boolean) => (on ? <Ico name="check" size={22} color={C.primary} /> : <View style={{ width: 22 }} />);

export function WordFields(props: {
  ctx: Ctx;
  term: KeyTermView;
  fields: readonly KeyTermField[];
  /** The language's key words, to name the words a field links to. */
  terms: readonly KeyTermView[];
  /** Set by tapping; left out for someone who may not set them, and in the sheet over the recorder. */
  onEdit?: (f: KeyTermField) => void;
}) {
  const { ctx, term } = props;
  const names = useMemo(() => new Map(props.terms.map((x) => [x.termId, x.term])), [props.terms]);
  const termName = (id: string) => names.get(id) ?? null;
  const shown = props.fields.filter((f) => f.shown && isValueField(f) && (props.onEdit || fieldValueLine(f, term.fields, termName)));
  if (shown.length === 0) return null;
  return (
    <View style={{ gap: space.sm }}>
      <SectionLabel label={t('keyWordFields.word.title')} />
      <Group>
        {/* help-each: each row is a different field of the word */}
        {shown.map((f, i) => {
          const last = i === shown.length - 1;
          const name = fieldName(f);
          const value = term.fields.values[f.fieldId]?.value;
          const line = fieldValueLine(f, term.fields, termName);
          if (f.kind === 'yesNo' && props.onEdit) {
            const on = value === 'yes';
            const set = () => void setWordValue(ctx, term.termId, f, on ? 'no' : 'yes');
            return (
              <Row key={f.fieldId} testID={`field-${f.fieldId}`} icon={fieldIcon(f)} label={name} last={last} role="switch" checked={on}
                help={t('keyWordFields.word.switchHelp', { name })} onPress={set}
                right={<Toggle on={on} label={name} drawnOnly onToggle={set} />} />
            );
          }
          const status = f.fieldId === 'status' && line;
          const shows = status ? { badge: line, badgeTone: statusTone(value) } : { sub: line || t('keyWordFields.notSet') };
          return props.onEdit ? (
            <Row key={f.fieldId} testID={`field-${f.fieldId}`} icon={fieldIcon(f)} label={name} last={last} {...shows} muted={!line}
              help={t('keyWordFields.word.setHelp', { name })} onPress={() => props.onEdit!(f)} />
          ) : (
            <Row key={f.fieldId} testID={`field-${f.fieldId}`} icon={fieldIcon(f)} label={name} last={last} {...shows} />
          );
        })}
      </Group>
    </View>
  );
}

/** Who changed the word's fields and when, newest first: shown with History. */
export function FieldHistory(props: { ctx: Ctx; term: KeyTermView; fields: readonly KeyTermField[]; terms: readonly KeyTermView[] }) {
  const { ctx, term } = props;
  const open = ctx.details(`term:${term.termId}:fields`);
  const names = useMemo(() => new Map(props.terms.map((x) => [x.termId, x.term])), [props.terms]);
  const history = term.fields.history;
  if (history.length === 0) return null;
  const latest = history[0]!;
  return (
    <Disclosure icon="history" title={t('keyWordFields.history.title')} open={open.open} onToggle={open.onToggle} testID="field-history"
      summary={`${t('config.keyTerm.changes', { count: history.length })} · ${t('config.keyTerm.latestBy', { name: ctx.name(latest.actorId), when: when(latest.hlc) })}`}>
      {history.map((c) => {
        const f = props.fields.find((x) => x.fieldId === c.fieldId);
        return (
          <View key={c.eventId} style={{ paddingVertical: space.sm, gap: 2 }}>
            <Text style={txt.xs}>{`${f ? fieldName(f) : c.fieldId} · ${ctx.name(c.actorId)} · ${when(c.hlc)}`}</Text>
            <Text style={txt.sm}>{changeLine(f, c, (id) => names.get(id) ?? null)}</Text>
          </View>
        );
      })}
    </Disclosure>
  );
}

/** Setting one field of a word: its definition or other text, one choice, several, linked words, or other forms. */
export function FieldEditor(props: { ctx: Ctx; term: KeyTermView; field: KeyTermField; terms: readonly KeyTermView[]; onClose: () => void }) {
  const { ctx, term, field: f } = props;
  const name = fieldName(f);
  const value = term.fields.values[f.fieldId]?.value ?? (f.fieldId === 'definition' ? term.gloss : '');
  const items = term.fields.items[f.fieldId] ?? [];
  const [text, setText] = useState(f.kind === 'forms' ? '' : value);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (write: () => Promise<boolean>, close: boolean): Promise<boolean> => {
    setBusy(true);
    const ok = await write();
    setBusy(false);
    if (ok && close) props.onClose();
    return ok;
  };
  const toggleItem = (item: string) => void run(() => setWordItem(ctx, term.termId, f, item, !items.includes(item)), false);
  const done = <PrimaryBtn label={t('common.done')} help={t('help.details.done')} onPress={props.onClose} />;

  if (f.kind === 'text') {
    return (
      <Sheet visible title={name} sub={term.term} onClose={props.onClose}
        footer={<PrimaryBtn label={t('common.save')} busy={busy} help={t('keyWordFields.word.saveHelp', { name })}
          onPress={() => void run(() => setWordValue(ctx, term.termId, f, text), true)} />}>
        <Field testID="field-text" value={text} onChangeText={setText} placeholder={name} multiline autoCapitalize="sentences" autoFocus
          help={t('keyWordFields.word.textHelp', { name })} />
      </Sheet>
    );
  }
  if (f.kind === 'choice') {
    return (
      <Sheet visible title={name} sub={term.term} onClose={props.onClose}>
        <Group>
          {f.options.map((o, i) => (
            <HelpRow key={o.optionId} of="keyWordFields.choice">
              <Row testID={`choice-${o.optionId}`} label={optionName(f, o)} role="radio" selected={value === o.optionId} last={i === f.options.length - 1}
                help={t('keyWordFields.word.choiceHelp')} right={tick(value === o.optionId)}
                onPress={() => void run(() => setWordValue(ctx, term.termId, f, value === o.optionId ? '' : o.optionId), true)} />
            </HelpRow>
          ))}
        </Group>
      </Sheet>
    );
  }
  if (f.kind === 'choices') {
    return (
      <Sheet visible title={name} sub={term.term} onClose={props.onClose} noClose footer={done}>
        <Group>
          {f.options.map((o, i) => (
            <HelpRow key={o.optionId} of="keyWordFields.choices">
              <Row testID={`choice-${o.optionId}`} label={optionName(f, o)} role="checkbox" checked={items.includes(o.optionId)} last={i === f.options.length - 1}
                help={t('keyWordFields.word.choicesHelp')} right={tick(items.includes(o.optionId))} onPress={() => toggleItem(o.optionId)} />
            </HelpRow>
          ))}
        </Group>
      </Sheet>
    );
  }
  if (f.kind === 'words') {
    const query = q.trim().toLowerCase();
    const others = props.terms.filter((x) => x.termId !== term.termId && (!query || x.term.toLowerCase().includes(query)));
    const list = [...others.filter((x) => items.includes(x.termId)), ...others.filter((x) => !items.includes(x.termId))].slice(0, 40);
    return (
      <Sheet visible title={name} sub={term.term} onClose={props.onClose} noClose footer={done}>
        <SearchField value={q} onChangeText={setQ} placeholder={t('config.keyTerms.search')} />
        <Group>
          {list.length === 0 ? <Row label={q ? t('common.nothingMatches', { query: q }) : t('config.keyTerms.empty')} muted last /> : null}
          {list.map((x, i) => (
            <HelpRow key={x.termId} of="keyWordFields.word">
              <Row testID={`word-${x.termId}`} icon="key" label={x.term} sub={x.renderings[x.renderings.length - 1]?.rendering} role="checkbox"
                checked={items.includes(x.termId)} last={i === list.length - 1} help={t('keyWordFields.word.linkHelp', { term: term.term })}
                right={tick(items.includes(x.termId))} onPress={() => toggleItem(x.termId)} />
            </HelpRow>
          ))}
        </Group>
      </Sheet>
    );
  }
  // Other forms: the forms the word takes, added and taken off one at a time.
  const add = () => {
    const form = text.trim();
    if (!form || busy) return;
    void run(() => setWordItem(ctx, term.termId, f, form, true), false).then((ok) => { if (ok) setText(''); });
  };
  return (
    <Sheet visible title={name} sub={term.term} onClose={props.onClose} noClose footer={done}>
      {items.length ? (
        <Group>
          {items.map((form, i) => (
            <HelpRow key={form} of="keyWordFields.form">
              <Row testID={`form-${i}`} label={form} last={i === items.length - 1}
                action={<IconBtn name="trash" label={t('keyWordFields.word.removeForm', { form })} help={t('keyWordFields.word.removeFormHelp')}
                  onPress={() => void run(() => setWordItem(ctx, term.termId, f, form, false), false)} bg="transparent" color={C.muted} />} />
            </HelpRow>
          ))}
        </Group>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Field testID="form-new" value={text} onChangeText={setText} placeholder={t('keyWordFields.word.newForm')} onSubmit={add} autoCapitalize="none"
            help={t('keyWordFields.word.newFormHelp', { term: term.term })} />
        </View>
        <SmallBtn label={t('keyWordFields.word.addForm')} icon="plus" help={t('keyWordFields.word.addFormHelp')} onPress={add} disabled={!text.trim() || busy} />
      </View>
    </Sheet>
  );
}

/** The Key word fields screen (`key_word_fields`, its screen function in screens/config.tsx). */
export function KeyWordFieldsPage(props: { ctx: Ctx }) {
  const { ctx } = props;
  const languageView = !!ctx.params['languageId'];
  const languageId = ctx.language.languageId;
  const language = languageView && languageId ? languageName(ctx.org.state, languageId) : null;
  const fields = useMemo(() => fieldsAt(ctx.org.state, ctx.language.state, languageView), [ctx.org.state, ctx.language.state, languageView]);
  const canManage = ctx.session.can('manage_reference');
  const [sheet, setSheet] = useState<KeyTermField | 'new' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toggle = async (f: KeyTermField) => {
    if (!canManage || busy) return;
    setBusy(f.fieldId);
    await toggleField(ctx, f, languageView);
    setBusy(null);
  };
  const sourceLine = (f: KeyTermField): string => {
    const where = f.source === 'builtIn' ? t('keyWordFields.source.builtIn') : f.source === 'organization' ? t('keyWordFields.source.organization') : t('keyWordFields.source.language');
    return f.source === 'builtIn' ? where : `${kindName(f.kind as KeyTermFieldKind)} · ${where}`;
  };
  return (
    <Screen header={<Header title={t('screens.key_word_fields')} sub={language ?? t('keyWordFields.screen.subOrg')} onBack={ctx.back} />}
      footer={canManage ? <PrimaryBtn label={t('keyWordFields.add.title')} icon="plus" help={t('keyWordFields.add.help')} onPress={() => setSheet('new')} /> : undefined}>
      <SectionLabel label={t('keyWordFields.screen.fields')} />
      <Group>
        {/* help-each: each row is a different field, with its own switch */}
        {fields.map((f, i) => {
          const name = fieldName(f);
          const last = i === fields.length - 1;
          const badge = languageView && differsFromOrg(f) ? { badge: t('keyWordFields.screen.notAsOrg'), badgeTone: 'amber' as const } : {};
          const help = f.shown ? t('keyWordFields.screen.hideHelp', { name }) : t('keyWordFields.screen.showHelp', { name });
          if (canManage && editableAt(f, languageView)) {
            return (
              <Row key={f.fieldId} testID={`kwf-${f.fieldId}`} icon={fieldIcon(f)} label={name} sub={sourceLine(f)} muted={!f.shown} last={last} {...badge}
                help={t('keyWordFields.screen.editHelp', { name })} onPress={() => setSheet(f)}
                action={<Toggle testID={`kwf-toggle-${f.fieldId}`} on={f.shown} label={name} help={help} disabled={busy !== null} onToggle={() => void toggle(f)} />} />
            );
          }
          return canManage ? (
            <Row key={f.fieldId} testID={`kwf-${f.fieldId}`} icon={fieldIcon(f)} label={name} sub={sourceLine(f)} muted={!f.shown} last={last} {...badge}
              role="switch" checked={f.shown} disabled={busy !== null} help={help} onPress={() => void toggle(f)}
              right={<Toggle testID={`kwf-toggle-${f.fieldId}`} on={f.shown} label={name} drawnOnly onToggle={() => void toggle(f)} />} />
          ) : (
            <Row key={f.fieldId} testID={`kwf-${f.fieldId}`} icon={fieldIcon(f)} label={name} last={last} {...badge}
              sub={`${sourceLine(f)} · ${f.shown ? t('keyWordFields.screen.shown') : t('keyWordFields.screen.hidden')}`} muted={!f.shown} />
          );
        })}
      </Group>
      <Text style={txt.smMuted}>{languageView ? t('keyWordFields.screen.languageNote') : t('keyWordFields.screen.orgNote')}</Text>
      {sheet ? <FieldSheet ctx={ctx} languageView={languageView} field={sheet === 'new' ? null : sheet} onClose={() => setSheet(null)} /> : null}
    </Screen>
  );
}

/** A new field (its name, its kind and its first choices), or one made here: its name and choices. */
function FieldSheet(props: { ctx: Ctx; languageView: boolean; field: KeyTermField | null; onClose: () => void }) {
  const { ctx, field } = props;
  const [name, setName] = useState(field ? field.name : '');
  const [kind, setKind] = useState<KeyTermFieldKind>(field ? (field.kind as KeyTermFieldKind) : 'text');
  const [choices, setChoices] = useState<ChoiceDraft[]>(field ? field.options.map((o) => ({ optionId: o.optionId, label: o.label })) : [{ optionId: newChoiceId(), label: '' }]);
  const [busy, setBusy] = useState(false);
  const hasChoices = kind === 'choice' || kind === 'choices';
  const ready = choicesReady(kind, name, choices) && !busy;
  const save = async () => {
    if (!ready) return;
    setBusy(true);
    const ok = field ? await saveField(ctx, field, props.languageView, { name, choices }) : await addField(ctx, props.languageView, { name, kind, choices });
    setBusy(false);
    if (ok) props.onClose();
  };
  const setChoice = (optionId: string, label: string) => setChoices((cs) => cs.map((c) => (c.optionId === optionId ? { ...c, label } : c)));
  return (
    <Sheet visible title={field ? t('keyWordFields.edit.title', { name: field.name }) : t('keyWordFields.add.title')} onClose={props.onClose}
      footer={<PrimaryBtn label={t('common.save')} busy={busy} disabled={!ready} help={t('keyWordFields.add.saveHelp')} onPress={() => void save()} />}>
      <Field testID="kwf-name" label={t('keyWordFields.add.name')} value={name} onChangeText={setName} placeholder={t('keyWordFields.add.namePlaceholder')}
        autoCapitalize="sentences" help={t('keyWordFields.add.nameHelp')} autoFocus={!field} />
      <SectionLabel label={t('keyWordFields.add.kind')} />
      {field ? (
        <Group><Row icon={kindIcon(kind)} label={kindName(kind)} last /></Group>
      ) : (
        <Group>
          {/* help-each: each row is a different kind of field */}
          {KEY_TERM_FIELD_KINDS.map((k, i) => (
            <Row key={k} testID={`kwf-kind-${k}`} icon={kindIcon(k)} label={kindName(k)} sub={t(`keyWordFields.kindSub.${k}`)} role="radio" selected={kind === k}
              right={tick(kind === k)} last={i === KEY_TERM_FIELD_KINDS.length - 1} onPress={() => setKind(k)} />
          ))}
        </Group>
      )}
      {hasChoices ? (
        <>
          <SectionLabel label={t('keyWordFields.add.choices')} />
          {choices.map((c, i) => {
            const nth = t('keyWordFields.add.choicePlaceholder', { n: formatNumber(i + 1) });
            return (
            <HelpRow key={c.optionId} of="keyWordFields.choiceDraft">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Field testID={`kwf-choice-${i}`} value={c.label} onChangeText={(v) => setChoice(c.optionId, v)} placeholder={nth}
                    accessibilityLabel={nth} autoCapitalize="sentences" help={t('keyWordFields.add.choiceHelp')} />
                </View>
                <IconBtn name="trash" label={t('keyWordFields.add.removeChoice', { choice: c.label.trim() || nth })} help={t('keyWordFields.add.removeChoiceHelp')}
                  bg="transparent" color={C.muted} disabled={choices.length <= 1} onPress={() => setChoices((cs) => cs.filter((x) => x.optionId !== c.optionId))} />
              </View>
            </HelpRow>
            );
          })}
          <SmallBtn label={t('keyWordFields.add.addChoice')} icon="plus" help={t('keyWordFields.add.addChoiceHelp')}
            onPress={() => setChoices((cs) => [...cs, { optionId: newChoiceId(), label: '' }])} />
        </>
      ) : null}
    </Sheet>
  );
}
