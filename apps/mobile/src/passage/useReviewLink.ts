// The review link someone without the app gets, on the ask screen: its
// options, making it on the server, and sharing it in the person's own
// messages (docs/decisions/2026-12-26-someone-without-the-app-gets-a-review-link.md).
import { useRef, useState } from 'react';
import { t } from '../i18n';
import { makeReviewLink } from '../server/reviewLinks';
import type { Ctx } from '../shell/ctx';
import { shareText } from '../ui/share';
import { linkMessage, linkSpec, NO_LINK_PICKS, type AskModel, type LinkPicks } from './askModel';
import type { PassageView } from './passageView';

export function useReviewLink(ctx: Ctx) {
  const [picks, setPicks] = useState<LinkPicks>(NO_LINK_PICKS);
  const [link, setLink] = useState<{ id: string; url: string } | null>(null);
  const [making, setMaking] = useState(false);

  /** A link keeps what it was made with, so another choice makes another link. */
  const choice = useRef(0);
  const pick = (over: Partial<LinkPicks>) => { choice.current += 1; setPicks((p) => ({ ...p, ...over })); setLink(null); };

  /** `takeId`: the version the ask button belonged to, else the latest. */
  const make = async (v: PassageView, model: AskModel, takeId?: string) => {
    const spec = linkSpec({ v, orgId: ctx.language.orgId, model, picks, ...(takeId ? { takeId } : {}) });
    if (!spec) return ctx.toast(t('passage.ask.linkNotUploaded'), 'problem');
    const asked = choice.current;
    setMaking(true);
    const made = await makeReviewLink(spec);
    setMaking(false);
    // A choice changed while the server answered: this link is not the one on screen.
    if (asked !== choice.current) return;
    if ('url' in made) return setLink(made);
    ctx.toast(made.problem === 'offline' ? t('passage.ask.linkOffline')
      : made.problem === 'no_version' ? t('passage.ask.linkNotUploaded') : t('passage.ask.linkFailed'), 'problem');
  };

  /** The whole message as it will be shared, once there is a link. */
  const messageOf = (v: PassageView, words: string) => (link ? linkMessage({ passage: v.title, language: v.language, url: link.url, words }) : '');

  /** The link on screen was closed (OpenLinks.tsx): it is no longer there to share. */
  const closed = (id: string) => setLink((l) => (l?.id === id ? null : l));

  const share = async (message: string) => {
    const shared = await shareText(message);
    if (shared === 'copied') ctx.toast(t('reports.field.copied'));
    else if (shared === 'failed') ctx.toast(t('org.qr.couldNotShare'), 'problem');
  };

  return { picks, pick, made: link !== null, madeId: link?.id ?? null, closed, making, make, messageOf, share };
}
