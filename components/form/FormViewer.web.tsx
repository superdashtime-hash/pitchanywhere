import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';

import { Ionicons } from '@/components/Icon';
import { COLORS } from '@/constants/options';
import { JOINT_COUNT } from '@/lib/form/body';
import { Rig } from '@/lib/motion/rig';
import { facing, OrbitCamera, Scene3DRenderer } from '@/lib/motion/Scene3DRenderer';

import type { FormViewerProps } from './FormViewer';

const SPEEDS = [1, 0.5, 0.25] as const;
const VIEWS = ['front', 'side', 'back', 'top'] as const;
type Angle = (typeof VIEWS)[number];
const VIEW_LABEL: Record<Angle, string> = { front: 'Front', side: 'Side', back: 'Back', top: 'Top' };

/** The recording in 3D: drag to turn it, pinch or scroll to zoom, two fingers to move along, play it slowly or step through it. */
export function FormViewer({ clip, look, trail, moments }: FormViewerProps) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState(look === null);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(0.5);
  const [shown, setShown] = useState(0);
  const { width, height } = useWindowDimensions();

  const at = useRef(0);
  const run = useRef({ playing, speed });
  run.current = { playing, speed };
  const camera = useRef<OrbitCamera>(null);
  camera.current ??= new OrbitCamera(0.5);
  const marks = useRef<{ joints: number[]; good: boolean }>({ joints: [], good: true });
  const trailRef = useRef(trail);
  trailRef.current = trail;

  const turn = (angle: Angle) => {
    const front = facing(clip.joints, Math.round(at.current) * JOINT_COUNT * 3);
    const yaw = { front, side: front + Math.PI / 2, back: front + Math.PI, top: front }[angle];
    camera.current!.lookFrom(yaw, angle === 'top' ? 1.35 : 0.1);
  };
  const goTo = (frame: number) => {
    at.current = Math.max(0, Math.min(clip.n - 1, frame));
    setPlaying(false);
    setShown(Math.round(at.current));
  };

  useEffect(() => {
    const el = canvas.current!;
    const rig = new Rig(clip.body, clip.lengths, clip.ballR);
    let view: Scene3DRenderer;
    try {
      view = new Scene3DRenderer(el, rig, camera.current!);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    const posed = new Float32Array(JOINT_COUNT * 3);
    let first = true;
    /** The body between two frames, and the path its feet took to get there. */
    const pose = (at: number) => {
      const a = Math.max(0, Math.min(clip.n - 1, Math.floor(at)));
      const b = Math.min(clip.n - 1, a + 1);
      const u = Math.max(0, Math.min(1, at - a));
      const blend = (list: Float32Array, size: number, k: number) => list[a * size + k] + (list[b * size + k] - list[a * size + k]) * u;
      for (let k = 0; k < posed.length; k++) posed[k] = blend(clip.joints, posed.length, k);
      view.setJoints(posed);
      const ball = clip.ball;
      if (!ball) view.setBall(NaN, 0, 0);
      else {
        const near = u < 0.5 ? a : b;
        const both = !Number.isNaN(blend(ball, 3, 0));
        const c = (k: number) => (both ? blend(ball, 3, k) : ball[near * 3 + k]);
        view.setBall(c(0), c(1), c(2));
      }
      const start = Math.max(0, a - Math.round(clip.fps * 0.5));
      trailRef.current.slice(0, 2).forEach((j, i) => {
        view.clearTrail(i);
        for (let f = start; f <= a; f++) {
          const o = (f * JOINT_COUNT + j) * 3;
          view.addTrail(i, clip.joints[o], clip.joints[o + 1], clip.joints[o + 2]);
        }
        view.addTrail(i, posed[j * 3], posed[j * 3 + 1], posed[j * 3 + 2]);
      });
    };
    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      // The first picture can carry a time from just before `last` was read.
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      if (run.current.playing) {
        at.current += dt * clip.fps * run.current.speed;
        if (at.current >= clip.n - 1) at.current = 0;
        if (now - lastUi > 80) {
          lastUi = now;
          setShown(Math.round(at.current));
        }
      }
      pose(at.current);
      const { joints, good } = marks.current;
      view.glow.fill(0);
      view.glowGood = good;
      for (let i = 0; i < Math.min(6, joints.length); i++) {
        for (let c = 0; c < 3; c++) view.glow[i * 4 + c] = posed[joints[i] * 3 + c];
        view.glow[i * 4 + 3] = 1;
      }
      view.follow(first ? 0 : dt, clip.body.heightCm / 100);
      first = false;
      view.draw(dt);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      view.dispose();
    };
  }, [clip]);

  useEffect(() => {
    if (!look) return;
    marks.current = { joints: look.joints, good: look.good };
    goTo(look.frame);
    if (look.from) turn(look.from);
    // Only when asked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look?.key]);

  if (error) return <Text className="rounded-2xl border border-amber p-4 text-sm text-white">{error} Update your browser, or try another one. Your results below still count.</Text>;

  return (
    <View className="overflow-hidden rounded-2xl border border-ink-line bg-ink-card">
      <View style={{ height: Math.max(300, Math.min(540, height * 0.55, width * 1.15)) }}>
        {/* Up and down stays with the page unless the finger started on the model. */}
        <canvas ref={canvas} role="img" aria-label="3D model of your movement. Drag to turn it." style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none', cursor: 'grab' }} />
        <View className="absolute inset-x-2 top-2 flex-row justify-end gap-1.5">
          {VIEWS.map((v) => (
            <Pressable key={v} accessibilityRole="button" accessibilityLabel={`${VIEW_LABEL[v]} view`} onPress={() => turn(v)} className="rounded-lg bg-ink/80 px-3 py-2 active:opacity-70">
              <Text className="text-xs font-bold text-white">{VIEW_LABEL[v]}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View className="gap-3 p-3">
        <input
          type="range"
          aria-label="Moment in the recording"
          min={0}
          max={clip.n - 1}
          value={shown}
          onChange={(e) => goTo(Number(e.currentTarget.value))}
          style={{ width: '100%', accentColor: COLORS.pitch, height: 24, margin: 0 }}
        />
        <View className="flex-row items-center gap-2">
          <Small icon="play-skip-back" label="One step back" onPress={() => goTo(Math.round(at.current) - 1)} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Pause' : 'Play'}
            onPress={() => {
              if (!playing) marks.current = { joints: [], good: true };
              setPlaying(!playing);
            }}
            className="h-12 flex-1 items-center justify-center rounded-xl bg-pitch active:opacity-80"
          >
            <Ionicons name={playing ? 'pause' : 'play'} size={22} color={COLORS.ink} />
          </Pressable>
          <Small icon="play-skip-forward" label="One step forward" onPress={() => goTo(Math.round(at.current) + 1)} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Speed ${speed}. Tap to change`}
            onPress={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}
            className="h-12 w-14 items-center justify-center rounded-xl bg-ink-line active:opacity-80"
          >
            <Text className="text-sm font-black text-white">{speed === 1 ? '1×' : speed === 0.5 ? '½×' : '¼×'}</Text>
          </Pressable>
        </View>
        {moments.length > 0 && (
          <View className="flex-row flex-wrap gap-1.5">
            {moments.map((m) => (
              <Pressable
                key={m.label}
                accessibilityRole="button"
                onPress={() => {
                  marks.current = { joints: [], good: true };
                  goTo(m.frame);
                }}
                className={`rounded-full border px-3 py-1.5 ${Math.abs(shown - m.frame) <= 1 ? 'border-pitch bg-pitch/20' : 'border-ink-line'}`}
              >
                <Text className="text-xs font-semibold text-white">{m.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

function Small({ icon, label, onPress }: { icon: 'play-skip-back' | 'play-skip-forward'; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} className="h-12 w-12 items-center justify-center rounded-xl bg-ink-line active:opacity-80">
      <Ionicons name={icon} size={18} color={COLORS.white} />
    </Pressable>
  );
}
