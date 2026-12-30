// Publish's choices (docs/own-content.md): the names, what to leave out this
// time, whom it is offered to and shared with, and the sending itself.
import { useState } from 'react';
import { failureMessage } from '../diagnostics/report';
import { projectOf, shortName } from './ownContentModel';
import type { Holds } from './publishContent';
import type { OwnContent } from './useOwnContent';
import { holdsName } from './words';

/** The page's choices, kept by the page so its footer can publish them. */
export function usePublishChoices(own: OwnContent, orgName: string, toast: (message: string, tone?: 'problem') => void, onPublished: () => void) {
  const [names, setNames] = useState<Partial<Record<Holds, string>>>({});
  const [skip, setSkip] = useState<readonly Holds[]>([]);
  const [keep, setKeep] = useState(true);
  const [offer, setOffer] = useState(true);
  const [share, setShare] = useState(false);
  const [sending, setSending] = useState<{ done: number; total: number } | null>(null);
  const made = own.made;
  const counts: Record<Holds, number> = { bible: made?.built.bible.length ?? 0, guides: made?.docs.guides.length ?? 0, notes: made?.built.notes.length ?? 0, questions: made?.built.questions.length ?? 0, words: made?.built.words.length ?? 0 };
  const has = (Object.keys(counts) as Holds[]).filter((h) => counts[h] > 0);
  const project = projectOf(own.files);
  const [bible, setBible] = useState<{ short?: string; copyright?: string }>({});
  const short = bible.short ?? own.rules.bible?.short ?? project?.short ?? shortName(orgName);
  const copyright = bible.copyright ?? own.rules.bible?.copyright ?? project?.copyright ?? '';
  const nameOf = (h: Holds) => names[h] ?? own.lib.item(own.from?.items[h] ?? '')?.name ?? (h === 'bible' ? project?.name : undefined) ?? `${orgName} · ${holdsName(h)}`;
  const chosen = has.filter((h) => !skip.includes(h));
  const publish = () => {
    setSending({ done: 0, total: 0 });
    own.publish({ titles: Object.fromEntries(chosen.map((h) => [h, nameOf(h).trim() || holdsName(h)])), keep, share, offer, bible: { short: short.trim() || shortName(orgName) || 'B', copyright: copyright.trim() }, onProgress: (done, total) => setSending({ done, total }) })
      .then(onPublished, (e: unknown) => toast(failureMessage('own content publish', e), 'problem'))
      .finally(() => setSending(null));
  };
  return { counts, has, nameOf, chosen, skip, setSkip, setNames, keep, setKeep, offer, setOffer, share, setShare, sending, publish, short, copyright, setBible };
}
export type PublishChoices = ReturnType<typeof usePublishChoices>;
