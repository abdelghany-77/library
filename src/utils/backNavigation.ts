export type HardwareBackResult = 'handled' | 'exit';

declare global {
  interface Window {
    __waraqHandleHardwareBack?: () => HardwareBackResult;
  }
}

type BackHandler = () => boolean;

const backHandlerStack: BackHandler[] = [];

/**
 * Registers a LIFO back-button interceptor (e.g., for open reader drawers or modals).
 * Return `true` from the handler when it consumed the back press.
 */
export function registerBackHandler(handler: BackHandler): () => void {
  backHandlerStack.push(handler);
  return () => {
    const idx = backHandlerStack.lastIndexOf(handler);
    if (idx !== -1) {
      backHandlerStack.splice(idx, 1);
    }
  };
}

/**
 * Runs registered back handlers from top of stack downward until one consumes the event.
 */
export function runRegisteredBackHandlers(): boolean {
  for (let i = backHandlerStack.length - 1; i >= 0; i--) {
    try {
      if (backHandlerStack[i]()) {
        return true;
      }
    } catch {
      // ignore faulty handler and continue down stack
    }
  }
  return false;
}
