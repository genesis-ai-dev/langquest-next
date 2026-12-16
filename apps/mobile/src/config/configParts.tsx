// Parts the configuration screens (screens/config.tsx and the parts it draws) share.
import { useState, type ReactNode } from 'react';
import { Text } from '../ui/text';
import { Card, Group, ShowMore } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { STEP } from './screenHelpers';

export function Intro(props: { children: ReactNode }) {
  return <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{props.children}</Text>;
}

/** A list capped at 25 with "Show more" (ADR-009). */
export function Capped<T>(props: { items: T[]; render: (item: T, last: boolean) => ReactNode; empty?: string }) {
  const [n, setN] = useState(STEP);
  if (props.items.length === 0) {
    return props.empty ? <Card><Text style={txt.smMuted}>{props.empty}</Text></Card> : null;
  }
  const shown = props.items.slice(0, n);
  return (
    <>
      <Group>{shown.map((item, i) => props.render(item, i === shown.length - 1))}</Group>
      <ShowMore remaining={props.items.length - n} step={STEP} onMore={() => setN(n + STEP)} />
    </>
  );
}
