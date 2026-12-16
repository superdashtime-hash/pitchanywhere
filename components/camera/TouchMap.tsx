import { Text, View } from 'react-native';
import Svg, { Circle, Line, Text as SvgText } from 'react-native-svg';

import { COLORS } from '@/constants/options';
import { areaCounts, placeText, type BallStats } from '@/lib/ball/touches';

/** Seen from behind, so the player's left is on the left. */
const SPOTS: Record<string, [number, number]> = {
  head: [60, 16],
  'left shoulder': [40, 42],
  'right shoulder': [80, 42],
  chest: [60, 58],
  'left thigh': [48, 102],
  'right thigh': [72, 102],
  'left knee': [46, 124],
  'right knee': [74, 124],
  'left shin': [45, 145],
  'right shin': [75, 145],
  'left foot': [40, 168],
  'right foot': [80, 168],
};
const LIMBS: [number, number, number, number, number][] = [
  [60, 34, 60, 80, 26],
  [40, 40, 28, 84, 8],
  [80, 40, 92, 84, 8],
  [52, 84, 45, 158, 12],
  [68, 84, 75, 158, 12],
  [45, 164, 36, 168, 9],
  [75, 164, 84, 168, 9],
];

function Figure({ value, label }: { value: string | number; label: string }) {
  return (
    <View className="min-w-20 flex-1">
      <Text className="text-2xl font-black text-white">{value}</Text>
      <Text className="text-xs text-ink-soft">{label}</Text>
    </View>
  );
}

/** Where on the body the ball was touched, and how well both sides were used. */
export function TouchMap({ stats }: { stats: BallStats }) {
  const counts = areaCounts(stats);
  const most = Math.max(1, ...Object.values(counts));
  const top = Object.entries(stats.places)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);
  const sided = stats.left + stats.right;
  const left = sided ? Math.round((stats.left / sided) * 100) : 0;
  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap gap-3">
        <Figure value={stats.touches} label="touches" />
        <Figure value={stats.aerial} label="in the air" />
        <Figure value={stats.bestStreak} label="best in a row" />
        {stats.peak > 0 && <Figure value={`~${stats.peak.toFixed(1)} m`} label="highest" />}
      </View>
      <View className="flex-row items-center gap-4">
        <View accessible accessibilityLabel={`Touches by body part: ${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ')}`}>
          <Svg width={120} height={184} viewBox="0 0 120 184">
            <Circle cx={60} cy={16} r={13} fill={COLORS.line} />
            {LIMBS.map(([x1, y1, x2, y2, w]) => (
              <Line key={`${x1}-${y1}-${x2}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke={COLORS.line} strokeWidth={w} strokeLinecap="round" />
            ))}
            {Object.entries(counts).map(([k, n]) => {
              const [x, y] = SPOTS[k] ?? [60, 58];
              return <Circle key={k} cx={x} cy={y} r={7 + 7 * Math.sqrt(n / most)} fill={COLORS.pitch} fillOpacity={0.45 + 0.5 * (n / most)} />;
            })}
            {Object.entries(counts).map(([k, n]) => {
              const [x, y] = SPOTS[k] ?? [60, 58];
              return (
                <SvgText key={k} x={x} y={y + 3.5} fontSize={10} fontWeight="bold" fill="#fff" textAnchor="middle">
                  {n}
                </SvgText>
              );
            })}
          </Svg>
        </View>
        <View className="flex-1 gap-2">
          {top.map(([place, n]) => (
            <View key={place} className="flex-row justify-between gap-2">
              <Text className="flex-1 text-sm text-slate-200">{placeText(place)}</Text>
              <Text className="text-sm font-bold text-white">{n}</Text>
            </View>
          ))}
          {sided > 0 && (
            <View className="gap-1">
              <View className="h-2 flex-row overflow-hidden rounded-full bg-ink-line">
                <View style={{ width: `${left}%`, backgroundColor: COLORS.sky }} />
                <View style={{ width: `${100 - left}%`, backgroundColor: COLORS.amber }} />
              </View>
              <View className="flex-row justify-between">
                <Text className="text-xs text-ink-soft">Left {left}%</Text>
                <Text className="text-xs text-ink-soft">Right {100 - left}%</Text>
              </View>
            </View>
          )}
        </View>
      </View>
      <Text className="text-xs text-ink-soft">Measured by the camera, so treat it as a close estimate. The part of the foot is the hardest to tell.</Text>
    </View>
  );
}
