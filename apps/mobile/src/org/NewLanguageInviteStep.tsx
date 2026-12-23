// New language's last step: time to invite people (screens/org.tsx NewLanguage).
import type { Scope } from '@langquest-next/core';
import type { ReactNode } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Header } from '../ui/kit';
import { mayInviteAtAll } from './permissionsModel';
import { InviteSomeone } from '../invites/invite';

/**
 * Last: time to invite people (decision 146, the prototype's Invite after
 * NewLangFlow): each role with what it lets them do, and a code that can
 * put them on the language's checks. After a cluster, its new languages are
 * chips: a code is for one language, as a membership is (decision 108: a
 * cluster is no scope).
 */
export function NewLanguageInviteStep(props: { ctx: Ctx; languages: { languageId: string; name: string }[]; cluster: string | null; top: ReactNode }) {
  const { ctx } = props;
  const scopes = props.languages.map((l) => ({ key: l.languageId, label: l.name, scope: { level: 'language', languageId: l.languageId } as Scope }));
  const first = props.languages[0]!;
  const may = mayInviteAtAll(ctx.session.can('invite_members'), ctx.org.state, ctx.session.actorId, scopes.map((s) => s.scope));
  const names = props.cluster ?? first.name;
  return (
    <InviteSomeone ctx={ctx} scopes={scopes} initialScope={first.languageId} welcome top={props.top}
      header={(back) => <Header title={t('org.home.newLanguage')} sub={names} onBack={back} />}
      label={(scope) => t('admin.invite.teamLabel', { name: scope.label })} onDone={ctx.back}
      disabled={may ? undefined : t('org.newLanguage.inviteLater', { language: names })}
      done={{ help: t('org.newLanguage.doneHelp', { language: names }), onPress: ctx.back }}
      {...(ctx.session.can('manage_roles') ? { onNewRole: (makeId: string) => ctx.go('role_editor', { roleId: 'new', makeId }) } : {})} />
  );
}
