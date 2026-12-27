// New language's Reference material (decisions.md 146): what its team will
// have, ticked, in its translators' languages, which are pills above it. It comes before
// the review flow, so each check can then say what of it its people see.
// Each kind is one row that opens to its list, as on a ready language's
// Reference material (reference/KindFold.tsx).
import { t } from '../i18n';
import { CheckRow, Question } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { HelpRow } from '../helpMode/helpBadge';
import { OrgLine } from '../verified/VerifiedSeal';
import { joinAnd } from '../i18n/format';
import { KindFold } from '../reference/KindFold';
import { languageLabel } from '../reference/languages';
import { ResourceLanguages } from '../reference/ResourceLanguages';
import type { Ctx } from '../shell/ctx';
import type { MaterialChoice } from './newLanguage';
import { materialGroups, type TickedChoice } from './materialPickerModel';

export function MaterialPicker(props: {
  ctx: Ctx;
  /** The language whose team it is for, by name. */
  team: string;
  /** The languages its material is in, the main one first. */
  languages: readonly string[];
  items: readonly MaterialChoice[];
  on: (key: string) => boolean;
  onToggle: (key: string) => void;
  onLanguages: (codes: string[]) => void;
  loading: boolean;
}) {
  const row = (x: TickedChoice, last: boolean, query: string) => (
    <HelpRow key={x.key} of={`newLanguage.material.${x.kind}`}>
      <CheckRow label={x.label} sub={x.sub} drawSub={x.shared ? (style) => <OrgLine text={x.sub ?? ''} orgName={x.shared?.org_name} orgId={x.shared?.org_id} style={style} /> : undefined} checked={x.on}
        last={last} highlight={query}
        detail={x.on ? t('org.newLanguage.material.onHelp', { language: props.team }) : t('org.newLanguage.material.offHelp', { language: props.team })}
        onToggle={() => props.onToggle(x.key)} />
    </HelpRow>
  );
  return (
    <>
      <ResourceLanguages ctx={props.ctx} languages={props.languages} onChange={props.onLanguages} />
      <Question>{t('org.newLanguage.material.question', { language: props.team })}</Question>
      {/* help-each: each kind says what is in it, and KindFold numbers only the first */}
      {materialGroups(props.items, props.on).map((g) => <KindFold key={g.kind} kind={g.kind} rows={g.rows} row={row} languages={props.languages} find />)}
      {props.items.length === 0 ? (
        <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>
          {props.loading ? t('common.loading') : t('org.newLanguage.material.nothing', { languages: joinAnd(props.languages.map(languageLabel)) })}
        </Text>
      ) : null}
    </>
  );
}
