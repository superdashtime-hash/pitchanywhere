/**
 * What the camera can do for each drill, skill test and challenge. It follows the player's body and,
 * for drills with a ball, the ball: every touch, what it was made with and how long it stays up.
 * Reps are only counted where a movement or a touch is the rep. Elsewhere (laps, goals, wall passes)
 * touches are still shown, and the player adds the reps.
 */
import { addStats } from '@/lib/ball/touches';
import { DRILL_MAP } from '@/data/drills';
import type { AnalyzerKind } from '@/data/cameraExercises';
import type { AnalyzerSummary } from '@/lib/pose/analyzers';

/** juggling: touches that keep the ball up. touches: all of them. movement: no ball, nothing to count. */
export type TrackKind = AnalyzerKind | 'movement' | 'juggling' | 'touches';

export const followsBall = (kind: TrackKind) => kind === 'juggling' || kind === 'touches';

export interface Tracking {
  kind: TrackKind;
  countsReps: boolean;
}

const MOVEMENT: Tracking = { kind: 'movement', countsReps: false };
const BALL: Tracking = { kind: 'touches', countsReps: false };
const JUGGLING: Tracking = { kind: 'juggling', countsReps: true };

const DRILLS: Record<string, Tracking> = {
  'keeper-set-shuffle': { kind: 'defensive-stance', countsReps: true },
  // Catches and throws are done with the hands, so they aren't touches.
  'keeper-w-catch': MOVEMENT,
  'keeper-wall-saves': MOVEMENT,
  'keeper-low-save': MOVEMENT,
  'keeper-throws': MOVEMENT,
  'sock-juggle-ladder': JUGGLING,
  'walking-juggles': JUGGLING,
  'tick-tocks': { kind: 'touches', countsReps: true },
  // Their reps are catches and traps, not touches.
  'thigh-catch-juggle': { kind: 'juggling', countsReps: false },
  'chest-thigh-foot': { kind: 'juggling', countsReps: false },
  // Sitting down hides where the floor is.
  'sit-down-juggles': MOVEMENT,
  'toe-taps-sole-rolls': { kind: 'quick-feet', countsReps: true },
  'skater-hops': { kind: 'skater-hops', countsReps: true },
  'shadow-defending': { kind: 'defensive-stance', countsReps: true },
  'side-shuffle-mirror': { kind: 'defensive-stance', countsReps: true },
  'high-knees-drive': { kind: 'high-knees', countsReps: true },
  'header-jumps': { kind: 'jump-landing', countsReps: true },
  'tempo-squats': { kind: 'squats', countsReps: true },
  'split-lunges': { kind: 'squats', countsReps: true },
  'plank-shoulder-taps': { kind: 'plank', countsReps: false },
  // Its reps are whole ladder runs, which foot taps can't tell apart.
  'invisible-ladder': { kind: 'quick-feet', countsReps: false },
};

const TESTS: Record<string, Tracking> = {
  juggles: JUGGLING,
  'weak-juggles': JUGGLING,
  'weak-passes': BALL,
  'toe-taps': { kind: 'quick-feet', countsReps: true },
  'fast-feet': { kind: 'quick-feet', countsReps: true },
  squats: { kind: 'squats', countsReps: true },
  balance: { kind: 'single-leg-balance', countsReps: false },
  plank: { kind: 'plank', countsReps: false },
};

export interface Goal {
  goal?: number;
  seconds?: number;
  /** The goal is juggles in a row, not a total. */
  inARow?: boolean;
}

const CHALLENGES: Record<string, Tracking & Goal> = {
  'c-sock-10': { ...JUGGLING, goal: 10, inARow: true },
  'c-tennis-15': { ...JUGGLING, goal: 15, inARow: true },
  'c-tennis-50': { ...JUGGLING, goal: 50, inARow: true },
  'c-toe-100': { kind: 'quick-feet', countsReps: true, goal: 100, seconds: 60 },
};

export const trackingFor = (drillId: string): Tracking => DRILLS[drillId] ?? (DRILL_MAP[drillId]?.needs.ball ? BALL : MOVEMENT);
export const testTracking = (testId: string): Tracking => TESTS[testId] ?? MOVEMENT;
export const challengeTracking = (challengeId: string): Tracking & Goal => CHALLENGES[challengeId] ?? BALL;

/** Combine the sets of one drill. Scores are weighted by how long the player was in view. */
export function combineSets(sets: AnalyzerSummary[]): AnalyzerSummary {
  const trackedMs = sets.reduce((n, s) => n + s.trackedMs, 0);
  const issues = new Map<string, number>();
  for (const s of sets) for (const i of s.issues) issues.set(i.id, (issues.get(i.id) ?? 0) + i.count);
  const ball = sets.some((s) => s.ball) ? { ball: addStats(sets.map((s) => s.ball)) } : {};
  return {
    ...ball,
    reps: sets.reduce((n, s) => n + s.reps, 0),
    score: trackedMs ? Math.round(sets.reduce((n, s) => n + s.score * s.trackedMs, 0) / trackedMs) : 0,
    trackedMs,
    issues: [...issues].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count),
  };
}
