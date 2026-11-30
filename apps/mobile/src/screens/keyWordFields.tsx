// Key word fields (App only; no demo screen; docs/decisions/2026-11-30-key-word-fields.md).
// What a key word holds besides its words: Recording, Definition, Proper
// noun, Status, Other forms, the notes and History by default, and fields an
// organization or a language adds (text, one choice, several choices, or
// links to other key words). From the organization's Reference material it
// is the organization's: a switch shows or hides a field in every language.
// From a language's, it is that language's: a switch differs from the
// organization only there, and turning it back follows the organization
// again. A field is renamed and its choices changed only where it was made.
import type { KeyTermField, KeyTermFieldKind } from '@langquest-next/core';
import { KEY_TERM_FIELD_KINDS, languageName } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { contractsFor } from '../shell/screenContracts';
import { HelpRow } from '../helpMode/helpBadge';
import { Field, Group, Header, IconBtn, Ico, PrimaryBtn, Row, Screen, SectionLabel, Sheet, SmallBtn, Toggle } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { choicesReady, differsFromOrg, editableAt, fieldIcon, fieldName, fieldsAt, kindIcon, kindName, type ChoiceDraft } from '../keyTerms/fieldsModel';
import { addField, newChoiceId, saveField, toggleField } from '../keyTerms/fieldActions';

/** The mark at the end of a choice's row: a tick when it is picked. */
const tick = (on: boolean) => (on ? <Ico name="check" size={22} color={C.primary} /> : <View style={{ width: 22 }} />);

export function KeyWordFields(ctx: Ctx) {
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
          {choices.map((c, i) => (
            <HelpRow key={c.optionId} of="keyWordFields.choiceDraft">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Field testID={`kwf-choice-${i}`} value={c.label} onChangeText={(v) => setChoice(c.optionId, v)} placeholder={t('keyWordFields.add.choicePlaceholder', { n: i + 1 })}
                    accessibilityLabel={t('keyWordFields.add.choicePlaceholder', { n: i + 1 })} autoCapitalize="sentences" help={t('keyWordFields.add.choiceHelp')} />
                </View>
                <IconBtn name="trash" label={t('keyWordFields.add.removeChoice', { choice: c.label.trim() || t('keyWordFields.add.choicePlaceholder', { n: i + 1 }) })} help={t('keyWordFields.add.removeChoiceHelp')}
                  bg="transparent" color={C.muted} disabled={choices.length <= 1} onPress={() => setChoices((cs) => cs.filter((x) => x.optionId !== c.optionId))} />
              </View>
            </HelpRow>
          ))}
          <SmallBtn label={t('keyWordFields.add.addChoice')} icon="plus" help={t('keyWordFields.add.addChoiceHelp')}
            onPress={() => setChoices((cs) => [...cs, { optionId: newChoiceId(), label: '' }])} />
        </>
      ) : null}
    </Sheet>
  );
}

export const contracts = contractsFor('key_word_fields');
