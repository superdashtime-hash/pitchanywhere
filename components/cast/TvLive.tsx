import { Text, useWindowDimensions, View } from 'react-native';

import { Ionicons } from '@/components/Icon';
import { PitchDiagram } from '@/components/PitchDiagram';
import { formatSeconds } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { getDrill } from '@/data/drills';
import { clockAt, type CastStat, type CastTone, type CastView } from '@/lib/cast/view';

const toneColor = (tone: CastTone) => ({ go: COLORS.pitch, rest: COLORS.sky, wait: COLORS.amber })[tone];

/** Sizes are for a 1280×720 screen and scale with it. */
export function useUnit() {
  const { width, height } = useWindowDimensions();
  const wide = width > height;
  return { u: wide ? Math.min(width / 1280, height / 720) : Math.min(width / 720, height / 1100), wide };
}

/** Next to the camera picture, on top of it, or without one. */
export type TvLayout = 'plain' | 'side' | 'over';

/** A drill or a running workout on the TV. `since` is how long ago the view was current. */
export function TvLive({ view, since, layout }: { view: CastView; since: number; layout: TvLayout }) {
  const { width, height } = useWindowDimensions();
  const unit = useUnit();
  const { wide } = unit;
  // Under the picture there is less than half the screen to share.
  const u = layout === 'side' && !wide ? Math.min(width / 720, (height * 0.45) / 620) : unit.u;
  const drill = view.drillId ? getDrill(view.drillId) : undefined;

  if (layout === 'over') {
    // Everything at the top, so nothing covers the player's feet.
    return (
      <View className="flex-1 flex-row items-start" style={{ padding: 24 * u, gap: 18 * u }}>
        <View className="items-start" style={{ gap: 14 * u }}>
          {view.big ? (
            <View className="rounded-3xl bg-ink/80" style={{ paddingHorizontal: 28 * u, paddingVertical: 10 * u }}>
              <Big stat={view.big} size={130 * u} />
            </View>
          ) : drill ? (
            <View style={{ width: 300 * u }}>
              <PitchDiagram key={drill.id} diagram={drill.diagram} compact autoPlay />
            </View>
          ) : null}
          {view.stats?.map((s) => (
            <Stats key={s.label} stats={[s]} u={u} />
          ))}
        </View>
        <View className="flex-1" style={{ gap: 12 * u }}>
          <View className="self-start rounded-2xl bg-ink/80" style={{ paddingHorizontal: 20 * u, paddingVertical: 8 * u }}>
            <Title view={view} size={30 * u} />
          </View>
          <Cue cue={view.cue} u={u * 0.85} />
        </View>
        {view.clock && (
          <View className="rounded-3xl bg-ink/80" style={{ paddingHorizontal: 28 * u, paddingVertical: 10 * u }}>
            <Clock view={view} since={since} size={110 * u} />
          </View>
        )}
      </View>
    );
  }

  const side = layout === 'side';
  return (
    <View className="flex-1" style={{ paddingHorizontal: (side ? 32 : 48) * u, paddingVertical: 32 * u, gap: 18 * u }}>
      <Title view={view} size={(side ? 40 : 48) * u} />
      <View className={`flex-1 items-center justify-center ${wide || side ? 'flex-row' : ''} ${side && wide ? 'flex-wrap' : ''}`} style={{ columnGap: (side ? 32 : 48) * u, rowGap: 16 * u }}>
        {view.clock && <Clock view={view} since={since} size={(side ? 130 : 180) * u} bar />}
        {view.big && (
          <View style={{ minWidth: (side ? 200 : 300) * u }}>
            <Big stat={view.big} size={(side ? 190 : 220) * u} />
          </View>
        )}
        {drill && (
          <View style={{ width: (side ? 330 : view.clock ? 540 : 600) * u }}>
            <PitchDiagram key={drill.id} diagram={drill.diagram} compact autoPlay />
          </View>
        )}
        {view.lines && view.lines.length > 0 && (
          <View style={{ gap: 12 * u, width: 520 * u }}>
            {view.lines.map((l, i) => (
              <Text key={i} className="text-slate-200" style={{ fontSize: 24 * u, lineHeight: 32 * u }}>
                {l}
              </Text>
            ))}
          </View>
        )}
      </View>
      <Stats stats={view.stats} u={u} />
      <Cue cue={view.cue} u={u} />
    </View>
  );
}

function Title({ view, size }: { view: CastView; size: number }) {
  return (
    <View>
      {view.eyebrow && (
        <Text className="font-bold uppercase text-pitch" style={{ fontSize: size * 0.46, lineHeight: size * 0.64, letterSpacing: size * 0.04 }}>
          {view.eyebrow}
        </Text>
      )}
      <Text numberOfLines={2} className="font-black text-white" style={{ fontSize: size, lineHeight: size * 1.18 }}>
        {view.title}
      </Text>
    </View>
  );
}

function Clock({ view, since, size, bar = false }: { view: CastView; since: number; size: number; bar?: boolean }) {
  const { clock, phase } = view;
  if (!clock) return null;
  const ms = clockAt(clock, since);
  const secs = clock.up ? Math.floor(ms / 1000) : Math.ceil(ms / 1000);
  const paused = !clock.running && phase !== 'READY';
  const color = paused ? COLORS.amber : toneColor(view.tone ?? 'go');
  const width = size * 2.25;
  return (
    <View className="items-center" style={{ minWidth: width }}>
      <Text className="font-black" style={{ fontSize: size * 0.21, lineHeight: size * 0.27, letterSpacing: size * 0.035, color }}>
        {paused ? 'PAUSED' : phase}
      </Text>
      <Text className="font-black" style={{ fontSize: size, lineHeight: size * 1.12, fontVariant: ['tabular-nums'], color: clock.running && !clock.up && secs <= 3 ? COLORS.amber : COLORS.white }}>
        {formatSeconds(secs)}
      </Text>
      {bar && clock.total ? (
        <View className="overflow-hidden rounded-full bg-ink-line" style={{ width, height: size * 0.08 }}>
          <View style={{ height: '100%', width: `${Math.min(100, (100 * ms) / clock.total)}%`, backgroundColor: color }} />
        </View>
      ) : null}
    </View>
  );
}

function Big({ stat, size }: { stat: CastStat; size: number }) {
  return (
    <View className="items-center">
      <Text className="font-black text-pitch" style={{ fontSize: size, lineHeight: size * 1.1, fontVariant: ['tabular-nums'] }}>
        {stat.value}
      </Text>
      <Text className="text-center font-bold uppercase text-ink-soft" style={{ fontSize: Math.max(size * 0.13, 1), lineHeight: size * 0.18 }}>
        {stat.label}
      </Text>
    </View>
  );
}

function Stats({ stats, u }: { stats?: CastStat[]; u: number }) {
  if (!stats?.length) return null;
  return (
    <View className="flex-row flex-wrap justify-center" style={{ gap: 16 * u }}>
      {stats.map((s) => (
        <View key={s.label} className="items-center rounded-2xl bg-ink-card/90" style={{ paddingHorizontal: 24 * u, paddingVertical: 8 * u }}>
          <Text className="font-black text-white" style={{ fontSize: 32 * u, lineHeight: 40 * u }}>
            {s.value}
          </Text>
          <Text className="font-bold uppercase text-ink-soft" style={{ fontSize: 17 * u, lineHeight: 23 * u }}>
            {s.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

function Cue({ cue, u }: { cue: CastView['cue']; u: number }) {
  if (!cue) return null;
  const color = cue.fix ? COLORS.amber : COLORS.pitch;
  return (
    <View className="flex-row items-center rounded-2xl border-2 bg-ink-card/90" style={{ borderColor: color, padding: 18 * u, gap: 18 * u }}>
      <Ionicons name={cue.fix ? 'alert-circle' : 'bulb'} size={44 * u} color={color} />
      <Text className="flex-1 font-bold text-white" style={{ fontSize: 30 * u, lineHeight: 40 * u }}>
        {cue.text}
      </Text>
    </View>
  );
}
