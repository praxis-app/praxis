import {
  blockInterruptions,
  whenInterruptible,
} from '@/lib/interruption-guard.utils';
import { describe, expect, it, vi } from 'vitest';

describe('whenInterruptible', () => {
  it('runs right away when nothing is blocking', () => {
    const callback = vi.fn();

    whenInterruptible(callback);

    expect(callback).toHaveBeenCalledOnce();
  });

  it('waits until every block is released', () => {
    const callback = vi.fn();
    const releaseCall = blockInterruptions();
    const releaseOther = blockInterruptions();

    whenInterruptible(callback);
    releaseCall();
    releaseCall();
    expect(callback).not.toHaveBeenCalled();

    releaseOther();
    expect(callback).toHaveBeenCalledOnce();
  });
});
