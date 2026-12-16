import { useEffect, useRef } from 'react';

import { shareCamera, type CameraLink } from '@/lib/cast/camera';

/** Shows an open camera on the TV while there is one. Returns what draws the skeleton and ball over it. Web only. */
export function useShareCamera(stream: MediaStream | null, tv: CameraLink | null | undefined) {
  const share = useRef<ReturnType<typeof shareCamera> | null>(null);
  useEffect(() => {
    if (!stream || !tv || typeof RTCPeerConnection === 'undefined') return;
    const s = shareCamera(stream, tv);
    share.current = s;
    return () => {
      share.current = null;
      s.stop();
    };
  }, [stream, tv]);
  return share;
}
