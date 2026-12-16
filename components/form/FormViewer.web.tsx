import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';

import { Ionicons } from '@/components/Icon';
import { COLORS } from '@/constants/options';
import { Body } from '@/lib/form/critique';
import { BodyView, type Eye } from '@/lib/form/render';

import type { FormViewerProps } from './FormViewer';

const SPEEDS = [1, 0.5, 0.25] as const;
const VIEWS = ['front', 'side', 'back', 'top'] as const;
type Angle = (typeof VIEWS)[number];
const VIEW_LABEL: Record<Angle, string> = { front: 'Front', side: 'Side', back: 'Back', top: 'Top' };

/** The recording in 3D: drag to turn it, pinch or scroll to zoom, play it slowly or step through it. */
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
  const eye = useRef<Eye>({ yaw: 0.5, pitch: 0.14, far: 3.6 });
  const target = useRef<Eye>({ ...eye.current });
  const marks = useRef<{ joints: number[]; good: boolean }>({ joints: [], good: true });
  const trailRef = useRef(trail);
  trailRef.current = trail;

  const turn = (angle: Angle) => {
    const fwd = new Body(clip).facing(Math.round(at.current));
    const front = Math.atan2(fwd[0], fwd[2]);
    const yaw = { front, side: front + Math.PI / 2, back: front + Math.PI, top: front }[angle];
    // The short way round.
    const now = eye.current.yaw;
    const delta = ((yaw - now + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    target.current = { ...target.current, yaw: now + delta, pitch: angle === 'top' ? 1.35 : 0.1 };
  };
  const goTo = (frame: number) => {
    at.current = Math.max(0, Math.min(clip.n - 1, frame));
    setPlaying(false);
    setShown(Math.round(at.current));
  };

  useEffect(() => {
    const el = canvas.current!;
    let view: BodyView;
    try {
      view = new BodyView(el, clip);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (run.current.playing) {
        at.current += dt * clip.fps * run.current.speed;
        if (at.current >= clip.n - 1) at.current = 0;
        if (now - lastUi > 80) {
          lastUi = now;
          setShown(Math.round(at.current));
        }
      }
      const k = 1 - Math.exp(-dt * 10);
      for (const key of ['yaw', 'pitch', 'far'] as const) eye.current[key] += (target.current[key] - eye.current[key]) * k;
      view.draw(at.current, eye.current, { glow: marks.current.joints, good: marks.current.good, trail: trailRef.current });
    };
    raf = requestAnimationFrame(loop);

    // One finger turns, two zoom.
    const fingers = new Map<number, { x: number; y: number }>();
    const spread = () => {
      const [a, b] = [...fingers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const down = (e: PointerEvent) => {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      const t = target.current;
      if (fingers.size === 1) {
        t.yaw -= (e.clientX - f.x) * 0.009;
        t.pitch = Math.max(-0.05, Math.min(1.45, t.pitch + (e.clientY - f.y) * 0.006));
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      } else {
        const before = spread();
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        zoom(before / Math.max(1, spread()));
      }
    };
    const up = (e: PointerEvent) => fingers.delete(e.pointerId);
    const zoom = (by: number) => {
      target.current.far = Math.max(1.6, Math.min(8, target.current.far * by));
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom(Math.exp(e.deltaY * 0.001));
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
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
