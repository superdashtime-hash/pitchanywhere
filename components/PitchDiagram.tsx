import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import { Ionicons } from '@/components/Icon';
import { prefersReducedMotion } from '@/components/anim';
import { COLORS } from '@/constants/options';
import type { DiagramObject, DiagramPath, DrillDiagram, Point } from '@/lib/types';

const W = 100;
const H = 60;
/** Diagram units per second at 1× speed. */
const UNITS_PER_SEC = 22;
const MIN_STEP_MS = 1400;
const PAUSE_MS = 650;
const SPEEDS = [0.5, 1, 2] as const;

// ───────────────────────── geometry ─────────────────────────

function segLengths(points: Point[]) {
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const l = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    lens.push(l);
    total += l;
  }
  return { lens, total };
}

export interface PathSample {
  x: number;
  y: number;
  /** Segment index and fraction within it. */
  seg: number;
  segT: number;
  /** Heading in radians. */
  angle: number;
  /** Distance travelled along the path. */
  dist: number;
}

/** Position at fraction t (0..1) along a polyline, by arc length. */
export function sampleAt(points: Point[], t: number): PathSample {
  if (points.length < 2) return { x: points[0][0], y: points[0][1], seg: 0, segT: 0, angle: 0, dist: 0 };
  const { lens, total } = segLengths(points);
  const target = Math.max(0, Math.min(1, t)) * total;
  let acc = 0;
  for (let i = 0; i < lens.length; i++) {
    if (target <= acc + lens[i] || i === lens.length - 1) {
      const f = lens[i] === 0 ? 0 : Math.min(1, (target - acc) / lens[i]);
      const [x1, y1] = points[i];
      const [x2, y2] = points[i + 1];
      return { x: x1 + (x2 - x1) * f, y: y1 + (y2 - y1) * f, seg: i, segT: f, angle: Math.atan2(y2 - y1, x2 - x1), dist: target };
    }
    acc += lens[i];
  }
  const last = points[points.length - 1];
  return { x: last[0], y: last[1], seg: lens.length - 1, segT: 1, angle: 0, dist: total };
}

/** Back-compat helper. */
export function pointAt(points: Point[], t: number): Point {
  const s = sampleAt(points, t);
  return [s.x, s.y];
}

/** The part of a polyline from its start up to fraction t. */
function partialPoints(points: Point[], t: number): Point[] {
  const s = sampleAt(points, t);
  return [...points.slice(0, s.seg + 1), [s.x, s.y]];
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function arrowHead(points: Point[], size = 2.4): string {
  const [x2, y2] = points[points.length - 1];
  const [x1, y1] = points[points.length - 2] ?? [x2 - 1, y2];
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p2 = [x2 - size * Math.cos(a - 0.45), y2 - size * Math.sin(a - 0.45)];
  const p3 = [x2 - size * Math.cos(a + 0.45), y2 - size * Math.sin(a + 0.45)];
  return [[x2, y2], p2, p3].map((p) => p.join(',')).join(' ');
}

// ───────────────────────── timeline ─────────────────────────

interface Step {
  index: number;
  paths: number[];
  durationMs: number;
  startMs: number;
}

function buildTimeline(paths: DiagramPath[]) {
  const byStep = new Map<number, number[]>();
  paths.forEach((p, i) => {
    const k = p.step ?? 0;
    byStep.set(k, [...(byStep.get(k) ?? []), i]);
  });
  const steps: Step[] = [];
  let cursor = 0;
  [...byStep.keys()]
    .sort((a, b) => a - b)
    .forEach((k, index) => {
      const ids = byStep.get(k)!;
      const longest = Math.max(...ids.map((i) => segLengths(paths[i].points).total));
      const durationMs = Math.max(MIN_STEP_MS, (longest / UNITS_PER_SEC) * 1000);
      steps.push({ index, paths: ids, durationMs, startMs: cursor });
      cursor += durationMs + PAUSE_MS;
    });
  return { steps, totalMs: Math.max(cursor, 1) };
}

// ───────────────────────── shapes ─────────────────────────

function Ball({ x, y, rotation, lift = 0 }: { x: number; y: number; rotation: number; lift?: number }) {
  const r = 1.6 * (1 + lift * 0.7);
  const pent = Array.from({ length: 5 }, (_, i) => {
    const a = rotation + (i * 2 * Math.PI) / 5;
    return `${x + Math.cos(a) * r * 0.45},${y - lift * 4 + Math.sin(a) * r * 0.45}`;
  }).join(' ');
  return (
    <G>
      {lift > 0.02 && <Ellipse cx={x} cy={y + 0.8} rx={1.6 * (1 - lift * 0.3)} ry={0.6} fill="rgba(0,0,0,0.35)" />}
      <Circle cx={x} cy={y - lift * 4} r={r} fill="#fff" stroke="#0F172A" strokeWidth={0.3} />
      <Polygon points={pent} fill="#0F172A" />
    </G>
  );
}

function Player({ x, y, angle, label, ring }: { x: number; y: number; angle?: number; label?: string; ring?: boolean }) {
  return (
    <G>
      {ring && <Circle cx={x} cy={y} r={5} fill="none" stroke={COLORS.amber} strokeWidth={0.8} />}
      {angle !== undefined && (
        <Polygon
          points={`${x + Math.cos(angle) * 4.2},${y + Math.sin(angle) * 4.2} ${x + Math.cos(angle + 0.6) * 2.4},${y + Math.sin(angle + 0.6) * 2.4} ${x + Math.cos(angle - 0.6) * 2.4},${y + Math.sin(angle - 0.6) * 2.4}`}
          fill={COLORS.sky}
          opacity={0.6}
        />
      )}
      <Circle cx={x} cy={y} r={2.6} fill={COLORS.sky} stroke="#0C4A6E" strokeWidth={0.4} />
      {label ? (
        <SvgText x={x} y={y + 5.6} fontSize={2.4} fill="#BAE6FD" textAnchor="middle">
          {label}
        </SvgText>
      ) : null}
    </G>
  );
}

function ObjectShape({ o, highlighted, onPress }: { o: DiagramObject; highlighted: boolean; onPress: () => void }) {
  const ring = highlighted ? <Circle cx={o.x} cy={o.y} r={5} fill="none" stroke={COLORS.amber} strokeWidth={0.8} /> : null;
  switch (o.kind) {
    case 'zone':
      return (
        <G onPress={onPress}>
          <Rect
            x={o.x}
            y={o.y}
            width={o.w ?? 10}
            height={o.h ?? 10}
            fill={highlighted ? 'rgba(245,158,11,0.15)' : 'rgba(255,255,255,0.04)'}
            stroke={highlighted ? COLORS.amber : 'rgba(255,255,255,0.45)'}
            strokeWidth={0.4}
            strokeDasharray="1.5,1.2"
          />
          {o.label ? (
            <SvgText x={o.x + 1.2} y={o.y + 3.2} fontSize={2.6} fill="rgba(255,255,255,0.75)">
              {o.label}
            </SvgText>
          ) : null}
        </G>
      );
    case 'wall':
      return (
        <G onPress={onPress}>
          <Rect x={o.x} y={o.y} width={o.w ?? 80} height={o.h ?? 4} fill="#64748B" stroke={highlighted ? COLORS.amber : '#94A3B8'} strokeWidth={0.4} />
          {Array.from({ length: Math.floor((o.w ?? 80) / 6) }).map((_, i) => (
            <Line key={i} x1={o.x + 6 * (i + 1)} y1={o.y} x2={o.x + 6 * (i + 1)} y2={o.y + (o.h ?? 4)} stroke="#475569" strokeWidth={0.3} />
          ))}
          <SvgText x={o.x + (o.w ?? 80) / 2} y={o.y + (o.h ?? 4) + 3.4} fontSize={2.6} fill="#CBD5E1" textAnchor="middle">
            {o.label ?? 'Wall'}
          </SvgText>
        </G>
      );
    case 'goal':
      return (
        <G onPress={onPress}>
          <Line x1={o.x} y1={o.y + 2} x2={o.x + (o.w ?? 20)} y2={o.y + 2} stroke="#fff" strokeWidth={0.4} strokeDasharray="1,1" />
          <Rect x={o.x - 2} y={o.y} width={4} height={4} rx={0.8} fill={highlighted ? COLORS.amber : '#A78BFA'} />
          <Rect x={o.x + (o.w ?? 20) - 2} y={o.y} width={4} height={4} rx={0.8} fill={highlighted ? COLORS.amber : '#A78BFA'} />
          <SvgText x={o.x + (o.w ?? 20) / 2} y={o.y + 7} fontSize={2.6} fill="#E2E8F0" textAnchor="middle">
            {o.label ?? 'Goal'}
          </SvgText>
        </G>
      );
    case 'marker':
      return (
        <G onPress={onPress}>
          {ring}
          <Polygon points={`${o.x},${o.y - 2.6} ${o.x - 2.2},${o.y + 1.6} ${o.x + 2.2},${o.y + 1.6}`} fill={COLORS.amber} stroke="#78350F" strokeWidth={0.3} />
          {o.label ? (
            <SvgText x={o.x} y={o.y + 5} fontSize={2.4} fill="#FDE68A" textAnchor="middle">
              {o.label}
            </SvgText>
          ) : null}
        </G>
      );
    case 'player':
      return (
        <G onPress={onPress}>
          <Player x={o.x} y={o.y} label={o.label ?? 'You'} ring={highlighted} />
        </G>
      );
    case 'ball':
      return (
        <G onPress={onPress}>
          {ring}
          <Ball x={o.x} y={o.y} rotation={0} />
        </G>
      );
  }
}

function PathLine({ points, kind, opacity = 1, arrow = true }: { points: Point[]; kind: DiagramPath['kind']; opacity?: number; arrow?: boolean }) {
  const color = kind === 'ball' ? COLORS.pitchLight : COLORS.sky;
  if (points.length < 2) return null;
  return (
    <G opacity={opacity}>
      <Polyline
        points={points.map((pt) => pt.join(',')).join(' ')}
        fill="none"
        stroke={color}
        strokeWidth={0.7}
        strokeDasharray={kind === 'run' ? '1.6,1.2' : undefined}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {arrow && <Polygon points={arrowHead(points)} fill={color} />}
    </G>
  );
}

// ───────────────────────── component ─────────────────────────

export function PitchDiagram({ diagram, compact = false, autoPlay = false }: { diagram: DrillDiagram; compact?: boolean; autoPlay?: boolean }) {
  const [showBall, setShowBall] = useState(true);
  const [showRun, setShowRun] = useState(true);
  const [playing, setPlaying] = useState(false);
  // Start after mount so the static web HTML (always idle) matches the first client render.
  useEffect(() => {
    if (autoPlay && !prefersReducedMotion()) setPlaying(true);
  }, [autoPlay]);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [clock, setClock] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const raf = useRef<number | null>(null);
  const clockRef = useRef(0);

  const timeline = useMemo(() => buildTimeline(diagram.paths), [diagram.paths]);
  const speed = SPEEDS[speedIdx];

  useEffect(() => {
    if (!playing) return;
    let last = Date.now();
    const tick = () => {
      const now = Date.now();
      clockRef.current = (clockRef.current + (now - last) * speed) % timeline.totalMs;
      last = now;
      setClock(clockRef.current);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current != null) cancelAnimationFrame(raf.current);
    };
  }, [playing, speed, timeline.totalMs]);

  const restart = () => {
    clockRef.current = 0;
    setClock(0);
    setPlaying(true);
  };

  const visible = (p: DiagramPath) => (p.kind === 'ball' ? showBall : showRun);
  const animating = playing || clock > 0;

  // Where each path is in the timeline: progress 0..1 (or null if its step hasn't started).
  const activeStep = timeline.steps.find((s) => clock >= s.startMs && clock < s.startMs + s.durationMs + PAUSE_MS) ?? timeline.steps[0];
  const progressOf = (i: number): number | null => {
    const step = timeline.steps.find((s) => s.paths.includes(i))!;
    if (clock < step.startMs) return null;
    return easeInOut(Math.min(1, (clock - step.startMs) / step.durationMs));
  };

  const note = selected != null ? diagram.objects[selected] : null;
  const statics = diagram.objects.map((o, i) => ({ o, i }));
  const groundObjects = statics.filter(({ o }) => o.kind === 'zone' || o.kind === 'wall' || o.kind === 'goal');
  const topObjects = statics.filter(({ o }) => o.kind !== 'zone' && o.kind !== 'wall' && o.kind !== 'goal');
  const toggle = (i: number) => setSelected(selected === i ? null : i);
  const stepCaption = activeStep
    ? activeStep.paths
        .map((i) => diagram.paths[i].label)
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    <View className="overflow-hidden rounded-2xl border border-ink-line bg-ink-card">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? 'Pause diagram animation' : 'Play diagram animation'}
        onPress={() => (compact ? setPlaying((v) => !v) : undefined)}
        disabled={!compact}
        style={{ width: '100%', aspectRatio: W / H }}
      >
        <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`}>
          <Rect x={0} y={0} width={W} height={H} fill="#065F46" />
          {Array.from({ length: 10 }).map((_, i) => (
            <Rect key={i} x={i * 10} y={0} width={5} height={H} fill="#047857" opacity={0.45} />
          ))}
          <Rect x={1} y={1} width={W - 2} height={H - 2} fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth={0.3} />

          {groundObjects.map(({ o, i }) => (
            <ObjectShape key={i} o={o} highlighted={selected === i} onPress={() => toggle(i)} />
          ))}

          {/* Paths: static when idle; when animating, a faint guide plus a line that draws itself. */}
          {diagram.paths.map((p, i) => {
            if (!visible(p)) return null;
            if (!animating) return <PathLine key={`p${i}`} points={p.points} kind={p.kind} />;
            const t = progressOf(i);
            return (
              <G key={`p${i}`}>
                <PathLine points={p.points} kind={p.kind} opacity={0.18} arrow={false} />
                {t !== null && t > 0 && <PathLine points={partialPoints(p.points, t)} kind={p.kind} arrow={t > 0.98} />}
              </G>
            );
          })}

          {topObjects.map(({ o, i }) => {
            if (animating && (o.kind === 'ball' || o.kind === 'player')) return null;
            return <ObjectShape key={i} o={o} highlighted={selected === i} onPress={() => toggle(i)} />;
          })}

          {animating &&
            diagram.paths.map((p, i) => {
              if (!visible(p)) return null;
              // Paths in later steps wait at their start; finished ones rest at their end.
              const t = progressOf(i) ?? 0;
              const s = sampleAt(p.points, t);
              if (p.kind === 'ball') {
                const lift = p.air ? Math.sin(Math.PI * s.segT) * (t > 0 && t < 1 ? 1 : 0) : 0;
                return <Ball key={`a${i}`} x={s.x} y={s.y} rotation={s.dist * 0.5} lift={lift} />;
              }
              return <Player key={`a${i}`} x={s.x} y={s.y} angle={s.angle} />;
            })}
        </Svg>
        {compact && !playing && (
          <View pointerEvents="none" className="absolute bottom-2 right-2 rounded-full bg-ink/80 p-1.5">
            <Ionicons name="play" size={14} color={COLORS.white} />
          </View>
        )}
      </Pressable>

      {!compact && (
        <View className="gap-3 p-3">
          <View className="flex-row flex-wrap items-center gap-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={playing ? 'Pause animation' : 'Play animation'}
              onPress={() => setPlaying((v) => !v)}
              className="flex-row items-center gap-1 rounded-full bg-pitch px-3 py-1.5 active:opacity-80"
            >
              <Ionicons name={playing ? 'pause' : 'play'} size={14} color={COLORS.ink} />
              <Text className="text-xs font-bold text-ink">{playing ? 'Pause' : 'Animate'}</Text>
            </Pressable>
            <IconBtn icon="refresh" label="Restart animation" onPress={restart} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Animation speed ${speed}x`}
              onPress={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)}
              className="rounded-full border border-ink-line px-3 py-1.5"
            >
              <Text className="text-xs font-bold text-white">{speed}×</Text>
            </Pressable>
            <Toggle label="Ball" color={COLORS.pitchLight} on={showBall} onPress={() => setShowBall((v) => !v)} />
            <Toggle label="Run" color={COLORS.sky} on={showRun} onPress={() => setShowRun((v) => !v)} />
          </View>

          {animating && timeline.steps.length > 0 && (
            <View className="flex-row items-center gap-2 rounded-lg bg-ink/60 px-2 py-1.5">
              {timeline.steps.length > 1 && (
                <Text className="text-[11px] font-black text-pitch">
                  STEP {activeStep.index + 1}/{timeline.steps.length}
                </Text>
              )}
              <Text className="flex-1 text-xs text-white">{stepCaption}</Text>
            </View>
          )}

          {!animating && diagram.paths.length > 0 && (
            <View className="gap-1">
              {diagram.paths.map((p, i) => (
                <View key={i} className="flex-row items-center gap-2 px-2 py-0.5">
                  <View style={{ width: 14, height: 3, borderRadius: 2, backgroundColor: p.kind === 'ball' ? COLORS.pitchLight : COLORS.sky }} />
                  <Text className="text-xs text-slate-300">
                    {p.kind === 'ball' ? 'Ball' : 'Run'}: {p.label ?? `Path ${i + 1}`}
                  </Text>
                </View>
              ))}
            </View>
          )}

          <View className="flex-row flex-wrap gap-1.5">
            {diagram.objects.map((o, i) =>
              o.note ? (
                <Pressable
                  key={i}
                  onPress={() => toggle(i)}
                  className={`rounded-full border px-2.5 py-1 ${selected === i ? 'border-amber bg-amber/20' : 'border-ink-line'}`}
                >
                  <Text className="text-[11px] text-slate-200">{o.label ?? o.kind}</Text>
                </Pressable>
              ) : null,
            )}
          </View>
          <Text className="text-xs text-ink-soft">
            {note?.note ?? 'Tap a marker, wall or zone (or a chip above) to see how to set it up with what you have.'}
          </Text>
        </View>
      )}
    </View>
  );
}

function IconBtn({ icon, label, onPress }: { icon: 'refresh'; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} className="rounded-full border border-ink-line p-1.5">
      <Ionicons name={icon} size={14} color={COLORS.white} />
    </Pressable>
  );
}

function Toggle({ label, color, on, onPress }: { label: string; color: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      onPress={onPress}
      className={`flex-row items-center gap-1.5 rounded-full border px-3 py-1.5 ${on ? 'border-transparent bg-ink-line' : 'border-ink-line'}`}
    >
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: on ? color : 'transparent', borderWidth: 1, borderColor: color }} />
      <Text className={`text-xs ${on ? 'text-white' : 'text-ink-soft'}`}>{label}</Text>
    </Pressable>
  );
}
