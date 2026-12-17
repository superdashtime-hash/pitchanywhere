import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';

import { Ionicons } from '@/components/Icon';
import { Button } from '@/components/ui';
import { SavingMark, type SavingState } from '@/components/video/SavingMark';
import { COLORS } from '@/constants/options';
import { useCameraSettings, useCameraZoom } from '@/hooks/useCameraSettings';
import { useCast, useCastView } from '@/hooks/useCast';
import { useFullscreen } from '@/hooks/useFullscreen';
import { useNight } from '@/hooks/useLook';
import { useShareCamera } from '@/hooks/useShareCamera';
import { cue as feedbackCue } from '@/lib/feedback';
import { canFullscreen, enterFullscreen, exitFullscreen } from '@/lib/fullscreen';
import { createAnalyzer, type FrameResult } from '@/lib/pose/analyzers';
import { cameraFit } from '@/lib/pose/geometry';
import { PoseStabilizer } from '@/lib/pose/stabilizer';
import { cameraErrorText, drawSkeleton, newPictures, openTracker, playerReader } from '@/lib/pose/tracker';
import { film, type Filming } from '@/lib/video/recorder';
import { say } from '@/lib/voice';

import { CameraSettingsButton } from './CameraSettings';
import { MEDIAPIPE_VERSION, type PoseCoachProps } from './types';

type Phase = 'loading' | 'error' | 'countdown' | 'live';
const COUNTDOWN_MS = 5000;
/** Height of the button row under the picture. */
const CONTROLS_H = 68;

export function PoseCoach({ exercise, save, onFinish, onCancel }: PoseCoachProps) {
  useNight();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [frame, setFrame] = useState<FrameResult | null>(null);
  const [remaining, setRemaining] = useState(exercise.seconds);
  const [countdown, setCountdown] = useState(5);
  const [videoAspect, setVideoAspect] = useState(4 / 3);
  const full = useFullscreen();
  const { width, height } = useWindowDimensions();
  const stopRef = useRef<() => void>(() => {});
  const finishedRef = useRef(false);
  const { camera: tv } = useCast();
  const [open, setOpen] = useState<MediaStream | null>(null);
  const share = useShareCamera(open, tv);
  const options = useCameraSettings();
  const look = useRef(options);
  look.current = options;
  useCameraZoom(open, options.zoom);
  const [saving, setSaving] = useState<SavingState>({ saving: false, problem: null });
  const keep = useRef(save);
  keep.current = save;
  const cancelRef = useRef(onCancel);
  /** While the camera settings are open the check waits, then starts over. */
  const adjusting = useRef(false);
  /** Milliseconds left of the countdown or the set, for the TV's clock. */
  const left = useRef(COUNTDOWN_MS);

  const toFix = frame?.cue?.kind === 'fix';
  useCastView(
    phase === 'countdown' || phase === 'live'
      ? {
          kind: 'live',
          title: exercise.name,
          eyebrow: 'Camera form check',
          phase: phase === 'live' ? 'GO' : 'STAND TALL',
          tone: phase === 'live' ? 'go' : 'wait',
          clock: { ms: Math.max(0, left.current), running: true, total: phase === 'live' ? exercise.seconds * 1000 : COUNTDOWN_MS },
          big: phase === 'live' ? { value: String(frame?.reps ?? 0), label: exercise.repLabel } : undefined,
          stats: Object.entries(frame?.stats ?? {}).map(([label, value]) => ({ label, value })),
          cue: { text: phase === 'live' ? (frame?.cue?.text ?? 'Keep going, you’re doing great') : 'Get your whole body in the picture', fix: toFix },
        }
      : null,
    3,
  );

  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    let stream: MediaStream | null = null;
    let filming: Filming | null = null;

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
        const aspect = (video.videoWidth || 640) / (video.videoHeight || 480);
        let analyzer = createAnalyzer(exercise.id, aspect);
        const readPlayer = playerReader(landmarker, new PoseStabilizer(aspect));
        let t0 = performance.now();
        let liveStart = 0;
        let lastCueId = '';
        let lastSpoken = 0;
        let lastUi = 0;
        const fresh = newPictures(video);
        setPhase('countdown');
        setOpen(s);
        // From the countdown on: standing tall shows the 3D model which way is up.
        const roll = () => {
          filming = keep.current && film(s, keep.current, { video, onState: (on, problem) => !cancelled && setSaving({ saving: on, problem }) });
        };
        roll();

        const finish = () => {
          if (finishedRef.current) return;
          finishedRef.current = true;
          cancelAnimationFrame(raf);
          const secs = liveStart ? Math.round((performance.now() - liveStart) / 1000) : 0;
          const summary = analyzer.summary();
          const filmed = filming;
          filming = null;
          // In the Android app this page closes right after, so the video has to be on disk first.
          void Promise.race([filmed?.stop(), new Promise((r) => setTimeout(r, 1500))]).then(() => onFinish(summary, secs));
        };
        stopRef.current = finish;
        cancelRef.current = () => {
          const filmed = filming;
          filming = null;
          // In the Android app this page closes right after, so the video has to be gone first.
          void Promise.race([filmed?.discard(), new Promise((r) => setTimeout(r, 1500))]).then(onCancel);
        };

        const loop = () => {
          if (cancelled) return;
          const now = performance.now();
          if (adjusting.current) {
            t0 = now;
            if (liveStart) {
              liveStart = 0;
              analyzer = createAnalyzer(exercise.id, aspect);
              setPhase('countdown');
              setFrame(null);
              void filming?.discard();
              roll();
            }
          }
          const el = now - t0;
          let result: FrameResult | null = null;
          if (fresh() !== null) {
            const pose = readPlayer(video, now);
            const image = pose?.image;
            const canvas = canvasRef.current;
            if (el >= COUNTDOWN_MS) {
              if (!liveStart) {
                liveStart = now;
                filming?.stood();
                setPhase('live');
                feedbackCue('go');
                say('Go!');
              }
              result = analyzer.update(pose, now - liveStart);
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
              if (ctx) drawSkeleton(ctx, look.current.skeleton ? image : undefined, canvas.width, canvas.height, result ? result.good : !!image);
            }
            share.current?.paint({ pose: look.current.skeleton ? image : undefined, mirror: look.current.mirror, good: result ? result.good : !!image });
          }
          // Throttle React updates to ~10 fps.
          if (now - lastUi > 100) {
            lastUi = now;
            if (el < COUNTDOWN_MS) {
              left.current = COUNTDOWN_MS - el;
              setCountdown(Math.ceil(left.current / 1000));
            } else {
              left.current = exercise.seconds * 1000 - (now - liveStart);
              setRemaining(Math.max(0, Math.ceil(left.current / 1000)));
              if (result) setFrame(result);
              if (left.current <= 0) return finish();
            }
          }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) {
        if (cancelled) return;
        setError(cameraErrorText(e));
        setPhase('error');
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      // Cancelled halfway: that video isn't kept.
      void filming?.discard();
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercise.id, options.deviceId, options.facing, options.quality]);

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
    transform: options.mirror ? 'scaleX(-1)' : undefined,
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
            <Text className="px-6 text-center text-[11px] text-ink-soft">🔒 Analysed on this device{save ? '. As you agreed, the video is saved here until you delete it' : ' and not saved'}. MediaPipe {MEDIAPIPE_VERSION}</Text>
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
        <SavingMark {...saving} />
        {phase !== 'loading' && (
          <CameraSettingsButton
            onOpen={() => {
              adjusting.current = true;
            }}
            onClose={() => {
              adjusting.current = false;
            }}
          />
        )}
      </View>
      <View className="p-2">
        <View className="flex-row gap-2">
          <Button className="flex-1" label="Cancel" variant="secondary" onPress={() => cancelRef.current()} />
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
