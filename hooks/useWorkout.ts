import { useCallback, useEffect, useRef, useState } from 'react';

import { DEFAULT_PACE, type Pace } from '@/lib/customize';
import { cue } from '@/lib/feedback';
import type { SessionPlan } from '@/lib/types';

export type Phase = 'ready' | 'prep' | 'work' | 'rest' | 'transition' | 'done';

export interface WorkoutSnapshot {
  phase: Phase;
  blockIdx: number;
  setIdx: number;
  remainingMs: number;
  durationMs: number;
  running: boolean;
  reps: number[];
  trainedMs: number;
  completed: boolean[];
}

function initial(plan: SessionPlan | null): WorkoutSnapshot {
  const first = plan?.blocks[0];
  return {
    phase: 'ready',
    blockIdx: 0,
    setIdx: 0,
    remainingMs: first ? first.workSeconds * 1000 : 0,
    durationMs: first ? first.workSeconds * 1000 : 0,
    running: false,
    reps: plan ? plan.blocks.map(() => 0) : [],
    trainedMs: 0,
    completed: plan ? plan.blocks.map(() => false) : [],
  };
}

/**
 * Interval workout engine (work → rest → … → transition → next drill).
 * Driven by wall-clock deltas so it stays accurate if the JS thread was paused
 * (backgrounded tab / app): overflow time carries into the following phases.
 */
export function useWorkout(plan: SessionPlan | null, onFinish: (s: WorkoutSnapshot) => void, pace: Pace = DEFAULT_PACE) {
  const times = useRef(pace);
  times.current = pace;
  const ref = useRef<WorkoutSnapshot>(initial(plan));
  const [, setVersion] = useState(0);
  const last = useRef(Date.now());
  const finishRef = useRef(onFinish);
  finishRef.current = onFinish;
  const render = useCallback(() => setVersion((v) => v + 1), []);

  // Reset whenever a new plan is loaded.
  useEffect(() => {
    ref.current = initial(plan);
    render();
  }, [plan, render]);

  const enter = useCallback(
    (s: WorkoutSnapshot, phase: Phase, ms: number) => {
      s.phase = phase;
      s.durationMs = ms;
      s.remainingMs = ms;
      if (phase === 'work') cue('go');
      else if (phase === 'rest' || phase === 'transition') cue('rest');
    },
    [],
  );

  const advance = useCallback(
    (s: WorkoutSnapshot) => {
      if (!plan) return;
      const block = plan.blocks[s.blockIdx];
      if (s.phase === 'prep') {
        enter(s, 'work', block.workSeconds * 1000);
      } else if (s.phase === 'work') {
        s.completed[s.blockIdx] = true;
        if (s.setIdx < block.sets - 1) enter(s, 'rest', block.restSeconds * 1000);
        else if (s.blockIdx < plan.blocks.length - 1) enter(s, 'transition', times.current.next * 1000);
        else {
          s.phase = 'done';
          s.running = false;
          s.remainingMs = 0;
          cue('done');
          finishRef.current({ ...s, reps: [...s.reps], completed: [...s.completed] });
        }
      } else if (s.phase === 'rest') {
        s.setIdx += 1;
        enter(s, 'work', block.workSeconds * 1000);
      } else if (s.phase === 'transition') {
        s.blockIdx += 1;
        s.setIdx = 0;
        enter(s, 'work', plan.blocks[s.blockIdx].workSeconds * 1000);
      }
    },
    [plan, enter],
  );

  const running = ref.current.running;
  useEffect(() => {
    if (!running) return;
    last.current = Date.now();
    const id = setInterval(() => {
      const s = ref.current;
      const now = Date.now();
      let dt = now - last.current;
      last.current = now;
      let guard = 0;
      while (dt > 0 && s.running && guard++ < 500) {
        const step = Math.min(dt, s.remainingMs);
        const before = s.remainingMs;
        s.remainingMs -= step;
        dt -= step;
        if (s.phase === 'work' || s.phase === 'rest') s.trainedMs += step;
        const prevSec = Math.ceil(before / 1000);
        const nextSec = Math.ceil(s.remainingMs / 1000);
        if (nextSec < prevSec && nextSec >= 1 && nextSec <= 3 && guard === 1) cue('tick');
        if (s.remainingMs <= 0) advance(s);
      }
      render();
    }, 100);
    return () => clearInterval(id);
  }, [running, advance, render]);

  /** Start or resume. `prepMs` is the get-set time when starting from the beginning. */
  const start = useCallback((prepMs = times.current.prep * 1000) => {
    const s = ref.current;
    if (!plan || s.phase === 'done') return;
    if (s.phase === 'ready') enter(s, 'prep', prepMs);
    s.running = true;
    render();
  }, [plan, enter, render]);

  const pause = useCallback(() => {
    ref.current.running = false;
    render();
  }, [render]);

  /** End the current phase now (skip rest, or finish a work set early). */
  const skipPhase = useCallback(() => {
    const s = ref.current;
    if (s.phase === 'done') return;
    if (s.phase === 'ready') return start();
    advance(s);
    render();
  }, [advance, render, start]);

  /** Jump straight to the next drill in the session (or finish if on the last). */
  const nextDrill = useCallback(() => {
    const s = ref.current;
    if (!plan || s.phase === 'done') return;
    if (s.phase === 'work' || s.phase === 'rest') s.completed[s.blockIdx] = s.completed[s.blockIdx] || s.phase === 'rest' || s.setIdx > 0 || s.durationMs - s.remainingMs > 10_000;
    if (s.blockIdx < plan.blocks.length - 1) {
      s.blockIdx += 1;
      s.setIdx = 0;
      enter(s, 'work', plan.blocks[s.blockIdx].workSeconds * 1000);
      s.running = true;
    } else {
      s.phase = 'done';
      s.running = false;
      s.remainingMs = 0;
      cue('done');
      finishRef.current({ ...s, reps: [...s.reps], completed: [...s.completed] });
    }
    render();
  }, [plan, enter, render]);

  const finishEarly = useCallback(() => {
    const s = ref.current;
    if (s.phase === 'done') return;
    if (s.phase === 'work' && s.durationMs - s.remainingMs > 10_000) s.completed[s.blockIdx] = true;
    s.phase = 'done';
    s.running = false;
    cue('done');
    finishRef.current({ ...s, reps: [...s.reps], completed: [...s.completed] });
    render();
  }, [render]);

  const addRep = useCallback(
    (delta: number) => {
      const s = ref.current;
      if (s.phase === 'done' || s.phase === 'ready' || s.phase === 'prep') return;
      s.reps[s.blockIdx] = Math.max(0, (s.reps[s.blockIdx] ?? 0) + delta);
      if (delta > 0) cue('rep');
      render();
    },
    [render],
  );

  const restart = useCallback(() => {
    ref.current = initial(plan);
    render();
  }, [plan, render]);

  return { state: ref.current, start, pause, skipPhase, nextDrill, finishEarly, addRep, restart };
}
