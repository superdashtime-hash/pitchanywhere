import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { FadeIn, Pop, Pulse } from '@/components/anim';
import { TabHeader } from '@/components/AccountButton';
import { CastButton } from '@/components/cast/CastButton';
import { TouchMap } from '@/components/camera/TouchMap';
import { CameraSettingsSheet } from '@/components/camera/CameraSettings';
import { WorkoutCamera } from '@/components/camera/WorkoutCamera';
import { Ionicons } from '@/components/Icon';
import { PitchDiagram } from '@/components/PitchDiagram';
import { Button, Card, DifficultyBadge, Header, Pill, Screen, formatSeconds, type IconName } from '@/components/ui';
import { useSaveQuestion } from '@/components/video/SaveQuestion';
import { VideoCard } from '@/components/video/VideoCard';
import { COLORS, skillMeta } from '@/constants/options';
import { CAMERA_MAP, ISSUE_ADVICE } from '@/data/cameraExercises';
import { DRILL_MAP } from '@/data/drills';
import { TIERS } from '@/data/skillTree';
import { useAppState } from '@/hooks/useAppState';
import { takeCameraStart, useStartWorkout } from '@/hooks/useStartWorkout';
import { useCastView } from '@/hooks/useCast';
import { useVideoConsent } from '@/hooks/useVideoConsent';
import { useWorkout, type Phase, type WorkoutSnapshot } from '@/hooks/useWorkout';
import { workoutView } from '@/lib/cast/workout';
import { paced, readPace } from '@/lib/customize';
import { unlockAudio } from '@/lib/feedback';
import { enterFullscreen } from '@/lib/fullscreen';
import type { AnalyzerSummary, FrameResult } from '@/lib/pose/analyzers';
import { combineSets, followsBall, trackingFor } from '@/lib/pose/workout';
import { badgeById, currentTier, earnedBadges, localDate } from '@/lib/progress';
import { uid } from '@/lib/random';
import { generateSession, planSeconds, setupTip } from '@/lib/sessionGenerator';
import type { Challenge, ProgressState, SessionLog, SkillId } from '@/lib/types';
import { say, stopVoice } from '@/lib/voice';

const phaseMeta = (phase: Phase): { label: string; color: string } => ({
  ready: { label: 'READY', color: COLORS.soft },
  prep: { label: 'GET SET', color: COLORS.amber },
  work: { label: 'WORK', color: COLORS.pitch },
  rest: { label: 'REST', color: COLORS.sky },
  transition: { label: 'NEXT UP', color: COLORS.amber },
  done: { label: 'DONE', color: COLORS.pitch },
})[phase];

const CHALLENGE_ORDER: Challenge[] = ['easy', 'balanced', 'hard'];

interface Summary {
  log: SessionLog;
  newBadges: string[];
  tierUp?: string;
  skills: SkillId[];
  /** Camera form per drill, when the camera was on. */
  forms: { drillId: string; result: AnalyzerSummary }[];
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
      activated.then((ok) => (ok ? deactivateKeepAwake(WAKE_TAG) : undefined)).catch(() => {});
    };
  }, []);
  return null;
}

export default function Train() {
  const { profiles } = useAppState();
  // Someone else playing starts every page over.
  return <TrainPage key={profiles.active} />;
}

function TrainPage() {
  const { activePlan: loaded, clearPlan, logSession, logFormCheck, trainer, progress, settings, setSettings, setup, setSetup } = useAppState();
  const pace = readPace(settings.pace);
  const activePlan = useMemo(() => loaded && paced(loaded, pace.rest), [loaded, pace.rest]);
  const startWorkout = useStartWorkout();
  const consent = useVideoConsent();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [rated, setRated] = useState<string | null>(null);
  const [showDiagram, setShowDiagram] = useState(false);

  const [camera, setCamera] = useState(false);
  const [cameraOptions, setCameraOptions] = useState(false);
  const [onCamera, setOnCamera] = useState<{ key: string; frame: FrameResult } | null>(null);
  const cameraSession = useRef(0);
  const cameraSets = useRef(new Map<string, { blockIdx: number; summary: AnalyzerSummary }>());
  useEffect(() => cameraSets.current.clear(), [activePlan]);
  const { ask, sheet } = useSaveQuestion();
  /** The videos of this workout, once the camera was used in it. */
  const [film, setFilm] = useState<string | null>(null);
  useEffect(() => setFilm(null), [activePlan]);

  const onFinish = useCallback(
    (s: WorkoutSnapshot) => {
      setCamera(false);
      const sets = [...cameraSets.current.values()];
      cameraSets.current.clear();
      if (!activePlan) return;
      const drillIds = activePlan.blocks.filter((_, i) => s.completed[i]).map((b) => b.drillId);
      const seconds = Math.round(s.trainedMs / 1000);
      setRated(null);
      if (seconds < 20) {
        setSummary(null);
        return;
      }
      const before = earnedBadges(progress);
      const tierBefore = currentTier(progress).index;
      const reps = s.reps.reduce((a, b) => a + b, 0);
      const ball = combineSets(sets.map((x) => x.summary)).ball;
      const log = logSession({ plan: activePlan, seconds, reps, drillIds, ball });
      const after: ProgressState = { ...progress, sessions: [...progress.sessions, log] };
      const newBadges = [...earnedBadges(after)].filter((b) => !before.has(b));
      const tierAfter = currentTier(after).index;
      const forms = activePlan.blocks.flatMap((b, i) => {
        const { kind, countsReps } = trackingFor(b.drillId);
        const result = combineSets(sets.filter((x) => x.blockIdx === i).map((x) => x.summary));
        if (!CAMERA_MAP[kind] || result.trackedMs < 5000 || (result.reps === 0 && result.score === 0)) return [];
        // The same movement as a camera form check, so it counts as one.
        if (countsReps) {
          const day = trainer.regimen?.days.find((d) => d.id === activePlan.regimenDayId);
          logFormCheck({
            id: uid('form'),
            exerciseId: kind,
            date: localDate(),
            finishedAt: Date.now(),
            seconds: Math.round(result.trackedMs / 1000),
            reps: result.reps,
            score: result.score,
            issues: result.issues,
            regimenDayId: day?.cameraExerciseId === kind ? day.id : undefined,
          });
        }
        return [{ drillId: b.drillId, result }];
      });
      const skills = [...new Set(drillIds.flatMap((id) => DRILL_MAP[id]?.skills ?? []))];
      setSummary({ log, newBadges, skills, forms, tierUp: tierAfter > tierBefore ? TIERS[tierAfter].name : undefined });
      say(`Session complete. Plus ${log.xp} X P. Great work!`);
    },
    [activePlan, logSession, logFormCheck, trainer.regimen, progress],
  );

  const w = useWorkout(activePlan, onFinish, pace);
  const { state } = w;

  const block = activePlan?.blocks[state.blockIdx];
  const drill = block ? DRILL_MAP[block.drillId] : undefined;
  const nextBlock = activePlan?.blocks[state.blockIdx + 1];
  const nextDrill = nextBlock ? DRILL_MAP[nextBlock.drillId] : undefined;
  const cueIdx = drill ? state.setIdx % drill.cues.length : 0;
  const focusCue = drill?.cues[cueIdx] ?? '';

  // Voice coach: speak once per phase change.
  useEffect(() => {
    if (!drill) return;
    if (state.phase === 'prep') say(`Get set for ${drill.name}. ${drill.cues[0]}`);
    else if (state.phase === 'work') say(state.setIdx === 0 ? `Go! ${focusCue}` : `Set ${state.setIdx + 1}. ${focusCue}`);
    else if (state.phase === 'rest') say(`Rest. Next focus: ${drill.cues[(state.setIdx + 1) % drill.cues.length]}`);
    else if (state.phase === 'transition' && nextDrill) say(`Nice work. Next up, ${nextDrill.name}.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase, state.blockIdx, state.setIdx]);

  useEffect(() => stopVoice, []);

  const openCamera = () => {
    // Hold the timer while the camera starts; it carries on by itself.
    if (state.running) w.pause();
    ask(() => {
      unlockAudio();
      enterFullscreen();
      if (!settings.camera) setSettings({ camera: true });
      cameraSession.current += 1;
      setFilm((was) => was ?? uid('film'));
      setOnCamera(null);
      setCamera(true);
    });
  };
  const open = useRef(openCamera);
  open.current = openCamera;
  // Started from another screen: straight into camera mode.
  useFocusEffect(
    useCallback(() => {
      if (activePlan && takeCameraStart()) open.current();
    }, [activePlan]),
  );

  useCastView(
    activePlan ? workoutView(activePlan, state, camera ? onCamera : null, summary?.log ?? null) : null,
    2,
    // Looking something up during a workout shouldn't take it off the TV.
    state.phase !== 'ready' && state.phase !== 'done',
  );

  const voiceToggle = (
    <View className="flex-row gap-2">
      <CastButton />
      <IconToggle
        on={settings.voice}
        icon={settings.voice ? 'mic' : 'mic-off'}
        label={settings.voice ? 'Voice coach on' : 'Voice coach off'}
        onPress={() => {
          unlockAudio();
          setSettings({ voice: !settings.voice });
        }}
      />
      {Platform.OS === 'web' && (
        <IconToggle
          on={settings.sound}
          icon={settings.sound ? 'volume-high' : 'volume-mute'}
          label={settings.sound ? 'Mute beeps' : 'Unmute beeps'}
          onPress={() => setSettings({ sound: !settings.sound })}
        />
      )}
    </View>
  );

  if (!activePlan || !block || !drill) {
    return (
      <Screen>
        <TabHeader eyebrow="Train" title="No session loaded" subtitle="Generate a session in Quick Setup, pick a drill from the library, or start a no-equipment footwork blast right now." />
        <Button label="Build a session" icon="flash" onPress={() => router.navigate('/')} />
        <Button label="Browse drills" icon="library" variant="secondary" onPress={() => router.navigate('/drills')} />
        <Button
          label="5-min no-ball footwork blast"
          icon="walk"
          variant="ghost"
          onPress={() => startWorkout(generateSession({ space: 'hallway', equipment: ['none'], minutes: 5 }))}
        />
      </Screen>
    );
  }

  const meta = phaseMeta(state.phase);
  const frac = state.durationMs ? state.remainingMs / state.durationMs : 0;
  const totalReps = state.reps.reduce((a, b) => a + b, 0);
  const secsLeft = Math.ceil(state.remainingMs / 1000);

  if (state.phase === 'done') {
    const rate = (r: 'easy' | 'right' | 'hard') => {
      const idx = CHALLENGE_ORDER.indexOf(setup.challenge);
      const next = r === 'easy' ? CHALLENGE_ORDER[Math.min(2, idx + 1)] : r === 'hard' ? CHALLENGE_ORDER[Math.max(0, idx - 1)] : setup.challenge;
      setSetup({ ...setup, challenge: next });
      setRated(
        next === setup.challenge
          ? r === 'right'
            ? 'Perfect. We’ll keep it at this level.'
            : 'You’re already at the limit. Try different drills in the library.'
          : r === 'easy'
            ? 'Got it. Your next generated session will push you harder.'
            : 'Got it. Your next session will ease off a little.',
      );
    };
    return (
      <Screen>
        <Header eyebrow="Full time" title={summary ? 'Session complete! 🎉' : 'Session ended'} subtitle={activePlan.title} />
        {summary ? (
          <>
            <View className="flex-row flex-wrap gap-2">
              <FadeIn style={{ flex: 1, minWidth: '30%' }}>
                <Card className="items-center">
                  <Pop trigger={summary.log.id} amount={1.3}>
                    <Text className="text-3xl font-black text-pitch">+{summary.log.xp}</Text>
                  </Pop>
                  <Text className="text-xs text-ink-soft">XP earned</Text>
                </Card>
              </FadeIn>
              <FadeIn delay={80} style={{ flex: 1, minWidth: '30%' }}>
                <Card className="items-center">
                  <Text className="text-3xl font-black text-white">{formatSeconds(summary.log.seconds)}</Text>
                  <Text className="text-xs text-ink-soft">trained</Text>
                </Card>
              </FadeIn>
              <FadeIn delay={160} style={{ flex: 1, minWidth: '30%' }}>
                <Card className="items-center">
                  <Text className="text-3xl font-black text-white">{summary.log.reps}</Text>
                  <Text className="text-xs text-ink-soft">reps logged</Text>
                </Card>
              </FadeIn>
            </View>

            <Card className="gap-3">
              <Text className="text-base font-bold text-white">How did that feel?</Text>
              {rated ? (
                <FadeIn>
                  <View className="flex-row items-center gap-2">
                    <Ionicons name="checkmark-circle" size={20} color={COLORS.pitch} />
                    <Text className="flex-1 text-sm text-slate-200">{rated}</Text>
                  </View>
                </FadeIn>
              ) : (
                <View className="flex-row gap-2">
                  <RateBtn emoji="😴" label="Too easy" onPress={() => rate('easy')} />
                  <RateBtn emoji="👌" label="Just right" onPress={() => rate('right')} />
                  <RateBtn emoji="🥵" label="Too hard" onPress={() => rate('hard')} />
                </View>
              )}
            </Card>

            {film && <VideoCard group={film} />}

            {summary.forms.length > 0 && (
              <Card className="gap-3">
                <Text className="text-base font-bold text-white">Your form on camera</Text>
                {summary.forms.map(({ drillId, result }, i) => {
                  const advice = result.issues[0] ? ISSUE_ADVICE[result.issues[0].id] : undefined;
                  return (
                    <View key={`${drillId}-${i}`} className="flex-row items-start gap-3">
                      <Text className="w-16 text-2xl font-black" style={{ color: result.score >= 75 ? COLORS.pitch : result.score >= 45 ? COLORS.amber : COLORS.rose }}>
                        {result.score}%
                      </Text>
                      <View className="flex-1">
                        <Text className="text-sm font-bold text-white">{DRILL_MAP[drillId]?.name}</Text>
                        <Text className="text-xs leading-4 text-slate-300">{advice ? `${advice.title}. ${advice.advice}` : 'Clean technique. Go faster or longer next time.'}</Text>
                      </View>
                    </View>
                  );
                })}
              </Card>
            )}

            {summary.log.ball && (
              <Card className="gap-3">
                <Text className="text-base font-bold text-white">Your touches</Text>
                <TouchMap stats={summary.log.ball} />
              </Card>
            )}

            {summary.skills.length > 0 && (
              <Card className="gap-2">
                <Text className="text-sm font-bold text-white">Skills you trained</Text>
                <View className="flex-row flex-wrap gap-1.5">
                  {summary.skills.map((sk) => {
                    const m = skillMeta(sk);
                    return <Pill key={sk} label={m.label} color={COLORS.sky} icon={m.icon as IconName} />;
                  })}
                </View>
              </Card>
            )}
            {summary.tierUp && (
              <FadeIn delay={200}>
                <Card className="items-center gap-1 border-pitch">
                  <Pop trigger={summary.tierUp} amount={1.5}>
                    <Ionicons name="trophy" size={36} color={COLORS.amber} />
                  </Pop>
                  <Text className="text-lg font-black text-white">Promoted to {summary.tierUp}!</Text>
                  <Text className="text-xs text-ink-soft">New makeshift challenges unlocked in Progress.</Text>
                </Card>
              </FadeIn>
            )}
            {summary.newBadges.map((id, i) => {
              const b = badgeById(id);
              return b ? (
                <FadeIn key={id} delay={250 + i * 100}>
                  <Card className="flex-row items-center gap-3 border-amber/50">
                    <Pop trigger={id} amount={1.4}>
                      <Ionicons name={b.icon as IconName} size={26} color={COLORS.amber} />
                    </Pop>
                    <View className="flex-1">
                      <Text className="font-bold text-white">Badge unlocked: {b.name}</Text>
                      <Text className="text-xs text-ink-soft">{b.detail}</Text>
                    </View>
                  </Card>
                </FadeIn>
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
            setFilm(null);
            w.restart();
            if (settings.camera) openCamera();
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

  if (camera) {
    return (
      <WorkoutCamera
        w={w}
        plan={activePlan}
        session={cameraSession.current}
        film={film ?? 'workout'}
        onLive={setOnCamera}
        onNoCamera={() => setSettings({ camera: false })}
        onSummary={(blockIdx, key, result) => cameraSets.current.set(key, { blockIdx, summary: result })}
        onClose={() => setCamera(false)}
      />
    );
  }

  const counted = activePlan.blocks.filter((b) => trackingFor(b.drillId).countsReps).length;
  const size = 240;
  const r = 104;
  const circ = 2 * Math.PI * r;
  const urgent = (state.phase === 'work' || state.phase === 'prep') && state.running && secsLeft <= 3;

  return (
    <Screen>
      {sheet}
      {state.running && <KeepAwake />}
      <View className="flex-row items-start justify-between gap-2">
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
        {voiceToggle}
      </View>

      {/* Big countdown ring */}
      <View className="items-center">
        <Pulse active={urgent}>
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
                {formatSeconds(secsLeft)}
              </Text>
              {state.phase === 'transition' && nextDrill ? (
                <Text className="px-6 text-center text-xs text-slate-300">{nextDrill.name}</Text>
              ) : state.phase === 'prep' ? (
                <Text className="text-xs text-slate-300">Get into position</Text>
              ) : (
                <Text className="text-xs text-ink-soft">
                  {block.workSeconds}s work · {block.restSeconds}s rest
                </Text>
              )}
            </View>
          </View>
        </Pulse>
      </View>

      {/* One coaching cue per set: easier to learn than a whole list. */}
      {state.phase !== 'transition' && (
        <FadeIn key={`${state.blockIdx}-${state.setIdx}-${state.phase === 'prep' ? 'p' : 'w'}`}>
          <View className="flex-row items-start gap-3 rounded-2xl border border-pitch/40 bg-pitch/10 p-4">
            <Ionicons name="bulb" size={20} color={COLORS.amber} />
            <View className="flex-1 gap-0.5">
              <Text className="text-[11px] font-black uppercase tracking-widest text-pitch">
                {state.phase === 'ready' || state.phase === 'prep' ? 'Set up' : `Focus ${cueIdx + 1}/${drill.cues.length}`}
              </Text>
              <Text className="text-base font-semibold leading-6 text-white">
                {state.phase === 'ready' || state.phase === 'prep' ? setupTip(drill, block) : state.phase === 'rest' ? `Next: ${drill.cues[(state.setIdx + 1) % drill.cues.length]}` : focusCue}
              </Text>
            </View>
          </View>
        </FadeIn>
      )}
      {state.phase === 'transition' && nextDrill && (
        <FadeIn key={`t-${state.blockIdx}`}>
          <Card className="gap-2">
            <Text className="text-[11px] font-black uppercase tracking-widest text-amber">Coming up: set this up now</Text>
            <Text className="text-base font-bold text-white">{nextDrill.name}</Text>
            <PitchDiagram diagram={nextDrill.diagram} compact autoPlay />
            <Text className="text-xs text-slate-300">{setupTip(nextDrill, nextBlock)}</Text>
          </Card>
        </FadeIn>
      )}

      {/* Controls */}
      {state.phase === 'ready' && (
        <View className="gap-2">
          <Button label="Start" icon="videocam" onPress={openCamera} />
          <Text className="text-center text-xs leading-4 text-ink-soft">
            Prop your phone 2–3 m away, facing you. {counted > 0 ? `The camera counts your reps in ${counted} of ${activePlan.blocks.length} drill${activePlan.blocks.length === 1 ? '' : 's'}. ` : ''}{activePlan.blocks.some((b) => followsBall(trackingFor(b.drillId).kind)) ? 'It also follows the ball and maps your touches. ' : ''}{counted < activePlan.blocks.length ? 'Add other reps yourself during the rests. ' : ''}{consent?.answer === 'yes' ? 'Each set is saved as a video on this device, for 3D.' : 'Video is only saved if you say yes to that.'}
          </Text>
          <Button label="Camera settings" icon="settings-outline" variant="ghost" onPress={() => setCameraOptions(true)} />
          {cameraOptions && <CameraSettingsSheet onClose={() => setCameraOptions(false)} />}
        </View>
      )}
      <View className="flex-row flex-wrap gap-2">
        <Button
          className="min-w-32 flex-1"
          label={state.running ? 'Pause' : state.phase === 'ready' ? 'Start without camera' : 'Resume'}
          variant={state.phase === 'ready' ? 'ghost' : 'primary'}
          icon={state.running ? 'pause' : 'play'}
          onPress={() => {
            unlockAudio();
            if (state.running) w.pause();
            else {
              if (state.phase === 'ready' && settings.camera) setSettings({ camera: false });
              w.start();
            }
          }}
        />
        {state.phase !== 'ready' && <Button label="Camera" icon="videocam" variant="secondary" onPress={openCamera} />}
        {state.phase !== 'ready' && <Button label={state.phase === 'rest' || state.phase === 'transition' || state.phase === 'prep' ? 'Skip wait' : 'Skip'} icon="play-skip-forward" variant="secondary" onPress={w.skipPhase} />}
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
            disabled={state.phase === 'ready' || state.phase === 'prep'}
            onPress={() => {
              unlockAudio();
              w.addRep(1);
            }}
            className={`h-24 flex-1 items-center justify-center rounded-2xl bg-pitch active:opacity-90 ${state.phase === 'ready' || state.phase === 'prep' ? 'opacity-40' : ''}`}
          >
            <Pop trigger={state.reps[state.blockIdx] ?? 0}>
              <Text className="text-center text-4xl font-black text-ink">{state.reps[state.blockIdx] ?? 0}</Text>
            </Pop>
            <Text className="text-xs font-bold uppercase text-ink">tap to log {drill.repLabel}</Text>
          </Pressable>
        </View>
      </Card>

      {/* Full coaching for the current drill */}
      <Card className="gap-2">
        <View className="flex-row items-center justify-between">
          <Text className="text-sm font-bold text-white">All coaching cues</Text>
          <Pressable onPress={() => setShowDiagram((v) => !v)} className="flex-row items-center gap-1">
            <Ionicons name="map-outline" size={14} color={COLORS.pitch} />
            <Text className="text-xs font-semibold text-pitch">{showDiagram ? 'Hide' : 'Show'} diagram</Text>
          </Pressable>
        </View>
        {showDiagram && <PitchDiagram diagram={drill.diagram} />}
        {drill.cues.map((c, i) => (
          <Text key={i} className={`text-sm leading-5 ${i === cueIdx && state.phase === 'work' ? 'font-bold text-pitch' : 'text-slate-200'}`}>
            {i + 1}. {c}
          </Text>
        ))}
        <View className="mt-1 gap-1 rounded-xl bg-ink/60 p-2.5">
          <Text className="text-xs text-sky-300">
            <Text className="font-bold">Struggling? </Text>
            {drill.easier}
          </Text>
          <Text className="text-xs text-rose">
            <Text className="font-bold">Too easy? </Text>
            {drill.harder}
          </Text>
        </View>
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

function IconToggle({ on, icon, label, onPress }: { on: boolean; icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="switch"
      aria-checked={on}
      accessibilityLabel={label}
      onPress={onPress}
      className={`rounded-full border p-2 ${on ? 'border-pitch bg-pitch/15' : 'border-ink-line'}`}
    >
      <Ionicons name={icon} size={18} color={on ? COLORS.pitch : COLORS.soft} />
    </Pressable>
  );
}

function RateBtn({ emoji, label, onPress }: { emoji: string; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="flex-1 items-center gap-1 rounded-xl border border-ink-line bg-ink/60 py-3 active:opacity-70">
      <Text className="text-2xl">{emoji}</Text>
      <Text className="text-xs font-semibold text-slate-200">{label}</Text>
    </Pressable>
  );
}
