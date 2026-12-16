import { useEffect, useState } from 'react';

import { exitFullscreen, isFullscreen } from '@/lib/fullscreen';

/** Follows the real full-screen state (people can also leave with Esc or the back gesture), and leaves it on unmount. */
export function useFullscreen(): boolean {
  const [full, setFull] = useState(isFullscreen);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const sync = () => setFull(isFullscreen());
    document.addEventListener('fullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      exitFullscreen();
    };
  }, []);
  return full;
}
