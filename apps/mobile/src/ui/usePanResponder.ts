import { useState } from 'react';
import { PanResponder, type PanResponderCallbacks, type PanResponderInstance } from 'react-native';

/**
 * A gesture responder made once, with the first draw's callbacks. So they read
 * what changes later from refs (a `latest` one kept by an insertion effect),
 * never from props or state directly.
 */
export function usePanResponder(callbacks: () => PanResponderCallbacks): PanResponderInstance {
  const [responder] = useState(() => PanResponder.create(callbacks()));
  return responder;
}
