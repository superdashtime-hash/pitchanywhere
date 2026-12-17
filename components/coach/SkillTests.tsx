import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { CameraRun, type RunResult, type RunStep } from '@/components/camera/CameraRun';
import { TouchMap } from '@/components/camera/TouchMap';
import { Ionicons } from '@/components/Icon';
import { Button, Card, Header, ProgressBar } from '@/components/ui';
import { useSaveQuestion } from '@/components/video/SaveQuestion';
import { VideoCard } from '@/components/video/VideoCard';
import { COLORS } from '@/constants/options';
import { CAMERA_MAP } from '@/data/cameraExercises';
import { moveOfCheck } from '@/lib/form/moves';
import type { BallStats } from '@/lib/ball/touches';
import { cue, unlockAudio } from '@/lib/feedback';
import { enterFullscreen } from '@/lib/fullscreen';
import { testTracking } from '@/lib/pose/workout';
import { uid } from '@/lib/random';
import { TIMED_SECONDS, checkStyle, formTrends, testChanges, testStatus, weekLabel, type SkillTest } from '@/lib/improvement';
import type { FormCheckLog, Regimen, SkillTestResult } from '@/lib/types';

const READY_SECONDS = 3;
const MAX_VALUE = 9999;

function cameraStep(test: SkillTest): RunStep {
  return {
    ...testTracking(test.id),
    id: test.id,
    title: test.name,
    how: test.how,
    repLabel: test.id === 'fast-feet' ? 'taps, both feet' : test.unit,
    seconds: test.mode === 'timed' ? TIMED_SECONDS : null,
    untilDrop: test.mode === 'hold',
  };
}

/** The score the camera measured, or null when the player has to enter it. */
function cameraScore(test: SkillTest, r: RunResult): number | null {
  if (test.mode === 'hold') return Math.floor((r.summary.bestHoldMs ?? 0) / 1000);
  const { kind, countsReps } = testTracking(test.id);
  if (!countsReps) return null;
  if (kind === 'juggling') return (test.id === 'weak-juggles' ? r.summary.ball?.bestOneFoot : r.summary.ball?.bestStreak) ?? 0;
  // Fast feet counts right-foot landings only; the camera counts both feet.
  return test.id === 'fast-feet' ? Math.round(r.summary.reps / 2) : r.summary.reps;
}

/** Countdown for timed tests, stopwatch for holds. */
function TestClock({ mode, onHeld, onRunning }: { mode: 'timed' | 'hold'; onHeld: (seconds: number) => void; onRunning: (on: boolean) => void }) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [finished, setFinished] = useState(false);
  const lastSecond = useRef(-1);

  useEffect(() => {
    if (startedAt === null) return;
    const awake = activateKeepAwakeAsync('skill-test').then(
      () => true,
      () => false,
    );
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => {
      clearInterval(id);
      awake.then((ok) => (ok ? deactivateKeepAwake('skill-test') : undefined)).catch(() => {});
    };
  }, [startedAt]);

  const elapsed = startedAt === null ? 0 : Math.max(0, (now - startedAt) / 1000);
  const run = elapsed - READY_SECONDS;

  useEffect(() => {
    if (startedAt === null) return;
    const s = Math.floor(elapsed);
    if (s !== lastSecond.current) {
      lastSecond.current = s;
      if (s < READY_SECONDS) cue('tick');
      else if (s === READY_SECONDS) cue('go');
    }
    if (mode === 'timed' && run >= TIMED_SECONDS) {
      cue('done');
      setStartedAt(null);
      setFinished(true);
      onRunning(false);
    }
  }, [elapsed, run, mode, startedAt, onRunning]);

  const start = () => {
    unlockAudio();
    lastSecond.current = -1;
    const t = Date.now();
    setNow(t);
    setStartedAt(t);
    setFinished(false);
    onRunning(true);
  };
  const stop = () => {
    if (mode === 'hold' && run > 0) {
      onHeld(Math.floor(run));
      cue('done');
      setFinished(true);
    }
    setStartedAt(null);
    onRunning(false);
  };

  if (startedAt === null) {
    return (
      <View className="gap-2">
        {finished && <Text className="text-center text-sm font-bold text-pitch">{mode === 'timed' ? 'Time! How many did you get?' : 'Nice hold!'}</Text>}
        <Button label={finished ? 'Try again' : mode === 'timed' ? `Start ${TIMED_SECONDS}s timer` : 'Start stopwatch'} icon="timer" variant="secondary" onPress={start} />
      </View>
    );
  }
  const ready = run < 0;
  return (
    <View className="items-center gap-2">
      <Text className="text-xs font-bold uppercase tracking-widest text-ink-soft">{ready ? 'Get ready' : mode === 'timed' ? 'Go!' : 'Hold it'}</Text>
      <Text className="text-7xl font-black text-white" style={{ fontVariant: ['tabular-nums'] }}>
        {ready ? Math.ceil(-run) : mode === 'timed' ? Math.ceil(TIMED_SECONDS - run) : Math.floor(run)}
      </Text>
      <Button className="w-full" label={mode === 'hold' && !ready ? 'Stop' : 'Cancel'} icon="stop" variant="secondary" onPress={stop} />
    </View>
  );
}

function StepButton({ label, icon, onPress }: { label: string; icon: 'remove' | 'add'; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} className="h-14 w-14 items-center justify-center rounded-xl bg-ink-line active:opacity-80">
      <Ionicons name={icon} size={24} color={COLORS.white} />
    </Pressable>
  );
}

/** Walks through the tests one at a time. Any of them can be skipped. */
export function TestRunner({
  tests,
  previous,
  film,
  onDone,
  onCancel,
}: {
  tests: SkillTest[];
  /** Where its videos belong when it is part of something bigger. */
  film?: { group: string; groupTitle: string };
  previous: Map<string, number>;
  onDone: (scores: { testId: string; value: number }[]) => void;
  onCancel: () => void;
}) {
  const [step, setStep] = useState(0);
  const [scores, setScores] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [camera, setCamera] = useState(false);
  const [note, setNote] = useState<{ testId: string; text: string } | null>(null);
  const [touches, setTouches] = useState<{ testId: string; stats: BallStats } | null>(null);
  const { ask, sheet } = useSaveQuestion();
  const [own] = useState(() => ({ group: uid('film'), groupTitle: 'Skill tests' }));
  const videos = film ?? own;
  const test = tests[step];
  const text = scores[test.id] ?? '';
  const last = step === tests.length - 1;
  const before = previous.get(test.id);
  const set = (v: string) => setScores((s) => ({ ...s, [test.id]: v }));
  const nudge = (by: number) => set(String(Math.min(MAX_VALUE, Math.max(0, (Number(text) || 0) + by))));
  const next = (values: Record<string, string>) => {
    if (!last) return setStep(step + 1);
    onDone(tests.filter((t) => (values[t.id] ?? '') !== '').map((t) => ({ testId: t.id, value: Number(values[t.id]) })));
  };

  const onCamera = ([result]: RunResult[]) => {
    setCamera(false);
    const score = result ? cameraScore(test, result) : null;
    const ball = result?.summary.ball;
    setTouches(ball && ball.touches > 0 ? { testId: test.id, stats: ball } : null);
    if (result && score === null) setNote({ testId: test.id, text: 'The camera can’t judge this one, so enter your own score.' });
    else if (!score) setNote({ testId: test.id, text: 'The camera couldn’t measure that. Try again, or enter your own score.' });
    else {
      set(String(score));
      setNote({ testId: test.id, text: `The camera measured ${score} ${test.unit}. Change it if that’s not right.` });
    }
  };
  const tracked = test.mode === 'hold' || testTracking(test.id).countsReps;

  return (
    <>
      {camera && <CameraRun steps={[cameraStep(test)]} film={{ source: 'test', ...videos }} onDone={onCamera} onClose={() => setCamera(false)} />}
      <Header eyebrow={`Test ${step + 1} of ${tests.length}`} title={test.name} subtitle={test.how} />
      <ProgressBar value={step / tests.length} />
      {step === 0 && <Text className="text-xs text-ink-soft">Warm up for a few minutes first, and stop if anything hurts.</Text>}
      <Card className="gap-4">
        {!running && (
          <Button
            label={tracked ? 'Measure with camera' : 'Do it on camera'}
            icon="videocam"
            onPress={() =>
              ask(() => {
                unlockAudio();
                enterFullscreen();
                setCamera(true);
              })
            }
          />
        )}
        {sheet}
        {note?.testId === test.id && !running && <Text className="text-center text-xs text-pitch">{note.text}</Text>}
        {test.mode !== 'count' && <TestClock key={test.id} mode={test.mode} onHeld={(s) => set(String(s))} onRunning={setRunning} />}
        {!running && (
          <View className="gap-2">
            <Text className="text-center text-xs font-bold uppercase text-ink-soft">Your score ({test.unit})</Text>
            <View className="flex-row items-center gap-3">
              <StepButton label="One less" icon="remove" onPress={() => nudge(-1)} />
              <TextInput
                value={text}
                onChangeText={(v) => set(v.replace(/\D/g, '').slice(0, 4))}
                keyboardType="number-pad"
                placeholder="–"
                placeholderTextColor={COLORS.soft}
                accessibilityLabel={`${test.name} score in ${test.unit}`}
                className="min-w-0 flex-1 rounded-xl border border-ink-line bg-ink px-3 py-2 text-center text-4xl font-black text-white"
              />
              <StepButton label="One more" icon="add" onPress={() => nudge(1)} />
            </View>
            {before !== undefined && (
              <Text className="text-center text-xs text-ink-soft">
                Last time: {before} {test.unit}
              </Text>
            )}
          </View>
        )}
      </Card>
      {touches?.testId === test.id && !running && (
        <Card>
          <TouchMap stats={touches.stats} />
        </Card>
      )}
      {note?.testId === test.id && !running && <VideoCard group={videos.group} />}
      {!running && (
        <View className="gap-2">
          <Button label={last ? 'Save my scores' : 'Next'} icon={last ? 'checkmark' : undefined} disabled={text === ''} onPress={() => next(scores)} />
          <Button
            label="Skip this test"
            variant="ghost"
            onPress={() => {
              const rest = { ...scores, [test.id]: '' };
              setScores(rest);
              next(rest);
            }}
          />
          <Pressable accessibilityRole="button" onPress={step > 0 ? () => setStep(step - 1) : onCancel} className="items-center py-2">
            <Text className="text-sm text-ink-soft">{step > 0 ? 'Back' : 'Cancel'}</Text>
          </Pressable>
        </View>
      )}
    </>
  );
}

function ChangeRow({ name, start, latest, unit, best }: { name: string; start: number; latest: number | null; unit: string; best?: number }) {
  const diff = latest === null ? 0 : latest - start;
  return (
    <View className="flex-row items-center justify-between gap-2">
      <View className="flex-1">
        <Text className="text-sm font-semibold text-white">{name}</Text>
        <Text className="text-xs text-ink-soft">
          {latest === null ? `Starting score: ${start} ${unit}` : `${start} → ${latest} ${unit}${best !== undefined && best > latest ? ` · best ${best}` : ''}`}
        </Text>
      </View>
      {latest !== null && <Text className={`text-base font-black ${diff > 0 ? 'text-pitch' : 'text-ink-soft'}`}>{diff > 0 ? `+${diff}` : diff === 0 ? 'Same' : `−${-diff}`}</Text>}
    </View>
  );
}

/** What has improved in this program, and when the next tests are. */
export function ImprovementCard({ regimen, results, formChecks, onTest }: { regimen: Regimen; results?: SkillTestResult[]; formChecks?: FormCheckLog[]; onTest: () => void }) {
  const style = checkStyle(regimen.weeks);
  const status = testStatus(regimen, results);
  const changes = testChanges(regimen, results);
  const trends = style.cameraTrend ? formTrends(regimen, formChecks) : [];
  const lower = changes.some((c) => c.latest !== null && c.latest < c.start);
  return (
    <Card className={`gap-3 ${status.due ? 'border-amber' : ''}`}>
      <View className="gap-1">
        <Text className="text-base font-bold text-white">{style.title}</Text>
        <Text className="text-xs leading-4 text-ink-soft">{style.summary}</Text>
      </View>
      {changes.map((c) => (
        <ChangeRow key={c.test.id} name={c.test.name} start={c.start} latest={c.latest} unit={c.test.unit} best={c.best} />
      ))}
      {trends.map((t) => (
        <ChangeRow key={t.exerciseId} name={`Camera form: ${CAMERA_MAP[t.exerciseId]?.name ?? moveOfCheck(t.exerciseId)?.name ?? t.exerciseId}`} start={t.start} latest={t.latest} unit="%" />
      ))}
      {lower && <Text className="text-xs text-ink-soft">Scores go up and down from day to day. Look at the trend, not one test.</Text>}
      <Text className={`text-xs font-semibold ${status.due ? 'text-amber' : 'text-slate-300'}`}>
        {status.due
          ? status.first
            ? 'Do these now to set your starting scores.'
            : status.next === null
              ? 'Time for your final tests!'
              : 'Your next tests are ready.'
          : status.next === null
            ? 'Final tests done. Great work!'
            : `Next tests: ${weekLabel(status.next, regimen.weeks)}.`}
      </Text>
      <Button label={status.due ? (status.first ? 'Set my starting scores' : 'Take the tests') : 'Test again'} icon="stopwatch" variant={status.due ? 'primary' : 'secondary'} onPress={onTest} />
    </Card>
  );
}
