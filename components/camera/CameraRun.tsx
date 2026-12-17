import { useEffect, useRef, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';

import { Button, formatSeconds } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { startBallScan, useBallScanWanted } from '@/hooks/useBallScan';
import { useCameraSettings } from '@/hooks/useCameraSettings';
import { useCast, useCastView } from '@/hooks/useCast';
import { useVideoConsent } from '@/hooks/useVideoConsent';
import { ballStats } from '@/lib/cast/ball';
import { cue as beep } from '@/lib/feedback';
import { filmKind } from '@/lib/form/moves';
import type { AnalyzerSummary, FrameResult } from '@/lib/pose/analyzers';
import { followsBall, type Tracking } from '@/lib/pose/workout';
import type { Take } from '@/lib/video/library';
import { say } from '@/lib/voice';

import { CameraSettingsButton } from './CameraSettings';
import { LiveCamera } from './LiveCamera';
import { BallSeenLine, BarButton, CameraError, CameraLoading, CameraModal, CueBar, FullscreenButton, SeenLine, Tile, TouchStrip, WALK_BACK_MS } from './parts';
import type { BallStatus } from './types';

export interface RunStep extends Tracking {
  id: string;
  title: string;
  how: string;
  repLabel: string;
  /** null = no time limit, the player taps Done. */
  seconds: number | null;
  /** Stop by itself when a hold (balance, plank) ends. */
  untilDrop?: boolean;
  /** Stop by itself at this many reps. */
  goal?: number;
  /** The goal is juggles in a row. */
  inARow?: boolean;
}

export interface RunResult {
  stepId: string;
  summary: AnalyzerSummary;
  seconds: number;
}

const NOTHING: AnalyzerSummary = { reps: 0, score: 0, trackedMs: 0, issues: [] };

/** One or more timed camera exercises in a row: get set, go, next. Used by skill tests, challenges and the full assessment. */
export function CameraRun({ steps, film, onDone, onClose }: { steps: RunStep[]; /** How to name the videos, if the player agreed to saving them. */ film: Pick<Take, 'source' | 'group' | 'groupTitle'>; onDone: (results: RunResult[]) => void; onClose: () => void }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [seen, setSeen] = useState(false);
  const [ball, setBall] = useState<BallStatus>('off');
  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<'get-set' | 'live'>('get-set');
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [live, setLive] = useState<{ key: string; frame: FrameResult } | null>(null);
  const { height } = useWindowDimensions();
  const { camera: tv } = useCast();
  const saves = useVideoConsent()?.answer === 'yes';

  // The clock runs outside React so finishing a step happens exactly once.
  const clock = useRef({ elapsed: 0, last: 0 });
  const summary = useRef<{ key: string; value: AnalyzerSummary }>({ key: '', value: NOTHING });
  const results = useRef<RunResult[]>([]);
  const finished = useRef(false);
  const lastFix = useRef('');

  const step = steps[idx];
  const key = `${idx}-${step.id}`;
  const scanning = useBallScanWanted();
  const { ballScan } = useCameraSettings();
  const running = status === 'ready' && !paused && !adjusting && !scanning;

  const restartClock = () => {
    clock.current = { elapsed: 0, last: Date.now() };
    setElapsed(0);
  };

  const finishStep = (skipped = false) => {
    if (finished.current) return;
    beep('done');
    if (!skipped) {
      const value = summary.current.key === key ? summary.current.value : NOTHING;
      results.current.push({ stepId: step.id, summary: value, seconds: Math.round(clock.current.elapsed / 1000) });
    }
    if (idx === steps.length - 1) {
      finished.current = true;
      onDone(results.current);
      return;
    }
    const next = steps[idx + 1];
    say(`Next: ${next.title}. ${next.how}`);
    setIdx(idx + 1);
    setPhase('get-set');
    restartClock();
  };

  const tick = useRef(() => {});
  tick.current = () => {
    const c = clock.current;
    const now = Date.now();
    const before = c.elapsed;
    c.elapsed += now - c.last;
    c.last = now;
    setElapsed(c.elapsed);
    const total = phase === 'get-set' ? WALK_BACK_MS : step.seconds === null ? Infinity : step.seconds * 1000;
    const left = Math.ceil((total - c.elapsed) / 1000);
    if (left < Math.ceil((total - before) / 1000) && left >= 1 && left <= 3) beep('tick');
    if (c.elapsed < total) return;
    if (phase === 'get-set') {
      beep('go');
      say('Go!');
      setPhase('live');
      restartClock();
    } else finishStep();
  };

  useEffect(() => {
    if (!running) return;
    clock.current.last = Date.now();
    const id = setInterval(() => tick.current(), 100);
    return () => clearInterval(id);
  }, [running]);

  const isLive = phase === 'live';
  const frame = isLive && live?.key === key ? live.frame : null;
  const holds = step.kind === 'plank' || step.kind === 'single-leg-balance';
  const shown = step.seconds === null ? Math.floor(elapsed / 1000) : Math.max(0, Math.ceil(step.seconds - elapsed / 1000));
  const score =
    step.kind === 'juggling'
      ? { value: frame?.ball?.streak ?? 0, label: step.goal ? `in a row · goal ${step.goal}` : 'in a row' }
      : step.kind === 'touches'
        ? { value: frame?.ball?.touches ?? 0, label: 'touches' }
        : step.countsReps
          ? { value: frame?.reps ?? 0, label: step.goal ? `of ${step.goal} ${step.repLabel}` : step.repLabel }
          : holds
            ? { value: `${Math.floor((frame?.holdMs ?? 0) / 1000)}s`, label: 'hold' }
            : null;

  const toFix = frame?.cue && frame.cue.kind !== 'good' ? frame.cue.text : undefined;
  const total = isLive ? (step.seconds ?? 0) * 1000 : WALK_BACK_MS;
  useCastView(
    status === 'ready'
      ? {
          kind: 'live',
          title: step.title,
          eyebrow: steps.length > 1 ? `${idx + 1} of ${steps.length}` : undefined,
          phase: isLive ? 'GO' : 'GET SET',
          tone: isLive ? 'go' : 'wait',
          clock: isLive && step.seconds === null ? { ms: elapsed, running, up: true } : { ms: Math.max(0, total - elapsed), running, total },
          big: isLive && score ? { value: String(score.value), label: score.label } : undefined,
          stats: ballStats(frame?.ball, step.kind === 'juggling'),
          cue: { text: toFix ?? step.how, fix: Boolean(toFix) },
        }
      : null,
    3,
  );

  if (status === 'error') {
    return (
      <CameraModal onClose={onClose}>
        <CameraError message={error} onBack={onClose} />
      </CameraModal>
    );
  }

  const onFrame = (f: FrameResult, value: AnalyzerSummary, k: string) => {
    if (k !== key || phase !== 'live') return;
    summary.current = { key: k, value };
    setLive({ key: k, frame: f });
    const fix = f.cue?.kind === 'fix' ? f.cue : null;
    if (fix && fix.id !== lastFix.current) say(fix.text);
    lastFix.current = fix?.id ?? '';
    if (step.goal && (step.inARow ? (value.ball?.bestStreak ?? 0) : value.reps) >= step.goal) finishStep();
    else if (step.untilDrop && (value.bestHoldMs ?? 0) >= 2000 && f.holdMs === 0) finishStep();
  };

  return (
    <CameraModal onClose={onClose}>
      <View className="flex-1 overflow-hidden">
        <LiveCamera
          kind={step.kind}
          setKey={key}
          active={isLive && running}
          save={saves ? { ...film, title: step.title, kind: filmKind(step.kind) } : null}
          onStatus={(s, message) => {
            setStatus(s);
            if (s === 'error') setError(message ?? 'The camera couldn’t start.');
            else {
              // Also after switching cameras: a score from two cameras wouldn't be fair, so this one starts over.
              setPhase('get-set');
              setLive(null);
              summary.current = { key: '', value: NOTHING };
              restartClock();
              say(`${step.title}. ${step.how}`);
            }
          }}
          onReps={() => {
            if (step.countsReps) beep('rep');
          }}
          onSeen={setSeen}
          onBall={setBall}
          onFrame={onFrame}
          tv={tv}
        />
        {scanning ? null : status === 'loading' ? (
          <CameraLoading />
        ) : isLive ? (
          <View pointerEvents="none" className="absolute inset-x-3 top-3 gap-2">
            <View className="flex-row items-start justify-between">
              {score ? <Tile value={score.value} label={score.label} /> : <View />}
              <Tile value={formatSeconds(shown)} label={step.seconds === null ? 'time' : 'left'} color={step.seconds !== null && shown <= 3 ? COLORS.amber : COLORS.white} />
            </View>
            <CueBar title={step.title} cue={frame?.cue} fallback={step.how} />
            {followsBall(step.kind) && frame?.ball && <TouchStrip ball={frame.ball} juggling={step.kind === 'juggling'} />}
          </View>
        ) : (
          <View pointerEvents="none" className="absolute inset-0 items-center justify-center gap-2 bg-ink/50 px-5">
            <Text className="text-lg font-black tracking-[4px] text-amber">{steps.length > 1 ? `${idx + 1} OF ${steps.length} · GET SET` : 'GET SET'}</Text>
            <Text className={`${height >= 500 ? 'text-9xl' : 'text-6xl'} font-black text-white`} style={{ fontVariant: ['tabular-nums'] }}>
              {Math.max(0, Math.ceil((WALK_BACK_MS - elapsed) / 1000))}
            </Text>
            <Text className="text-center text-3xl font-black text-white">{step.title}</Text>
            <Text className="text-center text-lg text-slate-200">{step.how}</Text>
            <SeenLine seen={seen} />
            <BallSeenLine ball={ball} />
          </View>
        )}
        {status === 'ready' && !scanning && !isLive && followsBall(step.kind) && !ballScan && (
          <View pointerEvents="box-none" className="absolute inset-x-3 bottom-20 items-center">
            <Button label="Scan your ball for better tracking" icon="scan" variant="secondary" onPress={startBallScan} />
          </View>
        )}
        {status === 'ready' && !scanning && <CameraSettingsButton onOpen={() => setAdjusting(true)} onClose={() => setAdjusting(false)} />}
      </View>
      <View className="flex-row gap-2 p-2">
        <Button className="flex-1" label={paused ? 'Resume' : 'Pause'} icon={paused ? 'play' : 'pause'} variant="secondary" disabled={status !== 'ready'} onPress={() => setPaused(!paused)} />
        <Button
          className="flex-1"
          label={isLive ? 'Done' : 'Skip'}
          icon={isLive ? 'checkmark' : 'play-skip-forward'}
          disabled={status !== 'ready'}
          onPress={() => finishStep(!isLive)}
        />
        <BarButton icon="close" label="Close camera" onPress={onClose} />
        <FullscreenButton />
      </View>
    </CameraModal>
  );
}
