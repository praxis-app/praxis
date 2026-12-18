let blockCount = 0;
const pendingCallbacks = new Set<() => void>();

export const blockInterruptions = () => {
  blockCount += 1;
  let isReleased = false;
  return () => {
    if (isReleased) {
      return;
    }
    isReleased = true;
    blockCount -= 1;
    if (blockCount > 0) {
      return;
    }
    const callbacks = [...pendingCallbacks];
    pendingCallbacks.clear();
    callbacks.forEach((callback) => callback());
  };
};

export const areInterruptionsBlocked = () => blockCount > 0;

export const whenInterruptible = (callback: () => void) => {
  if (areInterruptionsBlocked()) {
    pendingCallbacks.add(callback);
    return;
  }
  callback();
};
