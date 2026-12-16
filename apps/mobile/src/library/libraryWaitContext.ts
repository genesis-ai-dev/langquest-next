import { createContext } from 'react';

/**
 * True while the library reads under it wait: `useSharedItems`,
 * `useLibraryDocs`, Bible Brain's lists and who uses each template ask
 * nothing until it turns false, and say they are still loading. New
 * language gives it until its six steps are on screen (or a page past
 * them is open): every later step's reads started with the overview, and
 * on a slow Android tablet the six steps came 8 s after the tap. False
 * everywhere else.
 */
export const LibraryWaitContext = createContext(false);
