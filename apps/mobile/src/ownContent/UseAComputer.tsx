// What a phone, or a window as narrow, shows for Bring in our own content
// (docs/own-content.md): the files and the room for them are on a computer.
import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import { EmptyState, Header, Screen } from '../ui/kit';

export function UseAComputer(props: { ctx: Ctx }) {
  return (
    <Screen header={<Header title={t('screens.own_content')} onBack={props.ctx.back} />}>
      <EmptyState icon="phone" title={t('ownContent.phone.title')} sub={t('ownContent.phone.body')} />
    </Screen>
  );
}
