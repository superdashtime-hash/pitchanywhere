import { Ionicons } from '@/components/Icon';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import { COLORS } from '@/constants/options';
import type { DiagramObject, DiagramPath, DrillDiagram, Point } from '@/lib/types';

const W = 100;
const H = 60;
const LOOP_MS = 4000;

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

/** Position at fraction t (0..1) along a polyline. */
export function pointAt(points: Point[], t: number): Point {
  if (points.length === 1) return points[0];
  const { lens, total } = segLengths(points);
  let target = Math.max(0, Math.min(1, t)) * total;
  for (let i = 0; i < lens.length; i++) {
    if (target <= lens[i] || i === lens.length - 1) {
      const f = lens[i] === 0 ? 0 : Math.min(1, target / lens[i]);
      const [x1, y1] = points[i];
      const [x2, y2] = points[i + 1];
      return [x1 + (x2 - x1) * f, y1 + (y2 - y1) * f];
    }
    target -= lens[i];
  }
  return points[points.length - 1];
}

function arrowHead(points: Point[], size = 2.4): string {
  const [x2, y2] = points[points.length - 1];
  const [x1, y1] = points[points.length - 2] ?? [x2 - 1, y2];
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p1 = [x2, y2];
  const p2 = [x2 - size * Math.cos(a - 0.45), y2 - size * Math.sin(a - 0.45)];
  const p3 = [x2 - size * Math.cos(a + 0.45), y2 - size * Math.sin(a + 0.45)];
  return [p1, p2, p3].map((p) => p.join(',')).join(' ');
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
          {ring}
          <Circle cx={o.x} cy={o.y} r={2.6} fill={COLORS.sky} stroke="#0C4A6E" strokeWidth={0.4} />
          <SvgText x={o.x} y={o.y + 5.6} fontSize={2.4} fill="#BAE6FD" textAnchor="middle">
            {o.label ?? 'You'}
          </SvgText>
        </G>
      );
    case 'ball':
      return (
        <G onPress={onPress}>
          {ring}
          <Circle cx={o.x} cy={o.y} r={1.5} fill="#fff" stroke="#0F172A" strokeWidth={0.3} />
        </G>
      );
  }
}

function PathShape({ p, dim }: { p: DiagramPath; dim: boolean }) {
  const color = p.kind === 'ball' ? COLORS.pitchLight : COLORS.sky;
  const pts = p.points.map((pt) => pt.join(',')).join(' ');
  return (
    <G opacity={dim ? 0.25 : 1}>
      <Polyline points={pts} fill="none" stroke={color} strokeWidth={0.7} strokeDasharray={p.kind === 'run' ? '1.6,1.2' : undefined} strokeLinejoin="round" />
      <Polygon points={arrowHead(p.points)} fill={color} />
    </G>
  );
}

export function PitchDiagram({ diagram, compact = false }: { diagram: DrillDiagram; compact?: boolean }) {
  const [showBall, setShowBall] = useState(true);
  const [showRun, setShowRun] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [activePath, setActivePath] = useState<number | null>(null);
  const raf = useRef<number | null>(null);

  useEffect(() => {
    if (!playing) return;
    const start = Date.now() - t * LOOP_MS;
    const tick = () => {
      setT(((Date.now() - start) % LOOP_MS) / LOOP_MS);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current != null) cancelAnimationFrame(raf.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const visiblePaths = useMemo(
    () => diagram.paths.map((p, i) => ({ p, i })).filter(({ p }) => (p.kind === 'ball' ? showBall : showRun)),
    [diagram.paths, showBall, showRun],
  );

  const note = selected != null ? diagram.objects[selected] : null;

  return (
    <View className="overflow-hidden rounded-2xl border border-ink-line bg-ink-card">
      <View style={{ width: '100%', aspectRatio: W / H }}>
        <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`}>
          <Rect x={0} y={0} width={W} height={H} fill="#065F46" />
          {Array.from({ length: 10 }).map((_, i) => (
            <Rect key={i} x={i * 10} y={0} width={5} height={H} fill="#047857" opacity={0.45} />
          ))}
          <Rect x={1} y={1} width={W - 2} height={H - 2} fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth={0.3} />

          {diagram.objects.filter((o) => o.kind === 'zone' || o.kind === 'wall' || o.kind === 'goal').map((o) => {
            const i = diagram.objects.indexOf(o);
            return <ObjectShape key={i} o={o} highlighted={selected === i} onPress={() => setSelected(selected === i ? null : i)} />;
          })}

          {visiblePaths.map(({ p, i }) => (
            <PathShape key={`p${i}`} p={p} dim={activePath != null && activePath !== i} />
          ))}

          {diagram.objects.filter((o) => o.kind !== 'zone' && o.kind !== 'wall' && o.kind !== 'goal').map((o) => {
            const i = diagram.objects.indexOf(o);
            if (playing && (o.kind === 'ball' || o.kind === 'player')) return null;
            return <ObjectShape key={i} o={o} highlighted={selected === i} onPress={() => setSelected(selected === i ? null : i)} />;
          })}

          {playing &&
            visiblePaths
              .filter(({ i }) => activePath == null || activePath === i)
              .map(({ p, i }) => {
                const [x, y] = pointAt(p.points, t);
                return p.kind === 'ball' ? (
                  <Circle key={`a${i}`} cx={x} cy={y} r={1.6} fill="#fff" stroke="#0F172A" strokeWidth={0.3} />
                ) : (
                  <Circle key={`a${i}`} cx={x} cy={y} r={2.6} fill={COLORS.sky} stroke="#0C4A6E" strokeWidth={0.4} />
                );
              })}
        </Svg>
      </View>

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
            <Toggle label="Ball path" color={COLORS.pitchLight} on={showBall} onPress={() => setShowBall((v) => !v)} />
            <Toggle label="Player run" color={COLORS.sky} on={showRun} onPress={() => setShowRun((v) => !v)} />
          </View>

          {diagram.paths.length > 0 && (
            <View className="gap-1">
              {diagram.paths.map((p, i) => (
                <Pressable
                  key={i}
                  onPress={() => setActivePath(activePath === i ? null : i)}
                  className={`flex-row items-center gap-2 rounded-lg px-2 py-1 ${activePath === i ? 'bg-ink-line' : ''}`}
                >
                  <View style={{ width: 14, height: 3, borderRadius: 2, backgroundColor: p.kind === 'ball' ? COLORS.pitchLight : COLORS.sky }} />
                  <Text className="text-xs text-slate-300">
                    {p.kind === 'ball' ? 'Ball' : 'Run'}: {p.label ?? `Path ${i + 1}`}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}

          <View className="flex-row flex-wrap gap-1.5">
            {diagram.objects.map((o, i) =>
              o.note ? (
                <Pressable
                  key={i}
                  onPress={() => setSelected(selected === i ? null : i)}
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
