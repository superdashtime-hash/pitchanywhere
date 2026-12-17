import { useSyncExternalStore } from 'react';

/** Whether the player asked to scan their ball. The open camera shows the scan over its picture. */
let wanted = false;
const listeners = new Set<() => void>();
let open = 0;

function set(next: boolean) {
  if (next === wanted) return;
  wanted = next;
  listeners.forEach((l) => l());
}

export const startBallScan = () => set(true);
export const endBallScan = () => set(false);

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useBallScanWanted(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => wanted,
    () => false,
  );
}

/** Cameras call this while open, so the scan can use theirs instead of opening a second one. Returns the closer. */
export function cameraOpened(): () => void {
  open++;
  return () => {
    open--;
    if (!open) set(false);
  };
}

export const cameraIsOpen = () => open > 0;
