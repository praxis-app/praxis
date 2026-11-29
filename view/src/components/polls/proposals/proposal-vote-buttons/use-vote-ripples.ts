import { useRef, useState } from 'react';

// TUNE(vote-animations): Minimum time a tapped ripple
// stays at full strength before fading
const MIN_PEAK_MS = 360;

interface VoteRipple {
  id: number;
  x: number;
  y: number;
  size: number;
  fadeDelayMs: number | null;
}

export const useVoteRipples = () => {
  const [ripples, setRipples] = useState<VoteRipple[]>([]);

  const nextIdRef = useRef(0);
  const heldRef = useRef<{ id: number; startedAt: number } | null>(null);

  const release = () => {
    if (!heldRef.current) {
      return;
    }
    const { id, startedAt } = heldRef.current;
    const fadeDelayMs = Math.max(
      0,
      MIN_PEAK_MS - (performance.now() - startedAt),
    );
    heldRef.current = null;
    setRipples((current) =>
      current.map((ripple) =>
        ripple.id === id ? { ...ripple, fadeDelayMs } : ripple,
      ),
    );
  };

  const press = (button: HTMLElement, point?: { x: number; y: number }) => {
    release();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const rect = button.getBoundingClientRect();
    const isHeld = point !== undefined;
    const x = point ? point.x - rect.left : rect.width / 2;
    const y = point ? point.y - rect.top : rect.height / 2;
    const size =
      2 * Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y));
    const id = nextIdRef.current++;

    setRipples((current) => [
      ...current,
      { id, x, y, size, fadeDelayMs: isHeld ? null : MIN_PEAK_MS },
    ]);
    if (isHeld) {
      heldRef.current = { id, startedAt: performance.now() };
    }
  };

  const remove = (id: number) => {
    setRipples((current) => current.filter((ripple) => ripple.id !== id));
  };

  return { ripples, press, release, remove };
};
