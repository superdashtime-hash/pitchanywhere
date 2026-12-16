import { useEffect, useRef, useState } from 'react';

import { type CameraLink, type CameraTrouble, type Paint, watchCamera } from '@/lib/cast/camera';
import { drawBall, drawSkeleton } from '@/lib/pose/tracker';

/** The drawings arrive sooner than the picture they belong to. */
const PICTURE_LAG_MS = 90;

/** The phone's camera with skeleton and ball, as a mirror. Draws nothing without a picture; `onAspect` gets null then. `onTrouble` says why when the phone is sending one. */
export function TvPicture({ link, fit, onAspect, onTrouble }: { link: CameraLink; fit: 'cover' | 'contain'; onAspect: (aspect: number | null) => void; onTrouble: (t: CameraTrouble | null) => void }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const image = useRef<HTMLImageElement | null>(null);
  const screen = useRef<HTMLCanvasElement | null>(null);
  const [moving, setMoving] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [still, setStill] = useState<string | null>(null);
  const [mirror, setMirror] = useState(true);
  const report = useRef({ onAspect, onTrouble });
  report.current = { onAspect, onTrouble };

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const paint = (p: Paint) => {
      const c = canvas.current;
      setMirror(p.mirror !== false);
      const w = video.current?.videoWidth || screen.current?.width || image.current?.naturalWidth;
      const h = video.current?.videoHeight || screen.current?.height || image.current?.naturalHeight;
      if (!c || !w || !h) return;
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const ctx = c.getContext('2d');
      if (!ctx) return;
      drawSkeleton(ctx, p.pose, c.width, c.height, p.good);
      if (p.ball) drawBall(ctx, c.height, p.ball.trail, p.ball.bursts, p.ball.t, p.ball.seen);
    };
    let framed = false;
    let shape = '';
    const end = watchCamera(link, {
      stream: setStream,
      still: setStill,
      frame: (f) => {
        framed = f !== null;
        setMoving(framed);
        if (!f) {
          shape = '';
          return;
        }
        const c = screen.current;
        const [w, h] = [f.displayWidth, f.displayHeight];
        // Without a canvas on the page yet this one is skipped: the next is a blink away.
        if (c) {
          if (c.width !== w || c.height !== h) {
            c.width = w;
            c.height = h;
          }
          c.getContext('2d')?.drawImage(f, 0, 0);
        }
        f.close();
        if (shape !== `${w}x${h}`) {
          shape = `${w}x${h}`;
          report.current.onAspect(w / h);
        }
      },
      trouble: (t) => report.current.onTrouble(t),
      paint: (p) => {
        // These come with their picture.
        if (framed) return paint(p);
        const id = setTimeout(() => {
          timers.delete(id);
          paint(p);
        }, PICTURE_LAG_MS);
        timers.add(id);
      },
    });
    return () => {
      end();
      timers.forEach(clearTimeout);
      report.current.onAspect(null);
      report.current.onTrouble(null);
    };
  }, [link]);

  const nothing = !stream && !still && !moving;
  useEffect(() => {
    if (nothing) report.current.onAspect(null);
  }, [nothing]);

  useEffect(() => {
    const v = video.current;
    if (!v || !stream) return;
    v.srcObject = stream;
    v.muted = true;
    v.play().catch(() => {});
  }, [stream]);

  if (nothing) return null;
  const measure = (w: number, h: number) => w && h && onAspect(w / h);
  const style = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: fit, transform: mirror ? 'scaleX(-1)' : undefined } as const;
  return (
    <>
      {stream ? (
        <video
          ref={video}
          playsInline
          muted
          autoPlay
          aria-label="Camera picture"
          onLoadedMetadata={(e) => measure(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
          onResize={(e) => measure(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
          style={style}
        />
      ) : moving ? (
        <canvas ref={screen} role="img" aria-label="Camera picture" style={style} />
      ) : (
        <img ref={image} src={still ?? undefined} alt="Camera picture" onLoad={(e) => measure(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} style={style} />
      )}
      <canvas ref={canvas} style={style} />
    </>
  );
}
