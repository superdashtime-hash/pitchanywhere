import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FadeIn } from '@/components/anim';
import { TabHeader } from '@/components/AccountButton';
import { Ionicons } from '@/components/Icon';
import { Button, Card, Chip, DifficultyBadge, Pill, Screen, SectionTitle, formatSeconds, type IconName } from '@/components/ui';
import { CHALLENGES, categoryMeta, COLORS, DURATIONS, EQUIPMENT, SKILLS, SPACES } from '@/constants/options';
import { DRILL_MAP } from '@/data/drills';
import { useAppState } from '@/hooks/useAppState';
import { useStartWorkout } from '@/hooks/useStartWorkout';
import { currentTier } from '@/lib/progress';
import { canSwap, fittingDrills, generateSession, planSeconds, removeBlock, swapBlock } from '@/lib/sessionGenerator';
import type { EquipmentId, SessionPlan, SkillId } from '@/lib/types';

const ROLE_LABEL = { warmup: 'Warm-up', main: 'Main', finisher: 'Finisher' } as const;

export default function QuickSetup() {
  const { profiles } = useAppState();
  // Someone else playing starts every page over.
  return <SetupPage key={profiles.active} />;
}

function SetupPage() {
  const { setup, setSetup, progress, activePlan, settings, setSettings } = useAppState();
  const startWorkout = useStartWorkout();
  const [plan, setPlan] = useState<SessionPlan | null>(null);
  const tier = currentTier(progress).tier;

  const matching = useMemo(() => fittingDrills(setup.space, setup.equipment), [setup.space, setup.equipment]);
  const focusAvailable = useMemo(() => new Set(matching.flatMap((d) => d.skills)), [matching]);

  const update = (patch: Partial<typeof setup>) => {
    setPlan(null);
    setSetup({ ...setup, ...patch });
  };

  const toggleEquipment = (id: EquipmentId) => {
    let next = setup.equipment.includes(id) ? setup.equipment.filter((e) => e !== id) : [...setup.equipment, id];
    // "No ball at all" and the ball options are mutually exclusive.
    if (id === 'none' && next.includes('none')) next = next.filter((e) => e !== 'ball' && e !== 'soft');
    if ((id === 'ball' || id === 'soft') && next.includes(id)) next = next.filter((e) => e !== 'none');
    update({ equipment: next });
  };

  const toggleSkill = (id: SkillId) => update({ focus: setup.focus.includes(id) ? setup.focus.filter((f) => f !== id) : [...setup.focus, id] });

  const generate = () => setPlan(generateSession({ ...setup, maxDifficulty: tier.maxDifficulty }));

  const start = () => {
    if (!plan) return;
    startWorkout(plan);
  };

  return (
    <Screen>
      <TabHeader
        eyebrow="PitchAnywhere · AnyBall"
        title="Play anywhere. With anything."
        subtitle="Tell us where you are, what’s lying around and what you want to get better at. We’ll build a session that fits."
      />

      {!settings.seenIntro && (
        <FadeIn>
          <Card className="gap-3 border-pitch/60">
            <View className="flex-row items-center gap-2">
              <Ionicons name="school" size={20} color={COLORS.pitch} />
              <Text className="flex-1 text-base font-bold text-white">How PitchAnywhere works</Text>
            </View>
            {[
              ['options', 'Pick your space, your makeshift kit and the skills you want to improve.'],
              ['play-circle', 'Prop up your phone and train on camera: it counts your reps and touches and coaches your form. You can also follow just the timer.'],
              ['trending-up', 'Rate each session. The next one adapts, and your skill meters and streak grow.'],
            ].map(([icon, text], i) => (
              <View key={i} className="flex-row items-start gap-3">
                <View className="h-7 w-7 items-center justify-center rounded-full bg-pitch/20">
                  <Ionicons name={icon as IconName} size={15} color={COLORS.pitch} />
                </View>
                <Text className="flex-1 text-sm leading-5 text-slate-200">{text}</Text>
              </View>
            ))}
            <Button label="Got it, let’s play" variant="secondary" icon="checkmark" onPress={() => setSettings({ seenIntro: true })} />
          </Card>
        </FadeIn>
      )}

      {activePlan && (
        <Pressable onPress={() => router.navigate('/train')} className="flex-row items-center gap-3 rounded-2xl border border-pitch bg-pitch/10 p-3 active:opacity-80">
          <Ionicons name="play-circle" size={28} color={COLORS.pitch} />
          <View className="flex-1">
            <Text className="text-sm font-bold text-white">Session ready: {activePlan.title}</Text>
            <Text className="text-xs text-ink-soft">Tap to jump back into training</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.soft} />
        </Pressable>
      )}

      <View className="gap-2">
        <SectionTitle>1 · Where are you?</SectionTitle>
        <View className="flex-row flex-wrap gap-2">
          {SPACES.map((s) => {
            const on = setup.space === s.id;
            return (
              <Pressable
                key={s.id}
                accessibilityRole="radio"
                aria-checked={on}
                onPress={() => update({ space: s.id })}
                className={`min-w-[47%] flex-1 gap-1 rounded-xl border p-3 active:opacity-80 ${on ? 'border-pitch bg-pitch/15' : 'border-ink-line bg-ink-card'}`}
              >
                <Ionicons name={s.icon as IconName} size={20} color={on ? COLORS.pitch : COLORS.soft} />
                <Text className={`text-sm font-semibold ${on ? 'text-white' : 'text-slate-200'}`}>{s.label}</Text>
                <Text className="text-[11px] text-ink-soft">{s.detail}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View className="gap-2">
        <SectionTitle>2 · What do you have?</SectionTitle>
        {EQUIPMENT.map((e) => (
          <Chip key={e.id} label={e.label} detail={e.detail} icon={e.icon as IconName} selected={setup.equipment.includes(e.id)} onPress={() => toggleEquipment(e.id)} />
        ))}
      </View>

      <View className="gap-2">
        <SectionTitle
          right={
            setup.focus.length ? (
              <Pressable onPress={() => update({ focus: [] })} hitSlop={8}>
                <Text className="text-xs font-semibold text-pitch">Clear</Text>
              </Pressable>
            ) : (
              <Text className="text-xs text-ink-soft">Optional</Text>
            )
          }
        >
          3 · What do you want to improve?
        </SectionTitle>
        <View className="flex-row flex-wrap gap-2">
          {SKILLS.map((sk) => {
            const on = setup.focus.includes(sk.id);
            const possible = focusAvailable.has(sk.id);
            return (
              <Pressable
                key={sk.id}
                accessibilityRole="checkbox"
                aria-checked={on}
                accessibilityHint={possible ? undefined : 'No drill for this skill fits your space and kit yet'}
                onPress={() => toggleSkill(sk.id)}
                className={`flex-row items-center gap-1.5 rounded-full border px-3 py-2 ${on ? 'border-pitch bg-pitch/20' : 'border-ink-line bg-ink-card'} ${possible ? '' : 'opacity-50'}`}
              >
                <Ionicons name={sk.icon as IconName} size={14} color={on ? COLORS.pitch : COLORS.soft} />
                <Text className={`text-xs font-semibold ${on ? 'text-white' : 'text-slate-300'}`}>{sk.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text className="text-xs text-ink-soft">
          {setup.focus.length === 0
            ? 'Nothing picked = a balanced mix of everything.'
            : setup.focus.some((f) => !focusAvailable.has(f))
              ? 'Faded skills need different space or kit. Try adding a wall, markers or a ball.'
              : SKILLS.find((s) => s.id === setup.focus[setup.focus.length - 1])!.blurb}
        </Text>
      </View>

      <View className="gap-2">
        <SectionTitle>4 · How long, how hard?</SectionTitle>
        <View className="flex-row gap-2">
          {DURATIONS.map((m) => (
            <Segment key={m} on={setup.minutes === m} onPress={() => update({ minutes: m })} big={`${m}`} small="mins" />
          ))}
        </View>
        <View className="flex-row gap-2">
          {CHALLENGES.map((c) => (
            <Segment key={c.id} on={setup.challenge === c.id} onPress={() => update({ challenge: c.id })} icon={c.icon as IconName} big={c.label} small={c.detail} />
          ))}
        </View>
      </View>

      <View className="flex-row items-center gap-2">
        <Ionicons name="funnel-outline" size={14} color={COLORS.soft} />
        <Text className="flex-1 text-xs text-ink-soft">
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
        <FadeIn key={plan.id}>
          <Card className="gap-3">
            <View className="flex-row items-center justify-between">
              <View className="flex-1">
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
              const hits = d.skills.filter((s) => setup.focus.includes(s));
              return (
                <FadeIn key={`${b.drillId}-${i}`} delay={70 * i}>
                  <View className="gap-2 rounded-xl bg-ink/60 p-3">
                    <Pressable onPress={() => router.push({ pathname: '/drill/[id]', params: { id: d.id } })} className="flex-row gap-3 active:opacity-80">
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
                        {hits.length > 0 && (
                          <View className="flex-row flex-wrap gap-1">
                            {hits.map((h) => (
                              <Pill key={h} label={SKILLS.find((s) => s.id === h)!.label} color={COLORS.pitch} icon="checkmark" />
                            ))}
                          </View>
                        )}
                        <View className="flex-row items-start gap-1">
                          <Ionicons name="bulb-outline" size={12} color={COLORS.amber} />
                          <Text className="flex-1 text-[11px] text-slate-300">{d.substitutionTip}</Text>
                        </View>
                      </View>
                      <DifficultyBadge level={d.difficulty} />
                    </Pressable>
                    <View className="flex-row justify-end gap-2">
                      {canSwap(plan, tier.maxDifficulty) && (
                        <SmallAction icon="swap-horizontal" label="Swap" onPress={() => setPlan(swapBlock(plan, i, tier.maxDifficulty))} />
                      )}
                      {plan.blocks.length > 1 && <SmallAction icon="close" label="Remove" onPress={() => setPlan(removeBlock(plan, i))} />}
                    </View>
                  </View>
                </FadeIn>
              );
            })}
            <Button label="Start Session" icon="play" onPress={start} />
          </Card>
        </FadeIn>
      )}
    </Screen>
  );
}

function Segment({ on, onPress, big, small, icon }: { on: boolean; onPress: () => void; big: string; small: string; icon?: IconName }) {
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={on}
      onPress={onPress}
      className={`flex-1 items-center rounded-xl border px-1 py-3 ${on ? 'border-pitch bg-pitch/15' : 'border-ink-line bg-ink-card'}`}
    >
      {icon ? <Ionicons name={icon} size={16} color={on ? COLORS.pitch : COLORS.soft} /> : null}
      <Text className={`${icon ? 'text-sm' : 'text-xl'} font-black ${on ? 'text-pitch' : 'text-white'}`}>{big}</Text>
      <Text className="text-center text-[11px] text-ink-soft">{small}</Text>
    </Pressable>
  );
}

function SmallAction({ icon, label, onPress }: { icon: 'swap-horizontal' | 'close'; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="flex-row items-center gap-1 rounded-full border border-ink-line px-2.5 py-1 active:opacity-70">
      <Ionicons name={icon} size={12} color={COLORS.soft} />
      <Text className="text-[11px] font-semibold text-slate-300">{label}</Text>
    </Pressable>
  );
}
