// New language's page: translate (screens/org.tsx NewLanguageSteps).
import { templateBooks } from '@langquest-next/core';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Chip, PrimaryBtn, QuietLinks, Screen, SectionLabel } from '../ui/kit';
import { booksInScope, LANGUAGE_SCOPES, languageScopeLabel } from './orgAdmin';
import { HelpRow } from '../helpMode/helpBadge';
import { Pills } from '../admin/admin';
import type { useNewLanguage } from './useNewLanguage';
import { TranslateQuestion } from '../breakup/TranslateStep';
import type { useTranslate } from '../breakup/useTranslate';
import type { StepFrame } from './NewLanguageStages';

/** What it will translate (its template), then how it is broken up and which part of the Bible (decision 74). */
export function NewLanguageTranslateStep(props: {
  frame: StepFrame; w: ReturnType<typeof useNewLanguage>; ctx: Ctx; title: string; tq: ReturnType<typeof useTranslate>;
  doc: ReturnType<typeof useTranslate>['doc']; goBack: () => void
}) {
  const { header, bodyStyle, page } = props.frame;
  const { ctx, title, tq, doc, goBack } = props;
  const { setStep, scope, setScope, chosenBooks, setChosenBooks } = props.w;
  return (
    <Screen header={header()} bodyStyle={bodyStyle} page={page}
      footer={<>
        {tq.showContinue ? <PrimaryBtn label={t('org.continue')} icon="right" disabled={tq.last ? !tq.ready : !tq.canContinue} help={t('org.newLanguage.continueHelp')}
          onPress={() => { if (!tq.advance()) setStep(3); }} /> : null}
        <QuietLinks items={[{ label: t('common.back'), icon: 'arrowL', help: t('org.newLanguage.backHelp'), onPress: goBack }]} />
      </>}>
      <TranslateQuestion ctx={ctx} t={tq} lang={title} canMake={ctx.session.can('manage_templates')} onMake={() => ctx.go('template_editor', { new: '1', kind: 'outline' })} />
      {doc?.bible && tq.page === 'ways' ? (
        <>
          <SectionLabel label={t('getReady.record.whichPart')} />
          <Pills>
            {/* Choose books starts from the part picked before (the New Testament, say), to change (design principle 12). */}
            {LANGUAGE_SCOPES.map((sc) => (
              <HelpRow key={sc} of={sc === 'custom' ? 'newLanguage.chooseBooks' : 'newLanguage.part'}>
                <Chip label={languageScopeLabel(sc)} on={scope === sc}
                  help={sc === 'custom' ? t('getReady.record.chooseBooksHelp') : t('getReady.record.partHelp')} onPress={() => {
                  if (sc === 'custom' && scope !== 'custom' && chosenBooks.size === 0) setChosenBooks(new Set(booksInScope(doc, scope) ?? templateBooks(doc).map((b) => b.book)));
                  setScope(sc);
                }} />
              </HelpRow>
            ))}
          </Pills>
          {scope === 'custom' ? (
            <Pills>
              {templateBooks(doc).map((b) => (
                <HelpRow key={b.book} of="newLanguage.book">
                  <Chip label={b.name || b.book} on={chosenBooks.has(b.book)} help={chosenBooks.has(b.book) ? t('getReady.record.bookOnHelp') : t('getReady.record.bookOffHelp')}
                    onPress={() => setChosenBooks((cur) => { const next = new Set(cur); if (next.has(b.book)) next.delete(b.book); else next.add(b.book); return next; })} />
                </HelpRow>
              ))}
            </Pills>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
