import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { SavingMark, type SavingState } from '@/components/video/SavingMark';
import { useCameraSettings, useCameraZoom } from '@/hooks/useCameraSettings';
import { useShareCamera } from '@/hooks/useShareCamera';
import { BallScanOverlay } from '@/components/camera/BallScanOverlay';
import { cameraOpened } from '@/hooks/useBallScan';
import { BallFinder } from '@/lib/ball/finder';
import { tapToPicture } from '@/lib/ball/tracker';
import { canSee, createAnalyzer, type Analyzer } from '@/lib/pose/analyzers';
import { cameraFit } from '@/lib/pose/geometry';
import { PoseStabilizer } from '@/lib/pose/stabilizer';
import { cameraErrorText, drawBall, drawSkeleton, newPictures, openTracker, playerReader } from '@/lib/pose/tracker';
import { followsBall } from '@/lib/pose/workout';
import { film, type Filming } from '@/lib/video/recorder';

import type { BallStatus, LiveCameraProps } from './types';

/** Camera picture with the skeleton and the ball on top. Tapping the ball teaches it what to follow. Stays open for a whole session; a new `setKey` starts a fresh count. */
export function LiveCamera(props: LiveCameraProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [videoAspect, setVideoAspect] = useState(4 / 3);
  const [box, setBox] = useState({ w: 1, h: 1 });
  const finderRef = useRef<BallFinder | null>(null);
  const [open, setOpen] = useState<MediaStream | null>(null);
  const share = useShareCamera(open, props.tv);
  const options = useCameraSettings();
  const look = useRef(options);
  look.current = options;
  useCameraZoom(open, options.zoom);
  const [saving, setSaving] = useState<SavingState>({ saving: false, problem: null });

  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    let stream: MediaStream | null = null;
    /** The video of the current set. */
    let filming: Filming | null = null;
    let closeScan = () => {};
    let finderScan = look.current.ballScan;

    (async () => {
      try {
        const { stream: s, landmarker } = await openTracker(look.current, (opened) => {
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
        closeScan = cameraOpened();

        const aspect = (video.videoWidth || 640) / (video.videoHeight || 480);
        const readPlayer = playerReader(landmarker, new PoseStabilizer(aspect));
        let analyzer: Analyzer | null = null;
        let key = '';
        let clock = 0;
        let reps = 0;
        let last = performance.now();
        let lastUi = 0;
        const fresh = newPictures(video);
        let seen: boolean | null = null;
        let ballStatus: BallStatus | null = null;
        let ballSeenAt = -Infinity;
        let touches = 0;
        const trail: { t: number; x: number; y: number; r: number }[] = [];
        const bursts: { t: number; x: number; y: number; area: string }[] = [];
        latest.current.onStatus('ready');
        setOpen(s);

        let filmed = '';
        /** One video per set: waits while the set is paused and ends when the next one starts. */
        const keepFilming = (p: LiveCameraProps) => {
          if (filming && (!p.save || p.setKey !== filmed)) {
            void filming.stop();
            filming = null;
          }
          if (!p.active) filming?.pause();
          else if (filming) filming.resume();
          else if (p.save && p.setKey !== filmed) {
            filmed = p.setKey;
            filming = film(s, p.save, { video, onState: (on, problem) => !cancelled && setSaving((was) => (was.saving === on && was.problem === problem ? was : { saving: on, problem })) });
          }
        };

        const loop = () => {
          if (cancelled) return;
          raf = requestAnimationFrame(loop);
          // The camera's clock, not ours: touches show up as changes of speed, so timing has to be exact.
          const vt = fresh();
          if (vt === null) return;
          const now = performance.now();
          const dt = Math.min(500, now - last);
          last = now;
          const pose = readPlayer(video, now);
          const p = latest.current;
          keepFilming(p);
          let good = canSee(p.kind, pose?.image);
          if (good !== seen) {
            seen = good;
            p.onSeen(good);
          }
          const follow = followsBall(p.kind);
          // A new scan of the ball means starting over with it.
          if (finderScan !== look.current.ballScan) {
            finderScan = look.current.ballScan;
            finderRef.current = null;
          }
          if (follow) finderRef.current ??= new BallFinder(finderScan);
          const finder = follow ? finderRef.current : null;
          const fix = finder?.update(video, pose, vt) ?? null;
          if (fix) {
            ballSeenAt = vt;
            trail.push(fix);
          }
          while (trail.length && vt - trail[0].t > 700) trail.shift();
          const status: BallStatus = !finder ? 'off' : vt - ballSeenAt < 700 ? 'seen' : finder.ready ? 'lost' : 'loading';
          if (status !== ballStatus) {
            ballStatus = status;
            p.onBall?.(status);
          }
          if (p.active) {
            if (!analyzer || key !== p.setKey) {
              key = p.setKey;
              clock = 0;
              reps = 0;
              touches = 0;
              analyzer = createAnalyzer(p.kind, aspect);
            }
            clock += dt; // Only time spent working counts, so pausing doesn't hurt the score.
            const frame = analyzer.update(pose, clock, finder ? { t: vt, fix } : undefined);
            if (frame.ball && frame.ball.touches > touches) {
              // Touches are confirmed a moment later, so mark where the ball was then.
              const at = trail.reduce<(typeof trail)[number] | null>((m, q) => (Math.abs(q.t - (vt - 230)) < Math.abs((m?.t ?? -Infinity) - (vt - 230)) ? q : m), null);
              if (at) bursts.push({ t: vt, x: at.x, y: at.y, area: frame.ball.last?.split(' ').find((word) => word !== 'left' && word !== 'right') ?? '' });
              if (bursts.length > 4) bursts.shift();
              touches = frame.ball.touches;
            }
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
            if (ctx) {
              drawSkeleton(ctx, look.current.skeleton ? pose?.image : undefined, canvas.width, canvas.height, good);
              if (finder && look.current.ball) drawBall(ctx, canvas.height, trail, bursts, vt, fix !== null);
            }
          }
          share.current?.paint({ pose: look.current.skeleton ? pose?.image : undefined, good, mirror: look.current.mirror, ball: finder && look.current.ball ? { trail, bursts, t: vt, seen: fix !== null } : undefined });
        };
        raf = requestAnimationFrame(loop);
      } catch (e) {
        if (!cancelled) latest.current.onStatus('error', cameraErrorText(e));
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      // Before the camera goes off, so the last moment is in it.
      void filming?.stop();
      stream?.getTracks().forEach((t) => t.stop());
      finderRef.current = null;
      closeScan();
    };
    // Another camera or picture size means opening it again.
  }, [options.deviceId, options.facing, options.quality]);

  const fit = cameraFit(videoAspect, box.w / box.h);
  const onTap = (e: { clientX: number; clientY: number; currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    const at = tapToPicture({ x: options.mirror ? e.clientX - r.left : r.right - e.clientX, y: e.clientY - r.top }, { w: r.width, h: r.height }, videoAspect, fit);
    if (at) finderRef.current?.teach(at.x, at.y);
  };
  const picture = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: fit, transform: options.mirror ? 'scaleX(-1)' : undefined } as const;
  const measure = (v: HTMLVideoElement) => setVideoAspect((v.videoWidth || 4) / (v.videoHeight || 3));
  return (
    <View className="flex-1 overflow-hidden bg-black" onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: Math.max(1, e.nativeEvent.layout.height) })}>
      <video ref={videoRef} playsInline muted aria-label="Your camera" onResize={(e) => measure(e.currentTarget)} onLoadedMetadata={(e) => measure(e.currentTarget)} style={picture} />
      <canvas ref={canvasRef} style={picture} onClick={onTap} />
      <SavingMark {...saving} />
      <BallScanOverlay video={videoRef} fit={fit} aspect={videoAspect} onDone={props.onScanDone} />
    </View>
  );
}
