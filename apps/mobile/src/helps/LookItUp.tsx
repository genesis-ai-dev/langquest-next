// "Look it up" on a key word's page (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md):
// the articles for the word in the dictionaries the team has, the one it was
// taken from first, then by its spelling. Nothing shows when the team has no
// dictionary. It reads the library itself, not through the reference
// screens' models, so it loads in a chunk of its own (helps/lazyDictionary.tsx).
import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { articlesForTerm } from '../reference/dictionaryModel';
import type { Ctx } from '../shell/ctx';
import { Group, Row } from '../ui/kit';
import { DictionarySheet } from './lazyDictionary';
import { useDictionaries } from './useDictionaries';

export function LookItUp(props: { ctx: Ctx; termId: string; term: string }) {
  const { ctx } = props;
  const dicts = useDictionaries(ctx);
  const found = useMemo(() => articlesForTerm(dicts, { termId: props.termId, term: props.term }), [dicts, props.termId, props.term]);
  const [open, setOpen] = useState(false);
  if (!dicts.length) return null;
  const first = found[0];
  return (
    <>
      <Group>
        <Row icon="search" label={t('reference.dictionary.lookItUp')} last help={t('reference.dictionary.lookItUpHelp')}
          sub={found.length ? found.map((f) => f.name).filter((n, i, all) => all.indexOf(n) === i).join(' · ') : t('reference.dictionary.noArticle')}
          {...(found.length ? { badge: t('reference.dictionary.articles', { count: found.length }) } : {})}
          onPress={() => setOpen(true)} />
      </Group>
      {open ? (
        <DictionarySheet orgId={ctx.language.orgId} dicts={dicts} start={first ? { itemId: first.itemId, id: first.word.id } : null}
          {...(first ? {} : { query: props.term })} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}
