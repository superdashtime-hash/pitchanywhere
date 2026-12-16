/**
 * What the camera can do for each drill, skill test and challenge. It follows the player's body,
 * not the ball, so reps are only counted where body movement is the rep. Everything else still
 * gets the full-screen timer and a nudge when the player stops moving.
 */
import type { AnalyzerKind } from '@/data/cameraExercises';
import type { AnalyzerSummary } from '@/lib/pose/analyzers';

export type TrackKind = AnalyzerKind | 'movement';

export interface Tracking {
  kind: TrackKind;
  countsReps: boolean;
}

const MOVEMENT: Tracking = { kind: 'movement', countsReps: false };

const DRILLS: Record<string, Tracking> = {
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
  'toe-taps': { kind: 'quick-feet', countsReps: true },
  'fast-feet': { kind: 'quick-feet', countsReps: true },
  squats: { kind: 'squats', countsReps: true },
  balance: { kind: 'single-leg-balance', countsReps: false },
  plank: { kind: 'plank', countsReps: false },
};

const CHALLENGES: Record<string, Tracking & { goal: number; seconds: number }> = {
  'c-toe-100': { kind: 'quick-feet', countsReps: true, goal: 100, seconds: 60 },
};

export const trackingFor = (drillId: string): Tracking => DRILLS[drillId] ?? MOVEMENT;
export const testTracking = (testId: string): Tracking => TESTS[testId] ?? MOVEMENT;
export const challengeTracking = (challengeId: string): Tracking & { goal?: number; seconds?: number } => CHALLENGES[challengeId] ?? MOVEMENT;

/** Combine the sets of one drill. Scores are weighted by how long the player was in view. */
export function combineSets(sets: AnalyzerSummary[]): AnalyzerSummary {
  const trackedMs = sets.reduce((n, s) => n + s.trackedMs, 0);
  const issues = new Map<string, number>();
  for (const s of sets) for (const i of s.issues) issues.set(i.id, (issues.get(i.id) ?? 0) + i.count);
  return {
    reps: sets.reduce((n, s) => n + s.reps, 0),
    score: trackedMs ? Math.round(sets.reduce((n, s) => n + s.score * s.trackedMs, 0) / trackedMs) : 0,
    trackedMs,
    issues: [...issues].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count),
  };
}
