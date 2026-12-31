// The open review links of a passage that this person may close, on the ask
// screen (OpenLinks.tsx). Pure (test/openLinksModel.test.ts).
import { checkName } from '../flows/kindsModel';
import { t } from '../i18n';
import { formatDay } from '../i18n/format';
import type { PassageView } from './passageView';
import type { NameFn } from './recordTextModel';

/** A link as the server lists it (server/reviewLinks.ts PassageLink). */
interface Link {
  id: string; takeId: string; kindId: string; label: string | null; createdBy: string; expiresAt: string; revokedAt: string | null;
}

export interface OpenLinkRow { id: string; label: string; sub: string }

/**
 * The links still open that this person may close: their own, and everyone's
 * for whoever gives out work in the language, as the server allows
 * (apps/web/worker/agent/links.ts). A link whose sharer lost their role plays
 * nothing now but would again if the role came back, so it is listed too.
 */
export function openLinkRows(links: readonly Link[], o: { v: PassageView; me: string; name: NameFn; assigns: boolean; now: number }): OpenLinkRow[] {
  return links.filter((l) => !l.revokedAt && Date.parse(l.expiresAt) > o.now && (l.createdBy === o.me || o.assigns)).map((l) => {
    const check = checkName(l.kindId, o.v.kinds);
    const n = o.v.p.versions.find((x) => x.takeId === l.takeId)?.n;
    return {
      id: l.id, label: l.label ?? check,
      sub: [
        ...(l.label ? [check] : []), ...(n === undefined ? [] : [t('passage.view.version', { n })]),
        ...(l.createdBy === o.me ? [] : [o.name(l.createdBy)]), t('passage.ask.linkCloses', { date: formatDay(l.expiresAt) })
      ].join(' · ')
    };
  });
}
