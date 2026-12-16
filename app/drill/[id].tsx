import { Ionicons } from '@/components/Icon';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { equipmentSummary } from '@/components/DrillCard';
import { CastButton } from '@/components/cast/CastButton';
import { PitchDiagram } from '@/components/PitchDiagram';
import type { IconName } from '@/components/ui';
import { Button, Card, DifficultyBadge, Pill, Screen, formatSeconds } from '@/components/ui';
import { categoryMeta, COLORS, SIZE_LABEL, skillMeta } from '@/constants/options';
import { DRILLS, getDrill } from '@/data/drills';
import { useAppState } from '@/hooks/useAppState';
import { useStartWorkout } from '@/hooks/useStartWorkout';
import { useCastView } from '@/hooks/useCast';
import { singleDrillPlan } from '@/lib/sessionGenerator';

/** Pre-render one HTML page per drill for the static GitHub Pages export. */
export function generateStaticParams(): { id: string }[] {
  return DRILLS.map((d) => ({ id: d.id }));
}

export default function DrillDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const drill = getDrill(id);
  const { progress, toggleFavorite } = useAppState();
  const startWorkout = useStartWorkout();

  useCastView(
    drill
      ? { kind: 'drill', title: drill.name, eyebrow: categoryMeta(drill.category).label, drillId: drill.id, lines: drill.cues.map((c, i) => `${i + 1}. ${c}`), cue: { text: drill.substitutionTip } }
      : null,
    1,
  );

  if (!drill) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Drill not found' }} />
        <Text className="text-white">We couldn’t find that drill.</Text>
        <Button label="Back to library" onPress={() => router.navigate('/drills')} />
      </Screen>
    );
  }

  const cat = categoryMeta(drill.category);
  const fav = progress.favorites.includes(drill.id);
  const total = drill.sets * drill.workSeconds + (drill.sets - 1) * drill.restSeconds;

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: drill.name,
          headerRight: () => (
            <View className="pr-3">
              <CastButton />
            </View>
          ),
          // Deep links (e.g. a shared GitHub Pages URL) have no history: fall back to the library.
          headerLeft: () => (
            <Pressable
              accessibilityLabel="Back"
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/drills'))}
              className="pr-3"
            >
              <Ionicons name="chevron-back" size={24} color={COLORS.white} />
            </Pressable>
          ),
        }}
      />
      <View className="gap-2">
        <Text className="text-xs font-bold uppercase tracking-widest" style={{ color: cat.color }}>
          {cat.label}
        </Text>
        <Text className="text-3xl font-black text-white">{drill.name}</Text>
        <Text className="text-sm leading-5 text-ink-soft">{drill.summary}</Text>
        <View className="flex-row flex-wrap gap-1.5">
          <DifficultyBadge level={drill.difficulty} />
          <Pill label={SIZE_LABEL[drill.minSpace]} icon="resize-outline" />
          <Pill label={equipmentSummary(drill)} icon="cube-outline" />
          <Pill label={`${drill.sets} × ${drill.workSeconds}s / ${drill.restSeconds}s · ${formatSeconds(total)}`} icon="timer-outline" color={COLORS.sky} />
        </View>
      </View>

      <View className="flex-row flex-wrap gap-1.5">
        {drill.skills.map((sk) => {
          const m = skillMeta(sk);
          return (
            <View key={sk} className="flex-row items-center gap-1 rounded-full bg-sky-500/15 px-2.5 py-1">
              <Ionicons name={m.icon as IconName} size={12} color={COLORS.sky} />
              <Text className="text-[11px] font-semibold text-sky-300">{m.label}</Text>
            </View>
          );
        })}
      </View>

      <PitchDiagram diagram={drill.diagram} autoPlay />

      <Card className="flex-row gap-3">
        <Ionicons name="trophy-outline" size={22} color={COLORS.pitch} />
        <View className="flex-1 gap-1">
          <Text className="text-sm font-bold text-pitch">Why it matters</Text>
          <Text className="text-sm leading-5 text-slate-200">{drill.purpose}</Text>
        </View>
      </Card>

      <Card className="flex-row gap-3 border-amber/40">
        <Ionicons name="bulb" size={22} color={COLORS.amber} />
        <View className="flex-1 gap-1">
          <Text className="text-sm font-bold text-amber">Makeshift swap</Text>
          <Text className="text-sm leading-5 text-slate-200">{drill.substitutionTip}</Text>
          {drill.indoorNeedsSoftBall ? (
            <Text className="text-xs text-ink-soft">Indoors? Use the soft substitute. A regulation ball is too risky here.</Text>
          ) : null}
        </View>
      </Card>

      <Card className="gap-3">
        <Text className="text-base font-bold text-white">Coaching cues</Text>
        {drill.cues.map((c, i) => (
          <View key={i} className="flex-row gap-3">
            <View className="h-6 w-6 items-center justify-center rounded-full bg-pitch/20">
              <Text className="text-xs font-black text-pitch">{i + 1}</Text>
            </View>
            <Text className="flex-1 text-sm leading-5 text-slate-200">{c}</Text>
          </View>
        ))}
      </Card>

      <Card className="gap-3">
        <Text className="text-base font-bold text-white">Common mistakes</Text>
        {drill.mistakes.map((m, i) => (
          <View key={i} className="flex-row gap-3">
            <Ionicons name="close-circle" size={18} color={COLORS.rose} />
            <Text className="flex-1 text-sm leading-5 text-slate-200">{m}</Text>
          </View>
        ))}
      </Card>

      <View className="flex-row flex-wrap gap-2">
        <Card className="min-w-[45%] flex-1 gap-1">
          <View className="flex-row items-center gap-1.5">
            <Ionicons name="arrow-down-circle" size={18} color={COLORS.sky} />
            <Text className="text-sm font-bold text-sky-300">Make it easier</Text>
          </View>
          <Text className="text-sm leading-5 text-slate-200">{drill.easier}</Text>
        </Card>
        <Card className="min-w-[45%] flex-1 gap-1">
          <View className="flex-row items-center gap-1.5">
            <Ionicons name="arrow-up-circle" size={18} color={COLORS.rose} />
            <Text className="text-sm font-bold text-rose">Make it harder</Text>
          </View>
          <Text className="text-sm leading-5 text-slate-200">{drill.harder}</Text>
        </Card>
      </View>

      <View className="gap-2">
        <Button
          label="Train this drill"
          icon="play"
          onPress={() => startWorkout(singleDrillPlan(drill))}
        />
        <Button label={fav ? 'Saved to my drills' : 'Save drill (works offline)'} icon={fav ? 'bookmark' : 'bookmark-outline'} variant="ghost" onPress={() => toggleFavorite(drill.id)} />
      </View>
    </Screen>
  );
}
