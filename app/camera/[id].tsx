import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FadeIn, Pop } from '@/components/anim';
import { PoseCoach } from '@/components/camera/PoseCoach';
import type { EmbedResultMessage } from '@/components/camera/types';
import { Ionicons } from '@/components/Icon';
import { Button, Card, Pill, Screen, type IconName } from '@/components/ui';
import { useSaveQuestion } from '@/components/video/SaveQuestion';
import { VideoCard } from '@/components/video/VideoCard';
import { COLORS, skillMeta } from '@/constants/options';
import { CAMERA_EXERCISES, CAMERA_MAP, ISSUE_ADVICE } from '@/data/cameraExercises';
import { DRILL_MAP } from '@/data/drills';
import { useAppState } from '@/hooks/useAppState';
import { useVideoConsent } from '@/hooks/useVideoConsent';
import { filmKind } from '@/lib/form/moves';
import { enterFullscreen } from '@/lib/fullscreen';
import type { AnalyzerSummary } from '@/lib/pose/analyzers';
import { formCheckXp, localDate } from '@/lib/progress';
import { uid } from '@/lib/random';
import type { FormCheckLog } from '@/lib/types';

/** Pre-render one page per camera exercise for the static web export. */
export function generateStaticParams(): { id: string }[] {
  return CAMERA_EXERCISES.map((e) => ({ id: e.id }));
}

type Stage = 'intro' | 'live' | 'result';

function scoreColor(score: number) {
  return score >= 75 ? COLORS.pitch : score >= 45 ? COLORS.amber : COLORS.rose;
}

export default function CameraCheck() {
  const { id, day } = useLocalSearchParams<{ id: string; day?: string }>();
  const exercise = CAMERA_MAP[id ?? ''];
  const { progress, logFormCheck } = useAppState();
  const [stage, setStage] = useState<Stage>('intro');
  const [result, setResult] = useState<FormCheckLog | null>(null);
  const [embed, setEmbed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const consent = useVideoConsent();
  const { ask, sheet } = useSaveQuestion();
  const [film, setFilm] = useState(() => uid('film'));

  // Embedded in the Android app's WebView (?embed=1): skip the intro and report back.
  // Read after mount so the static HTML matches the first client render.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (new URLSearchParams(window.location.search).get('embed') === '1') {
      setEmbed(true);
      setFilm((own) => new URLSearchParams(window.location.search).get('group') ?? own);
      setStage('live');
    }
  }, []);

  if (!exercise) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Form check' }} />
        <Text className="text-white">Unknown form check.</Text>
        <Button label="Back to Coach" onPress={() => router.replace('/coach')} />
      </Screen>
    );
  }

  const history = (progress.formChecks ?? []).filter((f) => f.exerciseId === exercise.id);
  const previous = history[history.length - 1];
  const best = history.reduce((m, f) => Math.max(m, f.score), 0);

  const onFinish = (summary: AnalyzerSummary, seconds: number) => {
    if (embed) {
      const msg: EmbedResultMessage = { type: 'pitchanywhere-form-check', exerciseId: exercise.id, summary, seconds };
      (window as unknown as { ReactNativeWebView?: { postMessage: (s: string) => void } }).ReactNativeWebView?.postMessage(JSON.stringify(msg));
      setStage('result');
      return;
    }
    const log: FormCheckLog = {
      id: uid('form'),
      exerciseId: exercise.id,
      date: localDate(),
      finishedAt: Date.now(),
      seconds,
      reps: summary.reps,
      score: summary.score,
      issues: summary.issues,
      regimenDayId: day || undefined,
    };
    // Only log attempts where we actually tracked the player for a while.
    if (summary.trackedMs >= 5000) logFormCheck(log);
    setResult(log);
    setStage('result');
  };

  const onCancel = () => {
    if (embed) {
      (window as unknown as { ReactNativeWebView?: { postMessage: (s: string) => void } }).ReactNativeWebView?.postMessage(JSON.stringify({ type: 'pitchanywhere-cancel' }));
      return;
    }
    setStage('intro');
  };

  const start = () =>
    ask(() => {
      enterFullscreen();
      setFilm(uid('film'));
      setAttempt((a) => a + 1);
      setStage('live');
    });

  const back = () => (router.canGoBack() ? router.back() : router.replace('/coach'));

  // The camera fills the whole screen: no header, no scrolling.
  if (stage === 'live') {
    return (
      <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-black">
        <Stack.Screen options={{ title: exercise.name, headerShown: false }} />
        <PoseCoach
          key={attempt}
          exercise={exercise}
          save={consent?.answer === 'yes' ? { source: 'check', title: exercise.name, kind: filmKind(exercise.id), group: film, groupTitle: exercise.name } : null}
          onFinish={onFinish}
          onCancel={onCancel}
        />
      </SafeAreaView>
    );
  }

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: exercise.name,
          headerShown: !embed,
          headerLeft: () => (
            <Pressable accessibilityLabel="Back" onPress={back} className="pr-3">
              <Ionicons name="chevron-back" size={24} color={COLORS.white} />
            </Pressable>
          ),
        }}
      />

      {stage === 'intro' && (
        <>
          <View className="gap-2">
            <Text className="text-xs font-bold uppercase tracking-widest text-pitch">Camera form check</Text>
            <Text className="text-3xl font-black text-white">{exercise.name}</Text>
            <Text className="text-sm leading-5 text-ink-soft">{exercise.summary}</Text>
            <View className="flex-row flex-wrap gap-1.5">
              <Pill label={`${exercise.seconds}s`} icon="timer-outline" color={COLORS.sky} />
              {exercise.skills.map((s) => (
                <Pill key={s} label={skillMeta(s).label} icon={skillMeta(s).icon as IconName} color={COLORS.sky} />
              ))}
              {history.length > 0 && <Pill label={`Best ${best}%`} icon="trophy-outline" color={COLORS.amber} />}
            </View>
          </View>

          <Card className="gap-2">
            <Text className="text-sm font-bold text-white">1 · Set up your phone</Text>
            {exercise.setup.map((s, i) => (
              <Row key={i} icon="phone-portrait-outline" text={s} />
            ))}
          </Card>
          <Card className="gap-2">
            <Text className="text-sm font-bold text-white">2 · What to do</Text>
            {exercise.howTo.map((s, i) => (
              <Row key={i} icon="footsteps-outline" text={s} />
            ))}
          </Card>
          <Card className="gap-2">
            <Text className="text-sm font-bold text-white">What the camera checks</Text>
            <Text className="text-sm leading-5 text-slate-200">{exercise.scoring}</Text>
            <Text className="text-xs text-ink-soft">🔒 Video is analysed on this device. {consent?.answer === 'yes' ? 'It’s saved here for 3D, until you delete it.' : 'It’s only saved if you say yes to that.'} The first run downloads the pose model (about 10 MB).</Text>
          </Card>
          <Button label="Start camera check" icon="videocam" onPress={start} />
          {sheet}
        </>
      )}

      {stage === 'result' && embed && (
        <Card className="items-center gap-2">
          <Ionicons name="checkmark-circle" size={36} color={COLORS.pitch} />
          <Text className="text-base font-bold text-white">Saved! Returning to the app…</Text>
        </Card>
      )}

      {stage === 'result' && !embed && result && (
        <>
          <FadeIn>
            <Card className="items-center gap-1">
              <Text className="text-xs font-bold uppercase tracking-widest text-ink-soft">Form score</Text>
              <Pop trigger={result.id} amount={1.3}>
                <Text className="text-6xl font-black" style={{ color: scoreColor(result.score) }}>
                  {result.score}%
                </Text>
              </Pop>
              <Text className="text-sm text-white">
                {result.reps} {exercise.repLabel} · {result.seconds}s
              </Text>
              {previous && previous.id !== result.id && (
                <Text className="text-xs" style={{ color: result.score >= previous.score ? COLORS.pitch : COLORS.amber }}>
                  {result.score >= previous.score ? '▲' : '▼'} {Math.abs(result.score - previous.score)} vs last time ({previous.score}%)
                </Text>
              )}
              {(progress.formChecks ?? []).some((f) => f.id === result.id) ? (
                <Text className="text-xs font-bold text-pitch">+{formCheckXp(result.score)} XP · saved to Progress</Text>
              ) : (
                <Text className="text-center text-xs text-amber">We couldn’t see you for long enough, so this wasn’t saved. Make sure your whole body is in frame.</Text>
              )}
            </Card>
          </FadeIn>

          <VideoCard group={film} />

          <Card className="gap-3">
            <Text className="text-base font-bold text-white">{result.issues.length ? 'Your pointers' : 'Coach says'}</Text>
            {result.issues.length === 0 && (
              <Text className="text-sm leading-5 text-slate-200">
                {result.score >= 75 ? 'Clean technique throughout. Next time, go faster or longer to raise the challenge.' : 'Not enough tracked movement to judge. Try again with your full body in view and good light.'}
              </Text>
            )}
            {result.issues.slice(0, 3).map((iss, i) => {
              const adv = ISSUE_ADVICE[iss.id];
              if (!adv) return null;
              const drill = adv.drillId ? DRILL_MAP[adv.drillId] : undefined;
              return (
                <FadeIn key={iss.id} delay={i * 90}>
                  <View className="gap-1 rounded-xl bg-ink/60 p-3">
                    <View className="flex-row items-center gap-2">
                      <Ionicons name="alert-circle" size={16} color={COLORS.amber} />
                      <Text className="flex-1 text-sm font-bold text-white">{adv.title}</Text>
                      <Text className="text-[11px] text-ink-soft">×{iss.count}</Text>
                    </View>
                    <Text className="text-sm leading-5 text-slate-200">{adv.advice}</Text>
                    {drill && (
                      <Pressable onPress={() => router.push({ pathname: '/drill/[id]', params: { id: drill.id } })}>
                        <Text className="text-xs font-semibold text-pitch">Fix it with: {drill.name} →</Text>
                      </Pressable>
                    )}
                  </View>
                </FadeIn>
              );
            })}
          </Card>

          <View className="flex-row gap-2">
            <Button
              className="flex-1"
              label="Try again"
              icon="refresh"
              variant="secondary"
              onPress={start}
            />
            <Button className="flex-1" label="Done" icon="checkmark" onPress={back} />
          </View>
        </>
      )}
    </Screen>
  );
}

function Row({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View className="flex-row items-start gap-2">
      <Ionicons name={icon} size={16} color={COLORS.pitch} />
      <Text className="flex-1 text-sm leading-5 text-slate-200">{text}</Text>
    </View>
  );
}
