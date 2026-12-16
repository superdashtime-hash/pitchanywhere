import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';

import { Ionicons } from '@/components/Icon';
import { Button } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { cue as feedbackCue } from '@/lib/feedback';
import { canFullscreen, enterFullscreen, exitFullscreen, isFullscreen } from '@/lib/fullscreen';
import { createAnalyzer, type FrameResult } from '@/lib/pose/analyzers';
import { cameraFit, SKELETON, type Landmark } from '@/lib/pose/geometry';
import { say } from '@/lib/voice';

import { MEDIAPIPE_VERSION, POSE_MODEL_URL, VISION_BUNDLE_URL, WASM_URL, type PoseCoachProps } from './types';

type Phase = 'loading' | 'error' | 'countdown' | 'live';
const COUNTDOWN_MS = 5000;
/** Height of the button row under the picture. */
const CONTROLS_H = 68;

// The landmarker is expensive to create; keep one per page.
type Landmarker = { detectForVideo: (v: HTMLVideoElement, t: number) => { landmarks: Landmark[][]; worldLandmarks: Landmark[][] }; close: () => void };
let landmarkerPromise: Promise<Landmarker> | null = null;

async function getLandmarker(): Promise<Landmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      // Loaded from the CDN at runtime: keeps it out of the app bundle (Metro can't bundle it anyway).
      const importUrl = new Function('u', 'return import(u)') as (u: string) => Promise<typeof import('@mediapipe/tasks-vision')>;
      const vision = await importUrl(VISION_BUNDLE_URL);
      const fileset = await vision.FilesetResolver.forVisionTasks(WASM_URL);
      const make = (delegate: 'GPU' | 'CPU') =>
        vision.PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      try {
        return (await make('GPU')) as unknown as Landmarker;
      } catch {
        return (await make('CPU')) as unknown as Landmarker;
      }
    })();
    landmarkerPromise.catch(() => {
      landmarkerPromise = null;
    });
  }
  return landmarkerPromise;
}

function drawSkeleton(ctx: CanvasRenderingContext2D, lm: Landmark[] | undefined, w: number, h: number, good: boolean) {
  ctx.clearRect(0, 0, w, h);
  if (!lm) return;
  const color = good ? COLORS.pitch : COLORS.amber;
  ctx.lineWidth = Math.max(3, w / 160);
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  for (const [a, b] of SKELETON) {
    const p = lm[a];
    const q = lm[b];
    if ((p.visibility ?? 1) < 0.5 || (q.visibility ?? 1) < 0.5) continue;
    ctx.beginPath();
    ctx.moveTo(p.x * w, p.y * h);
    ctx.lineTo(q.x * w, q.y * h);
    ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  for (const i of [11, 12, 23, 24, 25, 26, 27, 28]) {
    const p = lm[i];
    if ((p.visibility ?? 1) < 0.5) continue;
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, Math.max(4, w / 120), 0, Math.PI * 2);
    ctx.fill();
  }
}

export function PoseCoach({ exercise, onFinish, onCancel }: PoseCoachProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [frame, setFrame] = useState<FrameResult | null>(null);
  const [remaining, setRemaining] = useState(exercise.seconds);
  const [countdown, setCountdown] = useState(5);
  const [videoAspect, setVideoAspect] = useState(4 / 3);
  const [full, setFull] = useState(isFullscreen);
  const { width, height } = useWindowDimensions();
  const stopRef = useRef<() => void>(() => {});
  const finishedRef = useRef(false);

  // Follow the real state: people can also leave with Esc or the back gesture.
  useEffect(() => {
    const sync = () => setFull(isFullscreen());
    document.addEventListener('fullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      exitFullscreen();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    let stream: MediaStream | null = null;

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no camera access. Try Chrome, Safari or Edge over https.');
        const [s, landmarker] = await Promise.all([
          navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false }),
          getLandmarker(),
        ]);
        stream = s;
        if (cancelled) return;
        const video = videoRef.current!;
        video.srcObject = s;
        video.muted = true;
        await video.play();
        const aspect = (video.videoWidth || 640) / (video.videoHeight || 480);
        const analyzer = createAnalyzer(exercise.id, aspect);
        const t0 = performance.now();
        let liveStart = 0;
        let lastCueId = '';
        let lastSpoken = 0;
        let lastUi = 0;
        let lastVideoTime = -1;
        setPhase('countdown');

        const finish = () => {
          if (finishedRef.current) return;
          finishedRef.current = true;
          cancelAnimationFrame(raf);
          const secs = liveStart ? Math.round((performance.now() - liveStart) / 1000) : 0;
          onFinish(analyzer.summary(), secs);
        };
        stopRef.current = finish;

        const loop = () => {
          if (cancelled) return;
          const now = performance.now();
          const el = now - t0;
          let result: FrameResult | null = null;
          if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
            lastVideoTime = video.currentTime;
            const res = landmarker.detectForVideo(video, now);
            const image = res.landmarks?.[0];
            const world = res.worldLandmarks?.[0];
            const canvas = canvasRef.current;
            if (el >= COUNTDOWN_MS) {
              if (!liveStart) {
                liveStart = now;
                setPhase('live');
                feedbackCue('go');
                say('Go!');
              }
              result = analyzer.update(image ? { image, world } : null, now - liveStart);
              if (result.repEvent) feedbackCue('rep');
              const c = result.cue;
              if (c && c.kind === 'fix' && c.id !== lastCueId && now - lastSpoken > 3000) {
                say(c.text);
                lastSpoken = now;
              }
              lastCueId = c?.id ?? '';
            }
            if (canvas) {
              if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
              }
              const ctx = canvas.getContext('2d');
              if (ctx) drawSkeleton(ctx, image, canvas.width, canvas.height, result ? result.good : !!image);
            }
          }
          // Throttle React updates to ~10 fps.
          if (now - lastUi > 100) {
            lastUi = now;
            if (el < COUNTDOWN_MS) setCountdown(Math.ceil((COUNTDOWN_MS - el) / 1000));
            else {
              const left = exercise.seconds - (now - liveStart) / 1000;
              setRemaining(Math.max(0, Math.ceil(left)));
              if (result) setFrame(result);
              if (left <= 0) return finish();
            }
          }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) {
        if (cancelled) return;
        const msg = e instanceof Error ? e.message : String(e);
        setError(
          /Permission|NotAllowed/i.test(msg)
            ? 'Camera permission was blocked. Allow camera access for this site in your browser settings, then try again.'
            : /NotFound|Devices/i.test(msg)
              ? 'No camera was found on this device.'
              : `Couldn’t start the camera coach: ${msg}`,
        );
        setPhase('error');
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercise.id]);

  if (phase === 'error') {
    return (
      <View className="flex-1 justify-center bg-ink p-4">
        <View className="gap-3 rounded-2xl border border-rose bg-ink-card p-4">
          <Ionicons name="videocam-off" size={28} color={COLORS.rose} />
          <Text className="text-sm leading-5 text-white">{error}</Text>
          <Button label="Back" variant="secondary" onPress={onCancel} />
        </View>
      </View>
    );
  }

  const cueColor = frame?.cue?.kind === 'fix' ? COLORS.amber : frame?.cue?.kind === 'good' ? COLORS.pitch : COLORS.sky;
  const picture = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: cameraFit(videoAspect, width / Math.max(1, height - CONTROLS_H)),
    transform: 'scaleX(-1)',
  } as const;

  // Text is large on purpose: people read it from 2–3 m away. Cues sit at the top and the
  // buttons below the picture, so nothing covers the player's feet.
  return (
    <View className="flex-1 bg-black">
      <View className="flex-1 overflow-hidden">
        <video
          ref={videoRef}
          playsInline
          muted
          aria-label="Your camera"
          onResize={(e) => setVideoAspect((e.currentTarget.videoWidth || 4) / (e.currentTarget.videoHeight || 3))}
          onLoadedMetadata={(e) => setVideoAspect((e.currentTarget.videoWidth || 4) / (e.currentTarget.videoHeight || 3))}
          style={picture}
        />
        <canvas ref={canvasRef} style={picture} />

        {phase === 'loading' && (
          <View className="absolute inset-0 items-center justify-center gap-2 bg-ink/80">
            <Ionicons name="hourglass-outline" size={28} color={COLORS.pitch} />
            <Text className="px-6 text-center text-sm text-white">Starting camera and loading the pose model (first time only)…</Text>
            <Text className="px-6 text-center text-[11px] text-ink-soft">🔒 Video is analysed on this device and never uploaded or saved. MediaPipe {MEDIAPIPE_VERSION}</Text>
          </View>
        )}
        {phase === 'countdown' && (
          <View className="absolute inset-0 items-center justify-center bg-ink/40">
            <Text className="text-xl font-black tracking-[4px] text-amber">STAND TALL</Text>
            <Text className="text-9xl font-black text-white">{countdown}</Text>
            <Text className="px-6 text-center text-lg font-semibold text-white">Get your whole body in the picture</Text>
          </View>
        )}
        {phase === 'live' && (
          <>
            <View className="absolute inset-x-3 top-3 gap-2">
              <View className="flex-row items-start justify-between">
                <View className="rounded-xl bg-ink/80 px-4 py-2">
                  <Text className="text-6xl font-black text-white">{frame?.reps ?? 0}</Text>
                  <Text className="text-xs font-bold uppercase text-ink-soft">{exercise.repLabel}</Text>
                </View>
                <View className="rounded-xl bg-ink/80 px-4 py-2">
                  <Text className="text-5xl font-black text-white" style={{ fontVariant: ['tabular-nums'] }}>
                    {remaining}s
                  </Text>
                </View>
              </View>
              <View className="flex-row items-center gap-2 rounded-2xl border bg-ink/80 p-3" style={{ borderColor: cueColor }}>
                <Ionicons name={frame?.cue?.kind === 'fix' ? 'alert-circle' : frame?.cue?.kind === 'good' ? 'checkmark-circle' : 'information-circle'} size={28} color={cueColor} />
                <Text className="flex-1 text-xl font-bold text-white">{frame?.cue?.text ?? 'Keep going, you’re doing great'}</Text>
              </View>
              {height >= 500 && (
                <View className="items-start gap-2">
                  {Object.entries(frame?.stats ?? {}).map(([k, v]) => (
                    <View key={k} className="rounded-xl bg-ink/80 px-3 py-1.5">
                      <Text className="text-[10px] uppercase text-ink-soft">{k}</Text>
                      <Text className="text-sm font-bold text-white">{v}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
            {!frame?.tracking && (
              <View className="absolute inset-x-3 top-1/2 rounded-xl bg-ink/80 p-3">
                <Text className="text-center text-lg font-semibold text-white">Looking for you… step back so your head and feet are visible</Text>
              </View>
            )}
          </>
        )}
      </View>
      <View className="p-2">
        <View className="flex-row gap-2">
          <Button className="flex-1" label="Cancel" variant="secondary" onPress={onCancel} />
          {phase === 'live' && <Button className="flex-1" label="Finish now" icon="stop" variant="secondary" onPress={() => stopRef.current()} />}
          {canFullscreen() && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={full ? 'Exit full screen' : 'Full screen'}
              onPress={full ? exitFullscreen : enterFullscreen}
              className="items-center justify-center rounded-xl bg-ink-line px-4 active:opacity-80"
            >
              <Ionicons name={full ? 'contract' : 'expand'} size={20} color={COLORS.white} />
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}
