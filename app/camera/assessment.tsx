import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { CameraRun, type RunResult, type RunStep } from '@/components/camera/CameraRun';
import { TestRunner } from '@/components/coach/SkillTests';
import { Ionicons } from '@/components/Icon';
import { Button, Card, Header, ProgressBar, Screen, SectionTitle } from '@/components/ui';
import { useSaveQuestion } from '@/components/video/SaveQuestion';
import { VideoCard } from '@/components/video/VideoCard';
import { COLORS } from '@/constants/options';
import { CAMERA_MAP, ISSUE_ADVICE } from '@/data/cameraExercises';
import { DRILL_MAP } from '@/data/drills';
import { useAppState } from '@/hooks/useAppState';
import { useStartWorkout } from '@/hooks/useStartWorkout';
import { ASSESSMENT_CHECKS, assessmentReports, ballSkillTests, overallChange, overallRating, rating, weakSkills, type AssessmentReport } from '@/lib/assessment';
import { unlockAudio } from '@/lib/feedback';
import { enterFullscreen } from '@/lib/fullscreen';
import { SKILL_TESTS } from '@/lib/improvement';
import { localDate } from '@/lib/progress';
import { uid } from '@/lib/random';
import { generateSession } from '@/lib/sessionGenerator';
import type { FormCheckLog, SkillScore } from '@/lib/types';

const STEPS: RunStep[] = ASSESSMENT_CHECKS.map(({ id, seconds }) => {
  const e = CAMERA_MAP[id];
  return { id, title: e.name, how: e.brief, kind: id, countsReps: id !== 'plank', repLabel: e.repLabel, seconds };
});

/** Nothing counted is not a score of zero, because the camera may have missed it. Poor form that was counted is. */
const scored = (r: RunResult) => r.summary.trackedMs >= 5000 && (r.summary.reps > 0 || r.summary.score > 0);

const scoreColor = (s: number) => (s >= 70 ? COLORS.pitch : s >= 50 ? COLORS.amber : COLORS.rose);

export default function FullAssessment() {
  const { ready, progress, logFormCheck, setup } = useAppState();
  const startWorkout = useStartWorkout();
  const [stage, setStage] = useState<'home' | 'camera' | 'skills'>('home');
  const [problem, setProblem] = useState(false);
  // Camera results wait here until the ball skills are in, because saved checks never change.
  const pending = useRef<FormCheckLog[]>([]);
  const { ask, sheet } = useSaveQuestion();
  /** The videos of the latest run on this page. */
  const [film, setFilm] = useState<string | null>(null);

  const save = (skills: SkillScore[]) => {
    const logs = pending.current;
    pending.current = [];
    logs.forEach((log, i) => logFormCheck(i === 0 && skills.length > 0 ? { ...log, skills } : log));
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  // Leaving during the ball skills must not lose the camera results.
  useEffect(() => () => saveRef.current([]), []);

  const tests = ballSkillTests(setup);
  const reports = assessmentReports(progress.formChecks);
  const last = reports[reports.length - 1];

  const begin = () =>
    ask(() => {
      unlockAudio();
      enterFullscreen();
      setProblem(false);
      setFilm(uid('film'));
      setStage('camera');
    });

  const onCameraDone = (results: RunResult[]) => {
    const assessmentId = uid('assess');
    pending.current = results
      .filter(scored)
      .map((r) => ({
        id: uid('form'),
        exerciseId: r.stepId,
        date: localDate(),
        finishedAt: Date.now(),
        seconds: r.seconds,
        reps: r.summary.reps,
        score: r.summary.score,
        issues: r.summary.issues,
        assessmentId,
      }));
    if (pending.current.length === 0) {
      setProblem(true);
      setStage('home');
    } else if (tests.length > 0) setStage('skills');
    else finish([]);
  };

  const finish = (skills: SkillScore[]) => {
    save(skills);
    setStage('home');
  };

  const options = {
    title: 'Full assessment',
    headerLeft: () => (
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/coach'))} className="pr-3">
        <Ionicons name="chevron-back" size={24} color={COLORS.white} />
      </Pressable>
    ),
  };

  if (stage === 'skills') {
    return (
      <Screen>
        <Stack.Screen options={options} />
        <TestRunner tests={tests} film={film ? { group: film, groupTitle: 'Full assessment' } : undefined} previous={new Map((last?.skills ?? []).map((s) => [s.testId, s.value]))} onDone={finish} onCancel={() => finish([])} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Stack.Screen options={options} />
      {stage === 'camera' && <CameraRun steps={STEPS} film={{ source: 'assessment', group: film ?? 'assessment', groupTitle: 'Full assessment' }} onDone={onCameraDone} onClose={() => setStage((s) => (s === 'camera' ? 'home' : s))} />}
      {sheet}
      {film && stage === 'home' && <VideoCard group={film} />}
      {problem && (
        <Card className="border-amber">
          <Text className="text-sm leading-5 text-white">The camera couldn’t score anything this time, so nothing was saved. Make sure your head and feet are in the picture and the light is good, then try again.</Text>
        </Card>
      )}
      {ready && last ? (
        <Report
          report={last}
          previous={reports[reports.length - 2]}
          onTrain={() => startWorkout(generateSession({ ...setup, focus: weakSkills(last) }))}
        />
      ) : (
        <Header eyebrow="Camera coach" title="Full form and skills assessment" subtitle="Your whole game in about 6 minutes, with a score for each part and the drills to fix what’s weak." />
      )}

      <Card className="gap-2">
        <Text className="text-sm font-bold text-white">What you’ll do</Text>
        {STEPS.map((s) => (
          <View key={s.id} className="flex-row items-center gap-2">
            <Ionicons name="videocam-outline" size={16} color={COLORS.pitch} />
            <Text className="flex-1 text-sm text-slate-200">{s.title}</Text>
            <Text className="text-xs text-ink-soft">{s.seconds}s</Text>
          </View>
        ))}
        {tests.map((t) => (
          <View key={t.id} className="flex-row items-center gap-2">
            <Ionicons name="football-outline" size={16} color={COLORS.pitch} />
            <Text className="flex-1 text-sm text-slate-200">{t.name}</Text>
            <Text className="text-xs text-ink-soft">you enter the score</Text>
          </View>
        ))}
      </Card>
      <Card className="gap-2">
        <Text className="text-sm font-bold text-white">Before you start</Text>
        <Text className="text-sm leading-5 text-slate-200">
          Warm up for a few minutes. Prop your phone at waist height, 2–3 m away, with your head and feet in the picture. You get 10 seconds between checks, and you can pause or skip any of them. Stop if anything hurts.
        </Text>
        <Text className="text-xs text-ink-soft">🔒 Video is analysed on this device and only saved, here, if you said yes to that. This is coaching feedback, not medical advice.</Text>
      </Card>
      <Button label={last ? 'Take it again' : 'Start the assessment'} icon="videocam" variant={last ? 'secondary' : 'primary'} onPress={begin} />
    </Screen>
  );
}

function Report({ report, previous, onTrain }: { report: AssessmentReport; previous?: AssessmentReport; onTrain: () => void }) {
  const fixes = report.checks.filter((c) => c.issues.length > 0).slice(0, 3);
  const best = report.checks[report.checks.length - 1];
  const diff = overallChange(report, previous);
  return (
    <>
      <Card className="items-center gap-1">
        <Text className="text-xs font-bold uppercase tracking-widest text-ink-soft">Overall · {report.date}</Text>
        <Text className="text-6xl font-black" style={{ color: scoreColor(report.overall) }}>
          {report.overall}%
        </Text>
        <Text className="text-base font-bold text-white">{overallRating(report)}</Text>
        {diff !== null && <Text className="text-xs text-ink-soft">{diff === 0 ? 'Same as last time' : `${diff > 0 ? '+' : '−'}${Math.abs(diff)} since ${previous!.date}`}</Text>}
        {report.checks.length > 1 && <Text className="text-center text-xs text-ink-soft">Strongest: {CAMERA_MAP[best.exerciseId].area}</Text>}
        {report.checks.length < ASSESSMENT_CHECKS.length && (
          <Text className="text-center text-xs text-amber">
            Based on {report.checks.length} of {ASSESSMENT_CHECKS.length} checks. The others were skipped, or the camera couldn’t count anything.
          </Text>
        )}
      </Card>

      <Card className="gap-3">
        <SectionTitle>Your scores</SectionTitle>
        {report.checks.map((c) => {
          const old = previous?.checks.find((x) => x.exerciseId === c.exerciseId);
          const d = old ? c.score - old.score : 0;
          return (
            <View key={c.id} className="gap-1">
              <View className="flex-row justify-between">
                <Text className="text-sm font-semibold text-white">{CAMERA_MAP[c.exerciseId].area}</Text>
                <Text className="text-sm font-bold" style={{ color: scoreColor(c.score) }}>
                  {c.score}%{d !== 0 ? ` (${d > 0 ? '+' : '−'}${Math.abs(d)})` : ''}
                </Text>
              </View>
              <ProgressBar value={c.score / 100} />
              <Text className="text-xs text-ink-soft">
                {rating(c.score)}
                {c.exerciseId === 'plank' ? '' : ` · ${c.reps} ${CAMERA_MAP[c.exerciseId].repLabel}`}
              </Text>
            </View>
          );
        })}
        {report.skills.map((s) => {
          const test = SKILL_TESTS.find((t) => t.id === s.testId);
          const old = previous?.skills.find((x) => x.testId === s.testId);
          return test ? (
            <View key={s.testId} className="flex-row justify-between">
              <Text className="text-sm font-semibold text-white">{test.name}</Text>
              <Text className="text-sm font-bold text-white">{old ? `${old.value} → ${s.value}` : s.value} {test.unit}</Text>
            </View>
          ) : null;
        })}
      </Card>

      {fixes.length > 0 && (
        <Card className="gap-3">
          <SectionTitle>Fix these first</SectionTitle>
          {fixes.map((c) => {
            const advice = ISSUE_ADVICE[c.issues[0].id];
            const drill = advice?.drillId ? DRILL_MAP[advice.drillId] : undefined;
            return advice ? (
              <View key={c.id} className="gap-1 rounded-xl bg-ink/60 p-3">
                <Text className="text-sm font-bold text-white">{advice.title}</Text>
                <Text className="text-sm leading-5 text-slate-200">{advice.advice}</Text>
                {drill && (
                  <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/drill/[id]', params: { id: drill.id } })}>
                    <Text className="text-xs font-semibold text-pitch">Fix it with: {drill.name} →</Text>
                  </Pressable>
                )}
              </View>
            ) : null;
          })}
        </Card>
      )}
      <Button
        label="Train my weak spots"
        icon="flash"
        onPress={onTrain}
      />
    </>
  );
}
