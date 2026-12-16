/**
 * The full form and skills assessment: every camera check back to back, then ball skill scores.
 * Each check is saved as a normal form check sharing an `assessmentId`, so history, trends and
 * cloud sync work without anything extra.
 */
import { CAMERA_MAP, type AnalyzerKind } from '@/data/cameraExercises';
import { testsFor, type SkillTest } from '@/lib/improvement';
import { testTracking } from '@/lib/pose/workout';
import type { Assessment, FormCheckLog, SkillId, SkillScore } from '@/lib/types';

/** Strength first as a warm-up, hard jumps in the middle, and the plank last because the phone has to move. */
export const ASSESSMENT_CHECKS: { id: AnalyzerKind; seconds: number }[] = [
  { id: 'squats', seconds: 30 },
  { id: 'quick-feet', seconds: 20 },
  { id: 'high-knees', seconds: 20 },
  { id: 'defensive-stance', seconds: 25 },
  { id: 'skater-hops', seconds: 30 },
  { id: 'jump-landing', seconds: 30 },
  { id: 'single-leg-balance', seconds: 30 },
  { id: 'plank', seconds: 30 },
];

/** Ball skills. The camera can measure juggling; the player can always enter or correct the score. Empty without a ball. */
export function ballSkillTests(a: Pick<Assessment, 'space' | 'equipment'>): SkillTest[] {
  return testsFor(4, a).filter((t) => !CAMERA_MAP[testTracking(t.id).kind]);
}

export interface AssessmentReport {
  id: string;
  date: string;
  finishedAt: number;
  overall: number;
  /** Weakest first. */
  checks: FormCheckLog[];
  skills: SkillScore[];
}

/** Every finished assessment, oldest first. */
export function assessmentReports(logs: FormCheckLog[] | undefined): AssessmentReport[] {
  const groups = new Map<string, FormCheckLog[]>();
  for (const f of logs ?? []) if (f.assessmentId && CAMERA_MAP[f.exerciseId]) groups.set(f.assessmentId, [...(groups.get(f.assessmentId) ?? []), f]);
  return [...groups]
    .map(([id, checks]) => ({
      id,
      date: checks[0].date,
      finishedAt: Math.max(...checks.map((c) => c.finishedAt)),
      overall: Math.round(checks.reduce((n, c) => n + c.score, 0) / checks.length),
      checks: [...checks].sort((x, y) => x.score - y.score),
      skills: checks.find((c) => c.skills)?.skills ?? [],
    }))
    .sort((x, y) => x.finishedAt - y.finishedAt);
}

export function rating(score: number): string {
  return score >= 85 ? 'Excellent' : score >= 70 ? 'Strong' : score >= 50 ? 'Getting there' : 'Focus area';
}

/** Average change over the checks both assessments have, so a partial one compares fairly. Null when they share none. */
export function overallChange(r: AssessmentReport, previous?: AssessmentReport): number | null {
  const diffs = r.checks.flatMap((c) => {
    const old = previous?.checks.find((p) => p.exerciseId === c.exerciseId);
    return old ? [c.score - old.score] : [];
  });
  return diffs.length ? Math.round(diffs.reduce((a, b) => a + b, 0) / diffs.length) : null;
}

/** One good check is not an excellent player: only a full assessment earns an overall rating. */
export function overallRating(r: AssessmentReport): string {
  return r.checks.length < ASSESSMENT_CHECKS.length ? `${r.checks.length} of ${ASSESSMENT_CHECKS.length} checks` : rating(r.overall);
}

/** Skills to train next, from the two weakest checks. */
export function weakSkills(r: AssessmentReport): SkillId[] {
  return [...new Set(r.checks.slice(0, 2).flatMap((c) => CAMERA_MAP[c.exerciseId].skills))];
}
