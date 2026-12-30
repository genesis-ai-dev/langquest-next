// REC-3. Guided Study keeps its numbered step. Other material opens
// directly from the same passage, including when a guide is missing.
import { contentTypeOffered } from '@langquest-next/core';
import type { ComponentProps } from 'react';
import { KeptPictures } from '../helps/KeptPictures';
import { t } from '../i18n';
import { usePassageKeyWords } from '../keyTerms/usePassageKeyWords';
import { referenceStudy } from '../reference/passagesModel';
import { usePassageResources } from '../reference/usePassageResources';
import type { Ctx } from '../shell/ctx';
import { Group, Row } from '../ui/kit';
import { PathGuideLine } from './PathGuideLine';

export function PassageStudy(props: ComponentProps<typeof PathGuideLine> & {
  ctx: Ctx; unitId: string; languageId: string; guided: boolean;
  open: (fallback: boolean) => void;
}) {
  const { ctx, unitId, languageId, guided, open } = props;
  const { result, inApp, notesOf, articlesOf } =
    usePassageResources(ctx, unitId, languageId, false, true);
  const words = usePassageKeyWords(ctx, unitId);
  const { available, pictures } = referenceStudy({
    here: result?.here ?? [], notesOf, articlesOf,
    hasWritten: inApp.length > 0, hasWords: !!(words.words.length || words.own.length)
  });
  if (!available) return <PathGuideLine wait={props.wait} noStudy={props.noStudy} />;
  const previews = ctx.language.online !== false &&
    contentTypeOffered(ctx.org.state, ctx.language.state, 'helps');
  return (
    <Group>
      <Row testID="passage-study-material" icon={guided ? 'book' : 'star'}
        label={guided ? t('passage.else.whatHelps') : t('passage.path.study')}
        sub={guided ? t('passage.else.whatHelpsHelp') : t('openMedia.study')}
        below={pictures.length ? <KeptPictures notes={pictures}
          orgId={previews ? ctx.language.orgId : undefined} /> : null}
        help={t('openMedia.studyHelp')} onPress={() => open(!guided)} last />
    </Group>
  );
}
