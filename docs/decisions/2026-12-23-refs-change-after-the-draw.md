# A ref changes after the draw, never during it

Date: 2026-12-23 · By: Caleb Koster · Status: accepted

Reason: about 90 places in the app wrote "the newest value" to a ref while
drawing, and a few drew from a ref. React may start a draw and drop it, so
such a ref can hold a value that no screen shows, and a screen that draws
from a ref does not draw again when it changes. Now a ref that keeps the
newest value for a tap, a gesture or a timer is written in
`useInsertionEffect`, which runs before every other effect of the same draw,
so an effect always reads the new value. What a screen shows is state
(`recording/useWorkspace.ts`, the draft and the session;
`recording/useRecorder.ts`, `shownSession`). A gesture responder is made once
by `ui/usePanResponder.ts`. The lint rules `react-hooks/refs` and
`react-hooks/static-components` hold this in `eslint.config.mjs`. Share nearby
(`apps/mobile/src/nearby/`) is left as it is, and `shell/freeze.tsx` says why
it draws from a ref.
Reverse if: the React Compiler or `useEffectEvent` covers these places and the
refs go.
