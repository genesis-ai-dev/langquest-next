// A key word's fields (docs/decisions/2026-11-30-key-word-fields.md): the
// fields its language shows that hold a value (Proper noun, Status, Other
// forms, and any field the organization or the language added), one row
// each, on the word's page and in its sheet over the recorder. On the page,
// whoever fills in key words taps a row to set it (FieldEditor); a switch
// sets Proper noun at once. Recording, Definition, the notes and History are
// the page's own parts, shown or not by the same choice. Someone who may not
// set them, and the sheet over the recorder, see only the fields that hold
// something.
import type { KeyTermField, KeyTermView } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { Disclosure, Field, Group, IconBtn, Ico, PrimaryBtn, Row, SearchField, SectionLabel, Sheet, SmallBtn, Toggle } from '../ui/kit';
import { C, space } from '../ui/theme';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { when } from '../passage/passageView';
import { changeLine, fieldIcon, fieldName, fieldValueLine, isValueField, optionName, statusTone } from './fieldsModel';
import { setWordItem, setWordValue } from './fieldActions';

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
