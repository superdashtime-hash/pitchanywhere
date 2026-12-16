import { useEffect, useRef, useState } from 'react';

import { type CameraLink, type Paint, watchCamera } from '@/lib/cast/camera';
import { drawBall, drawSkeleton } from '@/lib/pose/tracker';

/** The drawings arrive sooner than the picture they belong to. */
const PICTURE_LAG_MS = 90;

/** The phone's camera with skeleton and ball, as a mirror. Draws nothing without a picture; `onAspect` gets null then. */
export function TvPicture({ link, fit, onAspect }: { link: CameraLink; fit: 'cover' | 'contain'; onAspect: (aspect: number | null) => void }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const report = useRef(onAspect);
  report.current = onAspect;

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const paint = (p: Paint) => {
      const c = canvas.current;
      const v = video.current;
      if (!c || !v?.videoWidth) return;
      if (c.width !== v.videoWidth || c.height !== v.videoHeight) {
        c.width = v.videoWidth;
        c.height = v.videoHeight;
      }
      const ctx = c.getContext('2d');
      if (!ctx) return;
      drawSkeleton(ctx, p.pose, c.width, c.height, p.good);
      if (p.ball) drawBall(ctx, c.height, p.ball.trail, p.ball.bursts, p.ball.t, p.ball.seen);
    };
    const end = watchCamera(
      link,
      (s) => {
        setStream(s);
        if (!s) report.current(null);
      },
      (p) => {
        const id = setTimeout(() => {
          timers.delete(id);
          paint(p);
        }, PICTURE_LAG_MS);
        timers.add(id);
      },
    );
    return () => {
      end();
      timers.forEach(clearTimeout);
      report.current(null);
    };
  }, [link]);

  useEffect(() => {
    const v = video.current;
    if (!v || !stream) return;
    v.srcObject = stream;
    v.muted = true;
    v.play().catch(() => {});
  }, [stream]);

  if (!stream) return null;
  const measure = (v: HTMLVideoElement) => v.videoWidth && onAspect(v.videoWidth / v.videoHeight);
  const style = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: fit, transform: 'scaleX(-1)' } as const;
  return (
    <>
      <video ref={video} playsInline muted autoPlay aria-label="Camera picture" onLoadedMetadata={(e) => measure(e.currentTarget)} onResize={(e) => measure(e.currentTarget)} style={style} />
      <canvas ref={canvas} style={style} />
    </>
  );
}
