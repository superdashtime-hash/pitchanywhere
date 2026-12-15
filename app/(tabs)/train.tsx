import { Ionicons } from '@/components/Icon';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { PitchDiagram } from '@/components/PitchDiagram';
import { Button, Card, DifficultyBadge, Header, Pill, Screen, formatSeconds } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { DRILL_MAP } from '@/data/drills';
import { TIERS } from '@/data/skillTree';
import { useAppState } from '@/hooks/useAppState';
import { useWorkout, type Phase, type WorkoutSnapshot } from '@/hooks/useWorkout';
import { setSoundEnabled, unlockAudio } from '@/lib/feedback';
import { badgeById, currentTier, earnedBadges } from '@/lib/progress';
import { generateSession, planSeconds } from '@/lib/sessionGenerator';
import type { ProgressState, SessionLog } from '@/lib/types';

const PHASE_META: Record<Phase, { label: string; color: string }> = {
  ready: { label: 'Ready', color: COLORS.soft },
  work: { label: 'WORK', color: COLORS.pitch },
  rest: { label: 'REST', color: COLORS.sky },
  transition: { label: 'NEXT UP', color: COLORS.amber },
  done: { label: 'DONE', color: COLORS.pitch },
};

interface Summary {
  log: SessionLog;
  newBadges: string[];
  tierUp?: string;
}

const WAKE_TAG = 'pitchanywhere-training';

/** Keeps the screen on while the timer runs. Web Wake Lock can be refused (battery saver, iframes), so failures are ignored. */
function KeepAwake() {
  useEffect(() => {
    const activated = activateKeepAwakeAsync(WAKE_TAG).then(
      () => true,
      () => false,
    );
    return () => {
      // Deactivate only after activation settled, otherwise web throws "has not activated yet".
      activated
        .then((ok) => (ok ? deactivateKeepAwake(WAKE_TAG) : undefined))
        .catch(() => {});
    };
  }, []);
  return null;
}

export default function Train() {
  const { activePlan, startPlan, clearPlan, logSession, progress } = useAppState();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [sound, setSound] = useState(true);
  const [showDiagram, setShowDiagram] = useState(false);

  const onFinish = useCallback(
    (s: WorkoutSnapshot) => {
      if (!activePlan) return;
      const drillIds = activePlan.blocks.filter((_, i) => s.completed[i]).map((b) => b.drillId);
      const seconds = Math.round(s.trainedMs / 1000);
      if (seconds < 20) {
        setSummary(null);
        return;
      }
      const before = earnedBadges(progress);
      const tierBefore = currentTier(progress).index;
      const reps = s.reps.reduce((a, b) => a + b, 0);
      const log = logSession({ plan: activePlan, seconds, reps, drillIds });
      const after: ProgressState = { ...progress, sessions: [...progress.sessions, log] };
      const newBadges = [...earnedBadges(after)].filter((b) => !before.has(b));
      const tierAfter = currentTier(after).index;
      setSummary({ log, newBadges, tierUp: tierAfter > tierBefore ? TIERS[tierAfter].name : undefined });
    },
    [activePlan, logSession, progress],
  );

  const w = useWorkout(activePlan, onFinish);
  const { state } = w;

  if (!activePlan) {
    return (
      <Screen>
        <Header eyebrow="Train" title="No session loaded" subtitle="Generate a session in Quick Setup, pick a drill from the library, or start a no-equipment footwork blast right now." />
        <Button label="Build a session" icon="flash" onPress={() => router.navigate('/')} />
        <Button label="Browse drills" icon="library" variant="secondary" onPress={() => router.navigate('/drills')} />
        <Button
          label="5-min no-ball footwork blast"
          icon="walk"
          variant="ghost"
          onPress={() => startPlan(generateSession({ space: 'hallway', equipment: ['none'], minutes: 5 }))}
        />
      </Screen>
    );
  }

  const block = activePlan.blocks[state.blockIdx];
  const drill = DRILL_MAP[block.drillId];
  const nextBlock = activePlan.blocks[state.blockIdx + 1];
  const nextDrill = nextBlock ? DRILL_MAP[nextBlock.drillId] : undefined;
  const meta = PHASE_META[state.phase];
  const frac = state.durationMs ? state.remainingMs / state.durationMs : 0;
  const totalReps = state.reps.reduce((a, b) => a + b, 0);

  if (state.phase === 'done') {
    return (
      <Screen>
        <Header eyebrow="Full time" title={summary ? 'Session complete! 🎉' : 'Session ended'} subtitle={activePlan.title} />
        {summary ? (
          <>
            <View className="flex-row flex-wrap gap-2">
              <Card className="min-w-[30%] flex-1 items-center">
                <Text className="text-3xl font-black text-pitch">+{summary.log.xp}</Text>
                <Text className="text-xs text-ink-soft">XP earned</Text>
              </Card>
              <Card className="min-w-[30%] flex-1 items-center">
                <Text className="text-3xl font-black text-white">{formatSeconds(summary.log.seconds)}</Text>
                <Text className="text-xs text-ink-soft">trained</Text>
              </Card>
              <Card className="min-w-[30%] flex-1 items-center">
                <Text className="text-3xl font-black text-white">{summary.log.reps}</Text>
                <Text className="text-xs text-ink-soft">reps logged</Text>
              </Card>
            </View>
            {summary.tierUp && (
              <Card className="items-center gap-1 border-pitch">
                <Ionicons name="trophy" size={32} color={COLORS.amber} />
                <Text className="text-lg font-black text-white">Promoted to {summary.tierUp}!</Text>
                <Text className="text-xs text-ink-soft">New makeshift challenges unlocked in Progress.</Text>
              </Card>
            )}
            {summary.newBadges.map((id) => {
              const b = badgeById(id);
              return b ? (
                <Card key={id} className="flex-row items-center gap-3">
                  <Ionicons name={b.icon as never} size={26} color={COLORS.amber} />
                  <View className="flex-1">
                    <Text className="font-bold text-white">Badge unlocked: {b.name}</Text>
                    <Text className="text-xs text-ink-soft">{b.detail}</Text>
                  </View>
                </Card>
              ) : null;
            })}
          </>
        ) : (
          <Text className="text-sm text-ink-soft">Less than 20 seconds trained, so nothing was logged. Give it another go!</Text>
        )}
        <Button label="View progress" icon="trophy" onPress={() => router.navigate('/progress')} />
        <Button
          label="Run it again"
          icon="refresh"
          variant="secondary"
          onPress={() => {
            setSummary(null);
            w.restart();
          }}
        />
        <Button
          label="New session"
          icon="flash"
          variant="ghost"
          onPress={() => {
            setSummary(null);
            clearPlan();
            router.navigate('/');
          }}
        />
      </Screen>
    );
  }

  const size = 240;
  const r = 104;
  const circ = 2 * Math.PI * r;

  return (
    <Screen>
      {state.running && <KeepAwake />}
      <View className="flex-row items-start justify-between">
        <View className="flex-1">
          <Text className="text-xs font-bold uppercase tracking-widest text-pitch">
            Drill {state.blockIdx + 1} of {activePlan.blocks.length} · Set {Math.min(state.setIdx + 1, block.sets)} of {block.sets}
          </Text>
          <Text className="text-2xl font-black text-white">{drill.name}</Text>
          <View className="mt-1 flex-row gap-1.5">
            <DifficultyBadge level={drill.difficulty} />
            <Pill label={`${formatSeconds(planSeconds(activePlan))} plan`} icon="time-outline" />
          </View>
        </View>
        {Platform.OS === 'web' && (
          <Pressable
            accessibilityLabel={sound ? 'Mute beeps' : 'Unmute beeps'}
            onPress={() => {
              setSoundEnabled(!sound);
              setSound(!sound);
            }}
            className="rounded-full border border-ink-line p-2"
          >
            <Ionicons name={sound ? 'volume-high' : 'volume-mute'} size={18} color={COLORS.soft} />
          </Pressable>
        )}
      </View>

      {/* Big countdown ring */}
      <View className="items-center">
        <View style={{ width: size, height: size }}>
          <Svg width={size} height={size}>
            <Circle cx={size / 2} cy={size / 2} r={r} stroke={COLORS.line} strokeWidth={14} fill="none" />
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={meta.color}
              strokeWidth={14}
              fill="none"
              strokeLinecap="round"
              strokeDasharray={`${circ} ${circ}`}
              strokeDashoffset={circ * (1 - frac)}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          </Svg>
          <View className="absolute inset-0 items-center justify-center">
            <Text className="text-sm font-black tracking-[4px]" style={{ color: meta.color }}>
              {meta.label}
            </Text>
            <Text className="text-6xl font-black text-white" style={{ fontVariant: ['tabular-nums'] }}>
              {formatSeconds(Math.ceil(state.remainingMs / 1000))}
            </Text>
            {state.phase === 'transition' && nextDrill ? (
              <Text className="px-6 text-center text-xs text-slate-300">{nextDrill.name}</Text>
            ) : (
              <Text className="text-xs text-ink-soft">
                {block.workSeconds}s work · {block.restSeconds}s rest
              </Text>
            )}
          </View>
        </View>
      </View>

      {/* Controls */}
      <View className="flex-row gap-2">
        <Button
          className="flex-1"
          label={state.running ? 'Pause' : state.phase === 'ready' ? 'Start' : 'Resume'}
          icon={state.running ? 'pause' : 'play'}
          onPress={() => {
            unlockAudio();
            if (state.running) w.pause();
            else w.start();
          }}
        />
        <Button label={state.phase === 'rest' || state.phase === 'transition' ? 'Skip rest' : 'Skip'} icon="play-skip-forward" variant="secondary" onPress={w.skipPhase} />
      </View>

      {/* Rep counter */}
      <Card className="gap-3">
        <View className="flex-row items-center justify-between">
          <Text className="text-sm font-bold text-white">Rep counter</Text>
          <Text className="text-xs text-ink-soft">Session total: {totalReps}</Text>
        </View>
        <View className="flex-row items-center gap-3">
          <Pressable
            accessibilityLabel="Remove one rep"
            onPress={() => w.addRep(-1)}
            className="h-14 w-14 items-center justify-center rounded-2xl border border-ink-line active:opacity-70"
          >
            <Ionicons name="remove" size={24} color={COLORS.soft} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Log one ${drill.repLabel}`}
            disabled={state.phase === 'ready'}
            onPress={() => {
              unlockAudio();
              w.addRep(1);
            }}
            className={`h-24 flex-1 items-center justify-center rounded-2xl bg-pitch active:scale-95 ${state.phase === 'ready' ? 'opacity-40' : ''}`}
          >
            <Text className="text-4xl font-black text-ink">{state.reps[state.blockIdx] ?? 0}</Text>
            <Text className="text-xs font-bold uppercase text-ink">tap to log {drill.repLabel}</Text>
          </Pressable>
        </View>
      </Card>

      {/* Coaching for the current drill */}
      <Card className="gap-2">
        <View className="flex-row items-center justify-between">
          <Text className="text-sm font-bold text-white">Coaching cues</Text>
          <Pressable onPress={() => setShowDiagram((v) => !v)} className="flex-row items-center gap-1">
            <Ionicons name="map-outline" size={14} color={COLORS.pitch} />
            <Text className="text-xs font-semibold text-pitch">{showDiagram ? 'Hide' : 'Show'} diagram</Text>
          </Pressable>
        </View>
        {showDiagram && <PitchDiagram diagram={drill.diagram} />}
        <View className="flex-row items-start gap-1.5">
          <Ionicons name="bulb-outline" size={14} color={COLORS.amber} />
          <Text className="flex-1 text-xs text-slate-300">{drill.substitutionTip}</Text>
        </View>
        {drill.cues.map((c, i) => (
          <Text key={i} className="text-sm leading-5 text-slate-200">
            {i + 1}. {c}
          </Text>
        ))}
      </Card>

      {/* Session queue */}
      <Card className="gap-2">
        <Text className="text-sm font-bold text-white">Session</Text>
        {activePlan.blocks.map((b, i) => {
          const d = DRILL_MAP[b.drillId];
          const status = i < state.blockIdx ? (state.completed[i] ? 'done' : 'skipped') : i === state.blockIdx ? 'now' : 'next';
          return (
            <View key={`${b.drillId}-${i}`} className={`flex-row items-center gap-2 rounded-lg p-2 ${status === 'now' ? 'bg-pitch/15' : ''}`}>
              <Ionicons
                name={status === 'done' ? 'checkmark-circle' : status === 'skipped' ? 'remove-circle-outline' : status === 'now' ? 'radio-button-on' : 'ellipse-outline'}
                size={18}
                color={status === 'done' || status === 'now' ? COLORS.pitch : COLORS.soft}
              />
              <Text className={`flex-1 text-sm ${status === 'now' ? 'font-bold text-white' : 'text-slate-300'}`}>{d.name}</Text>
              <Text className="text-xs text-ink-soft">
                {b.sets}×{b.workSeconds}s
              </Text>
            </View>
          );
        })}
        <View className="mt-1 flex-row gap-2">
          <Button className="flex-1" label={nextDrill ? 'Next drill' : 'Finish'} icon="play-forward" variant="secondary" onPress={w.nextDrill} />
          <Button className="flex-1" label="End session" icon="stop" variant="danger" onPress={w.finishEarly} />
        </View>
      </Card>
    </Screen>
  );
}
