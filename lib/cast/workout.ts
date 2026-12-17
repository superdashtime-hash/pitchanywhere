/** A workout from the Train tab, as the TV shows it. */
import { DRILL_MAP } from '@/data/drills';
import type { WorkoutSnapshot } from '@/hooks/useWorkout';
import type { FrameResult } from '@/lib/pose/analyzers';
import { followsBall, trackingFor } from '@/lib/pose/workout';
import { setupTip } from '@/lib/sessionGenerator';
import type { SessionLog, SessionPlan } from '@/lib/types';

import { ballStats } from './ball';
import type { CastStat, CastTone, CastView } from './view';

const PHASE: Record<WorkoutSnapshot['phase'], { label: string; tone: CastTone }> = {
  ready: { label: 'READY', tone: 'wait' },
  prep: { label: 'GET SET', tone: 'wait' },
  work: { label: 'WORK', tone: 'go' },
  rest: { label: 'REST', tone: 'rest' },
  transition: { label: 'NEXT UP', tone: 'wait' },
  done: { label: 'DONE', tone: 'go' },
};

const minutes = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** `camera` is the latest camera reading, with the set it belongs to ("block-set"). */
export function workoutView(plan: SessionPlan, s: WorkoutSnapshot, camera: { key: string; frame: FrameResult } | null, log: SessionLog | null): CastView | null {
  if (s.phase === 'done') {
    const stats: CastStat[] = log
      ? [
          { label: 'XP earned', value: `+${log.xp}` },
          { label: 'trained', value: minutes(log.seconds) },
          log.ball ? { label: 'touches', value: String(log.ball.touches) } : { label: 'reps', value: String(log.reps) },
          ...(log.ball && log.ball.bestStreak > 1 ? [{ label: 'best in a row', value: String(log.ball.bestStreak) }] : []),
        ]
      : [];
    return { kind: 'done', eyebrow: 'Full time', title: log ? 'Session complete! 🎉' : 'Session ended', lines: log?.drillIds.slice(0, 6).map((id) => `✓ ${DRILL_MAP[id]?.name ?? ''}`), stats };
  }
  const block = plan.blocks[s.blockIdx];
  const drill = block && DRILL_MAP[block.drillId];
  if (!drill) return null;
  const next = plan.blocks[s.blockIdx + 1];
  const coming = s.phase === 'transition' && next ? DRILL_MAP[next.drillId] : undefined;
  const working = s.phase === 'work';
  const { kind, countsReps } = trackingFor(block.drillId);
  const frame = working && camera?.key === `${s.blockIdx}-${s.setIdx}` ? camera.frame : null;
  const reps = s.reps[s.blockIdx] ?? 0;
  const fix = frame?.cue && frame.cue.kind !== 'good' ? frame.cue.text : undefined;
  const cue =
    fix ??
    (coming && setupTip(coming, next)) ??
    (s.phase === 'ready' || s.phase === 'prep' ? setupTip(drill, block) : s.phase === 'rest' ? drill.cues[(s.setIdx + 1) % drill.cues.length] : drill.cues[s.setIdx % drill.cues.length]);

  let big: CastStat | undefined;
  if (working && frame && !countsReps && followsBall(kind)) big = { value: String(frame.ball?.touches ?? 0), label: 'touches' };
  else if ((working && (countsReps || reps > 0) && (frame || reps > 0)) || (s.phase === 'rest' && reps > 0)) big = { value: String(reps), label: drill.repLabel };

  return {
    kind: 'live',
    eyebrow: coming ? `Drill ${s.blockIdx + 2} of ${plan.blocks.length}` : `Drill ${s.blockIdx + 1} of ${plan.blocks.length} · Set ${Math.min(s.setIdx + 1, block.sets)} of ${block.sets}`,
    title: coming?.name ?? drill.name,
    phase: PHASE[s.phase].label,
    tone: PHASE[s.phase].tone,
    clock: { ms: s.remainingMs, running: s.running, total: s.durationMs },
    big,
    stats: ballStats(frame?.ball, kind === 'juggling'),
    cue: cue ? { text: cue, fix: Boolean(fix) } : undefined,
    // The count needs the room once there is one.
    drillId: big ? undefined : (coming ?? drill).id,
  };
}
