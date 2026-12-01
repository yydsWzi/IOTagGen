import { useEffect } from 'react';
import { createPortal } from 'react-dom';

let activeGuardCount = 0;

function updateBusyCursor(): void {
  document.documentElement.classList.toggle('app-busy', activeGuardCount > 0);
}

interface BusyInteractionGuardProps {
  active: boolean;
}

export function waitForBusyGuardPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

/** Blocks pointer actions during long-running local processing while preserving mouse movement. */
export const BusyInteractionGuard = ({ active }: BusyInteractionGuardProps) => {
  useEffect(() => {
    if (!active) return undefined;
    activeGuardCount += 1;
    updateBusyCursor();
    return () => {
      activeGuardCount = Math.max(0, activeGuardCount - 1);
      updateBusyCursor();
    };
  }, [active]);

  if (!active) return null;
  return createPortal(
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[2147483647] cursor-wait"
      data-busy-interaction-guard="true"
      onContextMenu={(event) => event.preventDefault()}
      onWheel={(event) => event.preventDefault()}
      style={{ touchAction: 'none' }}
    />,
    document.body,
  );
};
