import { useContext } from 'react';
import { ModalCoverContext } from './coverContext';

/** What the app puts over a modal's contents (coverContext.ts), as the modal's last child. */
export function ModalCover() {
  const Cover = useContext(ModalCoverContext);
  // eslint-disable-next-line react-hooks/static-components -- the component comes from the provider, which makes it once
  return Cover ? <Cover /> : null;
}
