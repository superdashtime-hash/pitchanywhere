import { BADGES, TIERS, type Tier } from '@/data/skillTree';
import { DRILL_MAP } from '@/data/drills';
import { SKILLS } from '@/constants/options';
import type { CategoryId, Difficulty, ProgressState, SessionLog, SkillId } from '@/lib/types';

export const EMPTY_PROGRESS: ProgressState = { version: 1, sessions: [], favorites: [], completedChallenges: [], bonusXp: 0, formChecks: [] };

/** XP for a camera form check: showing up + quality. */
export function formCheckXp(score: number): number {
  return 15 + Math.round(score / 10) * 2;
}

/** XP for completed makeshift challenges (derived, so it merges cleanly across devices). */
export function challengeXp(ids: string[]): number {
  const all = TIERS.flatMap((t) => t.challenges);
  return ids.reduce((s, id) => s + (all.find((c) => c.id === id)?.xp ?? 0), 0);
}

export function localDate(ts: number = Date.now()): string {
  const d = new Date(ts);
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

export interface Streaks {
  current: number;
  longest: number;
  trainedToday: boolean;
}

export function computeStreaks(sessions: SessionLog[], today: string = localDate()): Streaks {
  const days = [...new Set(sessions.map((s) => dayNumber(s.date)))].sort((a, b) => a - b);
  if (!days.length) return { current: 0, longest: 0, trainedToday: false };
  let longest = 1;
  let run = 1;
  for (let i = 1; i < days.length; i++) {
    run = days[i] === days[i - 1] + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  const t = dayNumber(today);
  const last = days[days.length - 1];
  let current = 0;
  if (last === t || last === t - 1) {
    current = 1;
    for (let i = days.length - 1; i > 0 && days[i] === days[i - 1] + 1; i--) current++;
  }
  return { current, longest, trainedToday: last === t };
}

const DIFF_XP: Record<Difficulty, number> = { Beginner: 10, Intermediate: 20, Advanced: 35 };

/** XP: 5/min trained + a per-drill difficulty bonus + 1 per 5 reps + a streak multiplier. */
export function sessionXp(seconds: number, drillIds: string[], reps: number, streakDays: number): number {
  const base = Math.round((seconds / 60) * 5);
  const drillBonus = drillIds.reduce((s, id) => s + (DRILL_MAP[id] ? DIFF_XP[DRILL_MAP[id].difficulty] : 0), 0);
  const repBonus = Math.floor(reps / 5);
  const mult = 1 + Math.min(streakDays, 7) * 0.05;
  return Math.round((base + drillBonus + repBonus) * mult);
}

export interface Totals {
  xp: number;
  minutes: number;
  sessions: number;
  reps: number;
  categories: Set<CategoryId>;
}

export function totals(p: ProgressState): Totals {
  const categories = new Set<CategoryId>();
  // bonusXp is legacy (pre-1.2 challenge XP); challenge XP is now derived from the ids.
  let xp = challengeXp(p.completedChallenges) + (p.formChecks ?? []).reduce((sum, f) => sum + formCheckXp(f.score), 0);
  let seconds = 0;
  let reps = 0;
  for (const s of p.sessions) {
    xp += s.xp;
    seconds += s.seconds;
    reps += s.reps;
    s.categories.forEach((c) => categories.add(c));
  }
  return { xp, minutes: Math.floor(seconds / 60), sessions: p.sessions.length, reps, categories };
}

export function tierIndexFor(xp: number, sessions: number): number {
  let idx = 0;
  TIERS.forEach((t, i) => {
    if (xp >= t.minXp && sessions >= t.minSessions) idx = i;
  });
  return idx;
}

export function currentTier(p: ProgressState): { tier: Tier; index: number; next?: Tier; progressToNext: number } {
  const t = totals(p);
  const index = tierIndexFor(t.xp, t.sessions);
  const tier = TIERS[index];
  const next = TIERS[index + 1];
  let progressToNext = 1;
  if (next) {
    const xpPart = Math.min(1, (t.xp - tier.minXp) / Math.max(1, next.minXp - tier.minXp));
    const sesPart = Math.min(1, (t.sessions - tier.minSessions) / Math.max(1, next.minSessions - tier.minSessions));
    progressToNext = Math.max(0, Math.min(xpPart, sesPart));
  }
  return { tier, index, next, progressToNext };
}

export function earnedBadges(p: ProgressState): Set<string> {
  const t = totals(p);
  const s = computeStreaks(p.sessions);
  const earned = new Set<string>();
  if (t.sessions >= 1) earned.add('first-session');
  if (s.longest >= 3) earned.add('streak-3');
  if (s.longest >= 7) earned.add('streak-7');
  if (t.minutes >= 60) earned.add('minutes-60');
  if (t.minutes >= 300) earned.add('minutes-300');
  if (t.reps >= 250) earned.add('reps-250');
  if (p.sessions.some((x) => x.usedSoftBall)) earned.add('sock-wizard');
  if (p.sessions.filter((x) => x.usedWall).length >= 5) earned.add('wall-master');
  if (t.categories.size >= 5) earned.add('all-rounder');
  if (p.completedChallenges.length >= 3) earned.add('challenger');
  return earned;
}

export function badgeById(id: string) {
  return BADGES.find((b) => b.id === id);
}

/** Practice points per skill: +1 for every completed drill that trains it. */
const SKILL_LEVELS = [0, 3, 8, 15, 25, 40];

export interface SkillMeter {
  id: SkillId;
  points: number;
  level: number; // 0..5
  toNext: number; // 0..1 progress within the level
}

export function skillMeters(p: ProgressState): SkillMeter[] {
  const pts = new Map<SkillId, number>();
  for (const s of p.sessions) for (const id of s.drillIds) for (const sk of DRILL_MAP[id]?.skills ?? []) pts.set(sk, (pts.get(sk) ?? 0) + 1);
  return SKILLS.map(({ id }) => {
    const points = pts.get(id) ?? 0;
    let level = 0;
    while (level < SKILL_LEVELS.length - 1 && points >= SKILL_LEVELS[level + 1]) level++;
    const lo = SKILL_LEVELS[level];
    const hi = SKILL_LEVELS[level + 1];
    return { id, points, level, toNext: hi === undefined ? 1 : (points - lo) / (hi - lo) };
  });
}
