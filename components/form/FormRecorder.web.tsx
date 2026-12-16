import { useEffect, useRef, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';

import { CameraError, FullscreenButton } from '@/components/camera/parts';
import { CameraSettingsButton } from '@/components/camera/CameraSettings';
import { Ionicons } from '@/components/Icon';
import { Button, ProgressBar } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { useCameraSettings, useCameraZoom } from '@/hooks/useCameraSettings';
import { useCast, useCastView } from '@/hooks/useCast';
import { useShareCamera } from '@/hooks/useShareCamera';
import { cue } from '@/lib/feedback';
import { buildClip } from '@/lib/form/clip';
import { openEncoder, type Encoder } from '@/lib/form/encode';
import { critique } from '@/lib/form/critique';
import { study, type Shot } from '@/lib/form/study';
import { bodyVisible, cameraFit, L, visibleSide } from '@/lib/pose/geometry';
import { PoseStabilizer } from '@/lib/pose/stabilizer';
import { cameraErrorText, drawSkeleton, newPictures, openTracker, playerReader } from '@/lib/pose/tracker';
import { uid } from '@/lib/random';
import { say } from '@/lib/voice';

import type { FormRecorderProps } from './FormRecorder';

type Phase = 'loading' | 'error' | 'find' | 'still' | 'ready' | 'go' | 'study' | 'empty';
/** The player must be in view this long before anything starts. */
const FIND_MS = 900;
/** Standing tall: measures the player and shows which way is up. */
const STILL_MS = 2000;
const READY_MS = 3000;
/** Longest side of the pictures that are studied. The models shrink them further anyway. */
const PICTURE = 800;

/** Records one movement, studies every picture of it and hands back the 3D result. */
export function FormRecorder({ move, foot, body, experience, onDone, onCancel }: FormRecorderProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [left, setLeft] = useState(0);
  const [share, setShare] = useState(0);
  const [seen, setSeen] = useState(false);
  const [aspect, setAspect] = useState(4 / 3);
  const [again, setAgain] = useState(0);
  const { width, height } = useWindowDimensions();
  const options = useCameraSettings();
  const look = useRef(options);
  look.current = options;
  const [open, setOpen] = useState<MediaStream | null>(null);
  const { camera: tv } = useCast();
  const onTv = useShareCamera(open, tv);
  useCameraZoom(open, options.zoom);
  const stop = useRef(() => {});
  const adjusting = useRef(false);
  const done = useRef(onDone);
  done.current = onDone;

  const headline = { loading: '', error: '', find: 'Step into the picture', still: 'Stand tall and still', ready: 'Get ready', go: 'Go!', study: 'Building your 3D model', empty: '' }[phase];
  const timed = phase === 'ready' || phase === 'go';
  useCastView(
    phase === 'loading' || phase === 'error' || phase === 'empty'
      ? null
      : {
          kind: 'live',
          title: move.name,
          eyebrow: '3D form recording',
          phase: headline.toUpperCase(),
          tone: phase === 'go' ? 'go' : 'wait',
          clock: timed ? { ms: left * 1000, running: true, total: phase === 'go' ? move.seconds * 1000 : READY_MS } : undefined,
          stats: [],
          cue: { text: phase === 'find' || phase === 'still' ? 'Head to feet in view' : move.task, fix: false },
        },
    3,
  );

  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    let stream: MediaStream | null = null;
    let encoder: Encoder | null = null;

    (async () => {
      try {
        const { stream: s, landmarker } = await openTracker(look.current, (opened) => {
          stream = opened;
          if (cancelled) opened.getTracks().forEach((t) => t.stop());
        });
        if (cancelled) return;
        const video = videoRef.current!;
        video.srcObject = s;
        video.muted = true;
        await video.play();
        if (cancelled) return;
        setOpen(s);
        const ratio = (video.videoWidth || 640) / (video.videoHeight || 480);
        const read = playerReader(landmarker, new PoseStabilizer(ratio));
        const small = document.createElement('canvas');
        const shrink = Math.min(1, PICTURE / Math.max(video.videoWidth, video.videoHeight));
        small.width = Math.round(video.videoWidth * shrink);
        small.height = Math.round(video.videoHeight * shrink);
        const pen = small.getContext('2d')!;
        encoder = openEncoder();
        const jpeg = encoder;

        let at: Phase = 'find';
        let since = performance.now();
        let shots: Shot[] = [];
        let pending = 0;
        let standUntil = 0;
        const fresh = newPictures(video);
        let clock = 0;
        let lastLook = 0;
        let lastUi = 0;
        let inView = false;
        const go = (next: Phase) => {
          at = next;
          since = performance.now();
          setPhase(next);
        };
        go('find');

        const keep = (t: number) => {
          // A busy phone skips a picture rather than falling further and further behind.
          if (pending > 20) return;
          pending++;
          pen.drawImage(video, 0, 0, small.width, small.height);
          const list = shots;
          void jpeg.save(small).then((picture) => {
            pending--;
            if (picture) list.push({ t, picture });
          });
        };

        const finish = async () => {
          const seconds = Math.round((performance.now() - since) / 1000);
          cancelAnimationFrame(raf);
          cue('done');
          go('study');
          setShare(0);
          while (pending > 0 && !cancelled) await new Promise((r) => setTimeout(r, 20));
          // The camera is no longer needed.
          stream?.getTracks().forEach((t) => t.stop());
          setOpen(null);
          const list = [...shots].sort((a, b) => a.t - b.t);
          shots = [];
          if (list.length < 10) return go('empty');
          const { frames, aspect: shape } = await study(list, move.followsBall, (x) => !cancelled && setShare(x), () => cancelled);
          if (cancelled) return;
          const clip = buildClip(frames, { aspect: shape, body, standUntil });
          if (!clip) return go('empty');
          const report = critique(clip, { move: move.id, foot, experience });
          done.current({ id: uid('form'), move: move.id, foot, at: Date.now(), clip, report }, seconds);
        };
        const end = () => {
          if (at !== 'go') return;
          finish().catch((e) => {
            if (cancelled) return;
            setError(cameraErrorText(e));
            setPhase('error');
          });
        };
        stop.current = end;

        const loop = () => {
          if (cancelled || at === 'study') return;
          raf = requestAnimationFrame(loop);
          const now = performance.now();
          if (adjusting.current && at !== 'find') {
            shots = [];
            go('find');
          }
          const t = fresh();
          if (t !== null) {
            clock = t;
            if (at === 'still' || at === 'go') keep(t);
            // While recording, the phone's time goes to taking pictures. The real tracking comes afterwards.
            if (at !== 'go' || now - lastLook > 130) {
              lastLook = now;
              const pose = read(video, now);
              const im = pose?.image;
              const feet = im && [L.lHeel, L.rHeel, L.lFoot, L.rFoot].filter((i) => im[i].y < 1 && im[i].x > 0 && im[i].x < 1).length >= 3;
              inView = Boolean(feet) && (bodyVisible(im) || visibleSide(im) !== null);
              const canvas = canvasRef.current;
              if (canvas) {
                if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
                  canvas.width = video.videoWidth;
                  canvas.height = video.videoHeight;
                }
                const ctx = canvas.getContext('2d');
                if (ctx) drawSkeleton(ctx, look.current.skeleton && at !== 'go' ? pose?.image : undefined, canvas.width, canvas.height, inView);
              }
              onTv.current?.paint({ pose: look.current.skeleton && at !== 'go' ? pose?.image : undefined, good: inView, mirror: look.current.mirror });
            }
          }
          const gone = now - since;
          if (at === 'find') {
            if (!inView || adjusting.current) since = now;
            else if (gone > FIND_MS) {
              go('still');
              say('Stand tall and keep still');
            }
          } else if (at === 'still') {
            if (!inView) {
              shots = [];
              go('find');
            } else if (gone > STILL_MS) {
              standUntil = clock;
              go('ready');
              say(`Get ready. ${move.task}`);
            }
          } else if (at === 'ready' && gone > READY_MS) {
            go('go');
            cue('go');
            say('Go!');
          } else if (at === 'go' && gone > move.seconds * 1000) return end();
          if (now - lastUi > 100) {
            lastUi = now;
            setSeen(inView);
            setLeft(Math.max(0, ((at === 'go' ? move.seconds * 1000 : at === 'ready' ? READY_MS : STILL_MS) - (now - since)) / 1000));
          }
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
      encoder?.close();
      stream?.getTracks().forEach((t) => t.stop());
    };
    // Another camera or picture size means opening it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.deviceId, options.facing, options.quality, again]);

  if (phase === 'error') return <CameraError message={error} onBack={onCancel} />;
  if (phase === 'empty')
    return (
      <View className="flex-1 justify-center gap-3 bg-ink p-6">
        <Ionicons name="body" size={36} color={COLORS.amber} />
        <Text className="text-xl font-black text-white">I couldn’t see you well enough</Text>
        <Text className="text-sm leading-5 text-slate-200">Put the phone 2–3 m away with your head and feet in the picture, in good light and with nobody in front of you.</Text>
        <Button
          label="Try again"
          icon="refresh"
          onPress={() => {
            setPhase('loading');
            setAgain((n) => n + 1);
          }}
        />
        <Button label="Back" variant="secondary" onPress={onCancel} />
      </View>
    );

  const picture = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: cameraFit(aspect, width / Math.max(1, height - 68)),
    transform: options.mirror ? 'scaleX(-1)' : undefined,
  } as const;
  const measure = (v: HTMLVideoElement) => setAspect((v.videoWidth || 4) / (v.videoHeight || 3));

  return (
    <View className="flex-1 bg-black">
      <View className="flex-1 overflow-hidden">
        <video ref={videoRef} playsInline muted aria-label="Your camera" onResize={(e) => measure(e.currentTarget)} onLoadedMetadata={(e) => measure(e.currentTarget)} style={picture} />
        <canvas ref={canvasRef} style={picture} />
        {phase === 'loading' && (
          <View className="absolute inset-0 items-center justify-center gap-2 bg-ink/80 px-6">
            <Ionicons name="hourglass-outline" size={28} color={COLORS.pitch} />
            <Text className="text-center text-base text-white">Starting the camera…</Text>
            <Text className="text-center text-xs text-ink-soft">🔒 The pictures stay in this device’s memory and are thrown away once your 3D model is built. Only the movement is kept.</Text>
          </View>
        )}
        {(phase === 'find' || phase === 'still' || phase === 'ready') && (
          <View className="absolute inset-x-3 top-3 items-center gap-1 rounded-2xl bg-ink/80 p-4">
            <Text className={`text-3xl font-black ${phase === 'find' ? 'text-amber' : 'text-pitch'}`}>{headline}</Text>
            {phase === 'ready' ? (
              <>
                <Text className="text-7xl font-black text-white">{Math.ceil(left)}</Text>
                <Text className="text-center text-lg font-semibold text-white">{move.task}</Text>
              </>
            ) : (
              <Text className="text-center text-lg font-semibold text-white">{phase === 'find' ? (seen ? 'Good, stay there' : move.film) : 'Arms by your sides. I’m measuring you.'}</Text>
            )}
          </View>
        )}
        {phase === 'go' && (
          <View className="absolute inset-x-3 top-3 flex-row items-center justify-between">
            <View className="flex-row items-center gap-2 rounded-xl bg-ink/80 px-4 py-2">
              <View className="h-4 w-4 rounded-full bg-rose" />
              <Text className={`text-xl font-black ${seen ? 'text-white' : 'text-amber'}`}>{seen ? 'Recording' : 'Step back'}</Text>
            </View>
            <View className="rounded-xl bg-ink/80 px-4 py-2">
              <Text className="text-5xl font-black text-white" style={{ fontVariant: ['tabular-nums'] }}>
                {Math.ceil(left)}s
              </Text>
            </View>
          </View>
        )}
        {phase === 'study' && (
          <View className="absolute inset-0 justify-center gap-3 bg-ink px-8">
            <Text className="text-center text-2xl font-black text-white">{headline}</Text>
            <ProgressBar value={share} />
            <Text className="text-center text-sm text-ink-soft">
              {share > 0 ? `Studying every picture: ${Math.round(share * 100)}%` : 'Getting the most accurate body model. It’s a 30 MB download the first time.'}
            </Text>
          </View>
        )}
        {(phase === 'find' || phase === 'still' || phase === 'ready' || phase === 'go') && (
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
      <View className="flex-row gap-2 p-2">
        <Button className="flex-1" label="Cancel" variant="secondary" onPress={onCancel} />
        {phase === 'go' && <Button className="flex-1" label="Finish now" icon="stop" variant="secondary" onPress={() => stop.current()} />}
        <FullscreenButton />
      </View>
    </View>
  );
}
