import { useRef, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';

import { Button, formatSeconds } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { DRILL_MAP } from '@/data/drills';
import { useCast } from '@/hooks/useCast';
import { useVideoConsent } from '@/hooks/useVideoConsent';
import type { useWorkout } from '@/hooks/useWorkout';
import { filmKind } from '@/lib/form/moves';
import type { AnalyzerSummary, FrameResult } from '@/lib/pose/analyzers';
import { followsBall, trackingFor } from '@/lib/pose/workout';
import { setupTip } from '@/lib/sessionGenerator';
import type { SessionPlan } from '@/lib/types';
import { say } from '@/lib/voice';

import { CameraSettingsButton } from './CameraSettings';
import { LiveCamera } from './LiveCamera';
import { BallSeenLine, BarButton, CameraError, CameraLoading, CameraModal, CueBar, FullscreenButton, RoundButton, SeenLine, Tile, TouchStrip, WALK_BACK_MS } from './parts';
import type { BallStatus } from './types';

/** A whole workout in front of the camera. */
export function WorkoutCamera({
  w,
  plan,
  session,
  film,
  onSummary,
  onLive,
  onNoCamera,
  onClose,
}: {
  w: ReturnType<typeof useWorkout>;
  plan: SessionPlan;
  /** Changes each time the camera is opened, so reopening mid-set keeps the earlier score. */
  session: number;
  /** Videos of one workout belong together. */
  film: string;
  onSummary: (blockIdx: number, setKey: string, summary: AnalyzerSummary) => void;
  /** The latest reading with its set ("block-set"), for the TV. */
  onLive: (live: { key: string; frame: FrameResult }) => void;
  /** The camera doesn't work here and the player carries on without it. */
  onNoCamera: () => void;
  onClose: () => void;
}) {
  const { state } = w;
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [seen, setSeen] = useState(false);
  const [ball, setBall] = useState<BallStatus>('off');
  const [live, setLive] = useState<{ key: string; frame: FrameResult } | null>(null);
  /** Counts camera switches: a new camera starts a new score for the set, next to the old one. */
  const [opened, setOpened] = useState(0);
  const adjusting = useRef<{ resume: boolean } | null>(null);
  const spoken = useRef({ id: '', at: 0 });
  const { height } = useWindowDimensions();
  const { camera: tv } = useCast();
  const saves = useVideoConsent()?.answer === 'yes';

  const block = plan.blocks[state.blockIdx];
  const drill = DRILL_MAP[block.drillId];
  const next = plan.blocks[state.blockIdx + 1];
  const nextDrill = state.phase === 'transition' && next ? DRILL_MAP[next.drillId] : undefined;
  const { kind, countsReps } = trackingFor(block.drillId);
  const setKey = `${state.blockIdx}-${state.setIdx}-${session}.${opened}`;
  const working = state.phase === 'work';
  const resting = state.phase === 'rest' || state.phase === 'transition';
  const frame = working && live?.key === setKey ? live.frame : null;
  const reps = state.reps[state.blockIdx] ?? 0;
  const secs = Math.ceil(state.remainingMs / 1000);
  const focus = drill.cues[state.setIdx % drill.cues.length];

  if (status === 'error') {
    return (
      <CameraModal onClose={onClose}>
        <CameraError
          message={error}
          carryOn={() => {
            onClose();
            onNoCamera();
            w.start();
          }}
          onBack={onClose}
        />
      </CameraModal>
    );
  }

  const onFrame = (f: FrameResult, summary: AnalyzerSummary, key: string) => {
    setLive({ key, frame: f });
    onLive({ key: key.split('-').slice(0, 2).join('-'), frame: f });
    onSummary(Number(key.split('-')[0]), key, summary);
    // Give the spoken drill cue time to finish, then only speak up when something new needs fixing.
    const now = Date.now();
    const c = f.cue;
    if (c?.kind === 'fix' && c.id !== spoken.current.id && now - spoken.current.at > 5000 && state.durationMs - state.remainingMs > 4000) {
      say(c.text);
      spoken.current.at = now;
    }
    spoken.current.id = c?.kind === 'fix' ? c.id : '';
  };

  return (
    <CameraModal onClose={onClose}>
      <View className="flex-1 overflow-hidden">
        <LiveCamera
          kind={kind}
          setKey={setKey}
          active={working && state.running}
          save={
            saves
              ? { source: 'workout', title: block.sets > 1 ? `${drill.name}, set ${state.setIdx + 1}` : drill.name, kind: filmKind(kind, block.drillId), group: film, groupTitle: plan.title }
              : null
          }
          onStatus={(s, message) => {
            setStatus(s);
            if (s === 'error') setError(message ?? 'The camera couldn’t start.');
            else {
              setOpened((n) => n + 1);
              // With the settings open it starts when they close.
              if (adjusting.current) adjusting.current.resume = true;
              else w.start(WALK_BACK_MS);
            }
          }}
          onReps={(n) => {
            if (countsReps) w.addRep(n);
          }}
          onSeen={setSeen}
          onBall={setBall}
          onFrame={onFrame}
          tv={tv}
        />

        {status === 'loading' ? (
          <CameraLoading />
        ) : working ? (
          <View pointerEvents="none" className="absolute inset-x-3 top-3 gap-2">
            <View className="flex-row items-start justify-between">
              {countsReps ? <Tile value={reps} label={drill.repLabel} /> : followsBall(kind) ? <Tile value={frame?.ball?.touches ?? 0} label="touches" /> : <View />}
              <Tile value={formatSeconds(secs)} label={`Set ${state.setIdx + 1} of ${block.sets}`} color={secs <= 3 ? COLORS.amber : COLORS.white} />
            </View>
            <CueBar title={drill.name} cue={frame?.cue} fallback={focus} />
            {followsBall(kind) && frame?.ball && <TouchStrip ball={frame.ball} juggling={kind === 'juggling'} />}
          </View>
        ) : (
          <View pointerEvents="box-none" className="absolute inset-0 items-center justify-center gap-2 bg-ink/50 px-5">
            <Text className="text-xl font-black tracking-[4px] text-amber">{state.phase === 'rest' ? 'REST' : nextDrill ? 'NEXT UP' : 'GET SET'}</Text>
            <Text className={`${height >= 500 ? 'text-9xl' : 'text-6xl'} font-black text-white`} style={{ fontVariant: ['tabular-nums'] }}>
              {secs}
            </Text>
            <Text className="text-center text-2xl font-black text-white">{nextDrill?.name ?? drill.name}</Text>
            <Text className="text-center text-base text-slate-200">
              {nextDrill ? setupTip(nextDrill, next) : state.phase === 'rest' ? drill.cues[(state.setIdx + 1) % drill.cues.length] : block.note ? `${focus} ${block.note}` : focus}
            </Text>
            <SeenLine seen={seen} />
            <BallSeenLine ball={ball} />
            {resting && (
              <View className="mt-2 flex-row items-center gap-3">
                <RoundButton icon="remove" label="Remove one rep" onPress={() => w.addRep(-1)} />
                <View className="min-w-24 items-center">
                  <Text className="text-3xl font-black text-white">{reps}</Text>
                  <Text className="text-center text-xs text-ink-soft">{drill.repLabel}</Text>
                </View>
                <RoundButton icon="add" label={`Log one ${drill.repLabel}`} onPress={() => w.addRep(1)} />
              </View>
            )}
          </View>
        )}
        {status === 'ready' && (
          <CameraSettingsButton
            onOpen={() => {
              adjusting.current = { resume: state.running };
              w.pause();
            }}
            onClose={() => {
              if (adjusting.current?.resume) w.start(WALK_BACK_MS);
              adjusting.current = null;
            }}
          />
        )}
      </View>

      <View className="flex-row gap-2 p-2">
        <Button className="flex-1" label={state.running ? 'Pause' : 'Resume'} icon={state.running ? 'pause' : 'play'} disabled={status !== 'ready'} onPress={() => (state.running ? w.pause() : w.start())} />
        <Button className="flex-1" label="Skip" icon="play-skip-forward" variant="secondary" disabled={status !== 'ready'} onPress={w.skipPhase} />
        <BarButton icon="videocam-off" label="Close camera" onPress={onClose} />
        <FullscreenButton />
      </View>
    </CameraModal>
  );
}
