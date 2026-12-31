// An outline language's map (MAP-6): its folders and what is in them instead
// of books and chapters. Someone who may edit templates also adds, renames,
// moves and removes here (LAN-239, OutlineEdit.tsx), and someone who fills in
// the team's words gives each title in the language, typed or said (LAN-48,
// TranslateTitles.tsx); those parts load when they are needed (lazyMapEdit.tsx).
import type { LanguageState } from '@langquest-next/core';
import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { HelpRow } from '../helpMode/helpBadge';
import { SectionLabel, ShowMore } from '../ui/kit';
import { C, space } from '../ui/theme';
import { PAGE, type Entry } from './mapModel';
import { mapFolders, type MapFolder } from './outlineFolders';
import { QuietIconLink } from './mapParts';
import { TitlePlay } from './TitlePlay';

/** How the map draws what a folder holds (the map's own PassageRows), and its download button. */
export interface FolderParts { rows: (list: Entry[]) => ReactNode; download?: ((f: MapFolder, i: number) => ReactNode) | undefined; onTitles?: (() => void) | undefined }

/** What someone who may change the map gets on it: links at the top, a link beside a folder's name, and places to add. */
export interface OutlineEdits { top: ReactNode; beside: (f: MapFolder) => ReactNode; under: (f: MapFolder) => ReactNode; end: ReactNode }

export interface OutlineProps { ctx: Ctx; state: LanguageState; entries: Entry[]; parts: FolderParts }

export function OutlineFolders(props: OutlineProps & { edits?: OutlineEdits | undefined }) {
  const { ctx, state, entries, parts, edits } = props;
  const [limits, setLimits] = useState<Record<string, number>>({});
  const folders = useMemo(() => mapFolders(state, entries), [state, entries]);
  return (
    <>
      {parts.onTitles || edits ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginLeft: -space.sm }}>
          {parts.onTitles ? <QuietIconLink icon="globe" label={t('map.titles.title')} color={C.primary} detail={t('map.titles.linkHelp')} onPress={parts.onTitles} /> : null}
          {edits?.top}
        </View>
      ) : null}
      {folders.map((f, i) => {
        const key = f.unitId ?? '';
        const limit = limits[key] ?? PAGE;
        const beside = edits?.beside(f);
        return (
          <HelpRow key={key} of="map.section">
            <View style={{ gap: space.sm }}>
              {f.name || beside ? (
                <SectionLabel label={f.name} action={(
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    {f.unitId ? <TitlePlay ctx={ctx} state={state} unitId={f.unitId} /> : null}
                    {beside}
                    {f.entries.length ? parts.download?.(f, i) : null}
                  </View>
                )} />
              ) : null}
              {f.entries.length > 0 ? parts.rows(f.entries.slice(0, limit)) : null}
              <ShowMore remaining={f.entries.length - limit} step={PAGE} onMore={() => setLimits((l) => ({ ...l, [key]: limit + PAGE }))} />
              {edits?.under(f)}
            </View>
          </HelpRow>
        );
      })}
      {edits?.end}
    </>
  );
}
