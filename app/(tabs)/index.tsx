import { Ionicons } from '@/components/Icon';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Button, Card, Chip, DifficultyBadge, Header, Pill, Screen, SectionTitle, formatSeconds, type IconName } from '@/components/ui';
import { categoryMeta, COLORS, DURATIONS, EQUIPMENT, SPACES } from '@/constants/options';
import { DRILL_MAP } from '@/data/drills';
import { useAppState } from '@/hooks/useAppState';
import { currentTier } from '@/lib/progress';
import { fittingDrills, generateSession, planSeconds } from '@/lib/sessionGenerator';
import type { EquipmentId, SessionPlan } from '@/lib/types';

const ROLE_LABEL = { warmup: 'Warm-up', main: 'Main', finisher: 'Finisher' } as const;

export default function QuickSetup() {
  const { setup, setSetup, startPlan, progress } = useAppState();
  const [plan, setPlan] = useState<SessionPlan | null>(null);
  const tier = currentTier(progress).tier;

  const matching = useMemo(() => fittingDrills(setup.space, setup.equipment), [setup.space, setup.equipment]);

  const toggleEquipment = (id: EquipmentId) => {
    setPlan(null);
    let next = setup.equipment.includes(id) ? setup.equipment.filter((e) => e !== id) : [...setup.equipment, id];
    // "No ball at all" and the ball options are mutually exclusive.
    if (id === 'none' && next.includes('none')) next = next.filter((e) => e !== 'ball' && e !== 'soft');
    if ((id === 'ball' || id === 'soft') && next.includes(id)) next = next.filter((e) => e !== 'none');
    setSetup({ ...setup, equipment: next });
  };

  const generate = () => {
    setPlan(generateSession({ ...setup, maxDifficulty: tier.maxDifficulty }));
  };

  const start = () => {
    if (!plan) return;
    startPlan(plan);
    router.navigate('/train');
  };

  return (
    <Screen>
      <Header eyebrow="PitchAnywhere · AnyBall" title="Play anywhere. With anything." subtitle="Tell us where you are and what’s lying around. We’ll build a session that fits." />

      <View className="gap-2">
        <SectionTitle>1 · Where are you?</SectionTitle>
        {SPACES.map((s) => (
          <Chip
            key={s.id}
            label={s.label}
            detail={s.detail}
            icon={s.icon as IconName}
            selected={setup.space === s.id}
            onPress={() => {
              setPlan(null);
              setSetup({ ...setup, space: s.id });
            }}
          />
        ))}
      </View>

      <View className="gap-2">
        <SectionTitle>2 · What do you have?</SectionTitle>
        {EQUIPMENT.map((e) => (
          <Chip key={e.id} label={e.label} detail={e.detail} icon={e.icon as IconName} selected={setup.equipment.includes(e.id)} onPress={() => toggleEquipment(e.id)} />
        ))}
      </View>

      <View className="gap-2">
        <SectionTitle>3 · How long?</SectionTitle>
        <View className="flex-row gap-2">
          {DURATIONS.map((m) => {
            const on = setup.minutes === m;
            return (
              <Pressable
                key={m}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  setPlan(null);
                  setSetup({ ...setup, minutes: m });
                }}
                className={`flex-1 items-center rounded-xl border py-3 ${on ? 'border-pitch bg-pitch/15' : 'border-ink-line bg-ink-card'}`}
              >
                <Text className={`text-xl font-black ${on ? 'text-pitch' : 'text-white'}`}>{m}</Text>
                <Text className="text-xs text-ink-soft">mins</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View className="flex-row items-center gap-2">
        <Ionicons name="funnel-outline" size={14} color={COLORS.soft} />
        <Text className="text-xs text-ink-soft">
          {matching.length} drill{matching.length === 1 ? '' : 's'} fit this space & kit · Level: {tier.name}
        </Text>
      </View>

      <Button label={plan ? 'Regenerate Session' : 'Generate Session'} icon="shuffle" onPress={generate} disabled={matching.length === 0} />
      {matching.length === 0 && (
        <Text className="text-center text-xs text-rose">
          Nothing fits yet. Add a ball substitute (socks work!), some makeshift markers, or pick “No ball at all” for footwork.
        </Text>
      )}

      {plan && plan.blocks.length > 0 && (
        <Card className="gap-3">
          <View className="flex-row items-center justify-between">
            <View>
              <Text className="text-lg font-bold text-white">{plan.title}</Text>
              <Text className="text-xs text-ink-soft">
                {plan.blocks.length} drills · {formatSeconds(planSeconds(plan))} total
              </Text>
            </View>
            <Ionicons name="clipboard-outline" size={24} color={COLORS.pitch} />
          </View>
          {plan.blocks.map((b, i) => {
            const d = DRILL_MAP[b.drillId];
            const cat = categoryMeta(d.category);
            return (
              <Pressable
                key={`${b.drillId}-${i}`}
                onPress={() => router.push({ pathname: '/drill/[id]', params: { id: d.id } })}
                className="flex-row gap-3 rounded-xl bg-ink/60 p-3 active:opacity-80"
              >
                <View className="h-7 w-7 items-center justify-center rounded-full bg-pitch">
                  <Text className="text-xs font-black text-ink">{i + 1}</Text>
                </View>
                <View className="flex-1 gap-1">
                  <View className="flex-row flex-wrap items-center gap-1.5">
                    <Text className="text-sm font-bold text-white">{d.name}</Text>
                    <Pill label={ROLE_LABEL[b.role]} color={b.role === 'main' ? COLORS.soft : COLORS.sky} />
                  </View>
                  <Text className="text-xs text-ink-soft">
                    {cat.short} · {b.sets} × {b.workSeconds}s work / {b.restSeconds}s rest
                  </Text>
                  <View className="flex-row items-start gap-1">
                    <Ionicons name="bulb-outline" size={12} color={COLORS.amber} />
                    <Text className="flex-1 text-[11px] text-slate-300">{d.substitutionTip}</Text>
                  </View>
                </View>
                <DifficultyBadge level={d.difficulty} />
              </Pressable>
            );
          })}
          <Button label="Start Session" icon="play" onPress={start} />
        </Card>
      )}
    </Screen>
  );
}
