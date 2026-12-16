import { useContext, useEffect, useState, type ReactNode } from 'react';
import { NavigationContext } from '@react-navigation/native';
import { HelpScopeContext, ScreenShowingContext, useHelpMode } from '../helpMode/useHelpMode';

/** Whether this stack screen is focused; outside the navigator (a split's list pane) it always shows. */
function useFocusedSafe(): boolean {
  const navigation = useContext(NavigationContext);
  const [focused, setFocused] = useState(() => navigation?.isFocused() ?? false);
  useEffect(() => {
    if (!navigation) return;
    const on = navigation.addListener('focus', () => setFocused(true));
    const off = navigation.addListener('blur', () => setFocused(false));
    return () => { on(); off(); };
  }, [navigation]);
  return navigation ? focused : true;
}

/**
 * Tells what is drawn in a screen whether it is the one showing. On its own,
 * so another screen opening over this one redraws what asks and not the
 * screen: `children` is the same element until the host draws it again.
 */
export function ScreenScope(props: { children: ReactNode }) {
  const focused = useFocusedSafe();
  const helping = useHelpMode()?.on ?? false;
  return (
    <ScreenShowingContext.Provider value={focused}>
      <HelpScopeContext.Provider value={focused || !helping}>{props.children}</HelpScopeContext.Provider>
    </ScreenShowingContext.Provider>
  );
}
