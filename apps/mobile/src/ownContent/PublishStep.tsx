// Publish (docs/own-content.md): what was made, under names the admin
// chooses, whom it is for, and the wait while it is sent. Nothing is in the
// library, or in front of a team, before this.
import { View } from 'react-native';
import { HelpRow } from '../helpMode/helpBadge';
import { LanguageField } from '../reference/LanguageField';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Badge, Card, Field, Group, Ico, PrimaryBtn, ProgressBar, SwitchRow } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { NumberingCard } from './BiblePreview';
import type { OwnContent } from './useOwnContent';
import type { PublishChoices } from './usePublishChoices';
import { HOLDS_ICON, holdsName } from './words';

export function PublishStep(props: { own: OwnContent; choices: PublishChoices }) {
  const { own, choices: c } = props;
  if (c.sending) {
    return (
      <Card>
        <View style={{ gap: space.md }}>
          <Text style={txt.h3}>{t('ownContent.publish.sending')}</Text>
          <ProgressBar value={c.sending.total ? (c.sending.done / c.sending.total) * 100 : 0} label={t('ownContent.reading.progress', c.sending)} />
          <Text style={txt.smMuted}>{t('ownContent.publish.stay')}</Text>
        </View>
      </Card>
    );
  }
  const again = c.has.some((h) => own.from?.items[h]);
  return (
    <>
      <Text style={txt.body}>{t('ownContent.publish.ask')}</Text>
      {c.has.map((h) => {
        const on = !c.skip.includes(h);
        return (
          <Card key={h}>
            <View style={{ gap: space.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Ico name={HOLDS_ICON[h]} size={20} color={C.primary} />
                <Text style={[txt.h3, { flex: 1 }]}>{`${holdsName(h)} · ${formatNumber(c.counts[h])}`}</Text>
                <Badge label={own.from?.items[h] ? t('ownContent.publish.newVersion') : t('ownContent.publish.new')} tone="green" />
              </View>
              {on ? <Field label={t('ownContent.publish.name')} help={t('help.stock.itsName')} value={c.nameOf(h)} onChangeText={(v) => c.setNames((was) => ({ ...was, [h]: v }))} /> : null}
              {on && h === 'bible' ? (
                <>
                  <Field label={t('ownContent.publish.short')} help={t('ownContent.publish.shortHelp')} testID="own-content-short" value={c.short} onChangeText={(v) => c.setBible((was) => ({ ...was, short: v.slice(0, 12) }))} />
                  <Field label={t('ownContent.publish.copyright')} help={t('ownContent.publish.copyrightHelp')} testID="own-content-copyright" placeholder={t('ownContent.publish.copyrightExample')} multiline value={c.copyright} onChangeText={(v) => c.setBible((was) => ({ ...was, copyright: v.slice(0, 1500) }))} />
                  <LanguageField label={t('ownContent.give.language')} value={own.language} onChange={own.setLanguage} />
                  {/* The preview asks this too: here it is the last chance, for a Bible whose text does not say. */}
                  {own.numbering.known ? null : <NumberingCard own={own} />}
                </>
              ) : null}
              <HelpRow of="ownContent.publishItem">
                <SwitchRow label={t('ownContent.publish.include')} on={on} last help={t('ownContent.publish.includeHelp')} onToggle={() => c.setSkip(on ? [...c.skip, h] : c.skip.filter((x) => x !== h))} />
              </HelpRow>
            </View>
          </Card>
        );
      })}
      <Group>
        <SwitchRow label={t('ownContent.publish.offer')} sub={t('ownContent.publish.offerSub')} on={c.offer} help={t('ownContent.publish.offerHelp')} onToggle={() => c.setOffer(!c.offer)} />
        {again ? <SwitchRow label={t('ownContent.publish.keep')} sub={t('ownContent.publish.keepSub')} on={c.keep} help={t('ownContent.publish.keepHelp')} onToggle={() => c.setKeep(!c.keep)} /> : null}
        <SwitchRow label={t('ownContent.publish.share')} sub={t('ownContent.publish.shareSub')} on={c.share} last help={t('ownContent.publish.shareHelp')} onToggle={() => c.setShare(!c.share)} />
      </Group>
      <Text style={txt.smMuted}>{t('ownContent.publish.after')}</Text>
    </>
  );
}

export function PublishFooter(props: { own: OwnContent; choices: PublishChoices }) {
  const { own, choices: c } = props;
  return <PrimaryBtn icon="check" label={t('ownContent.publish.button', { count: c.chosen.length })} busy={!!c.sending} disabled={!c.chosen.length || !own.ready || !!c.sending} help={t('ownContent.publish.buttonHelp')} onPress={c.publish} />;
}
