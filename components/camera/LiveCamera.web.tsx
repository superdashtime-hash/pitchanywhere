import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { canSee, createAnalyzer, type Analyzer } from '@/lib/pose/analyzers';
import { cameraFit } from '@/lib/pose/geometry';
import { PoseStabilizer } from '@/lib/pose/stabilizer';
import { cameraErrorText, drawSkeleton, openTracker } from '@/lib/pose/tracker';

import type { LiveCameraProps } from './types';

/** Camera picture with the skeleton on top. Stays open for a whole session; a new `setKey` starts a fresh count. */
export function LiveCamera(props: LiveCameraProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [videoAspect, setVideoAspect] = useState(4 / 3);
  const [boxAspect, setBoxAspect] = useState(1);

  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    let stream: MediaStream | null = null;

    (async () => {
      try {
        const { stream: s, landmarker } = await openTracker((opened) => {
          stream = opened;
          // Closed while the permission prompt or the model was still loading.
          if (cancelled) opened.getTracks().forEach((t) => t.stop());
        });
        if (cancelled) return;
        const video = videoRef.current!;
        video.srcObject = s;
        video.muted = true;
        await video.play();
        if (cancelled) return;

        const aspect = (video.videoWidth || 640) / (video.videoHeight || 480);
        const stabilizer = new PoseStabilizer(aspect);
        let analyzer: Analyzer | null = null;
        let key = '';
        let clock = 0;
        let reps = 0;
        let last = performance.now();
        let lastUi = 0;
        let lastVideoTime = -1;
        let seen: boolean | null = null;
        latest.current.onStatus('ready');

        const loop = () => {
          if (cancelled) return;
          raf = requestAnimationFrame(loop);
          if (video.readyState < 2 || video.currentTime === lastVideoTime) return;
          lastVideoTime = video.currentTime;
          const now = performance.now();
          const dt = Math.min(500, now - last);
          last = now;
          const res = landmarker.detectForVideo(video, now);
          const raw = res.landmarks?.[0];
          const pose = stabilizer.update(raw ? { image: raw, world: res.worldLandmarks?.[0] } : null, now);
          const p = latest.current;
          let good = canSee(p.kind, pose?.image);
          if (good !== seen) {
            seen = good;
            p.onSeen(good);
          }
          if (p.active) {
            if (!analyzer || key !== p.setKey) {
              key = p.setKey;
              clock = 0;
              reps = 0;
              analyzer = createAnalyzer(p.kind, aspect);
            }
            clock += dt; // Only time spent working counts, so pausing doesn't hurt the score.
            const frame = analyzer.update(pose, clock);
            good = frame.good;
            if (frame.reps > reps) p.onReps(frame.reps - reps);
            reps = frame.reps;
            if (now - lastUi > 100) {
              lastUi = now;
              p.onFrame(frame, analyzer.summary(), key);
            }
          }
          const canvas = canvasRef.current;
          if (canvas) {
            if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
            }
            const ctx = canvas.getContext('2d');
            if (ctx) drawSkeleton(ctx, pose?.image, canvas.width, canvas.height, good);
          }
        };
        raf = requestAnimationFrame(loop);
      } catch (e) {
        if (!cancelled) latest.current.onStatus('error', cameraErrorText(e));
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const picture = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: cameraFit(videoAspect, boxAspect), transform: 'scaleX(-1)' } as const;
  const measure = (v: HTMLVideoElement) => setVideoAspect((v.videoWidth || 4) / (v.videoHeight || 3));
  return (
    <View className="flex-1 overflow-hidden bg-black" onLayout={(e) => setBoxAspect(e.nativeEvent.layout.width / Math.max(1, e.nativeEvent.layout.height))}>
      <video ref={videoRef} playsInline muted aria-label="Your camera" onResize={(e) => measure(e.currentTarget)} onLoadedMetadata={(e) => measure(e.currentTarget)} style={picture} />
      <canvas ref={canvasRef} style={picture} />
    </View>
  );
}
