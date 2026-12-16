/**
 * How a program checks improvement. Short programs use exact scores taken often, because the
 * check-in quiz has wide answers ("6–20 juggles") that rarely change in a few weeks. Longer
 * programs test less often and add slower-moving measures: camera form, then full check-ins.
 */
import { kitFor } from '@/lib/sessionGenerator';
import { nextDay } from '@/lib/trainer';
import type { Assessment, FormCheckLog, Regimen, SkillTestResult } from '@/lib/types';

export type TestMode = 'count' | 'timed' | 'hold';

export interface SkillTest {
  id: string;
  name: string;
  how: string;
  unit: string;
  /** count: just enter a number. timed: count reps in 30 s. hold: a stopwatch fills in the seconds. */
  mode: TestMode;
}

export const TIMED_SECONDS = 30;

const T = {
  juggles: { id: 'juggles', name: 'Juggling record', how: 'Have 3 tries. Enter your most juggles in a row. One is fine!', unit: 'juggles', mode: 'count' },
  toeTaps: { id: 'toe-taps', name: 'Toe taps', how: 'Tap the top of the ball with alternating feet. Count every tap.', unit: 'taps', mode: 'timed' },
  weakPasses: { id: 'weak-passes', name: 'Weak-foot wall passes', how: 'Stand 2 big steps from the wall. Pass and control with your weak foot only. Count clean passes.', unit: 'passes', mode: 'timed' },
  weakJuggles: { id: 'weak-juggles', name: 'Weak-foot record', how: 'Have 3 tries. Enter your most juggles in a row using only your weak foot.', unit: 'juggles', mode: 'count' },
  fastFeet: { id: 'fast-feet', name: 'Fast feet', how: 'Run on the spot with quick, light steps. Count each time your right foot lands.', unit: 'steps', mode: 'timed' },
  balance: { id: 'balance', name: 'Weak-leg balance', how: 'Stand on your weak leg with your hands on your hips. Stop when your other foot touches down.', unit: 'seconds', mode: 'hold' },
  squats: { id: 'squats', name: 'Squats', how: 'Feet shoulder-width apart, chest up. Count full squats.', unit: 'squats', mode: 'timed' },
  plank: { id: 'plank', name: 'Plank', how: 'On your forearms, body in a straight line. Stop when your hips drop.', unit: 'seconds', mode: 'hold' },
} satisfies Record<string, SkillTest>;

export const SKILL_TESTS: SkillTest[] = Object.values(T);

export interface CheckStyle {
  id: 'weekly' | 'fortnightly' | 'monthly' | 'seasonal';
  title: string;
  summary: string;
  /** Weeks between test days. */
  every: number;
  fitness: boolean;
  cameraTrend: boolean;
  fullCheckIn: boolean;
}

export function checkStyle(weeks: number): CheckStyle {
  if (weeks <= 4) return { id: 'weekly', title: 'Weekly quick tests', summary: 'Three quick skill tests every week, so small gains show up fast.', every: 1, fitness: false, cameraTrend: false, fullCheckIn: false };
  if (weeks <= 12) return { id: 'fortnightly', title: 'Skill and fitness tests', summary: 'Skill and fitness tests every 2 weeks.', every: 2, fitness: true, cameraTrend: false, fullCheckIn: false };
  if (weeks <= 26) return { id: 'monthly', title: 'Monthly tests and camera form', summary: 'Skill and fitness tests every 4 weeks, plus how your camera form scores are moving.', every: 4, fitness: true, cameraTrend: true, fullCheckIn: false };
  return { id: 'seasonal', title: '12-week reviews', summary: 'Every 12 weeks: skill and fitness tests, camera form, and a full check-in on your level.', every: 12, fitness: true, cameraTrend: true, fullCheckIn: true };
}

/** The tests for a program, picked to suit the player's kit. */
export function testsFor(weeks: number, a: Pick<Assessment, 'space' | 'equipment'>): SkillTest[] {
  const kit = kitFor(a.space, a.equipment);
  const skills: SkillTest[] = kit.anyBall ? [T.juggles, T.toeTaps, kit.wall ? T.weakPasses : T.weakJuggles] : [T.fastFeet, T.balance, T.squats];
  if (!checkStyle(weeks).fitness) return skills;
  return [...skills, ...(kit.anyBall ? [T.squats, T.plank] : [T.plank])];
}

/** The week the player has reached. weeks + 1 means the program is finished. */
export function currentWeek(r: Regimen): number {
  return nextDay(r)?.week ?? r.weeks + 1;
}

export function weekLabel(week: number, weeks: number): string {
  return week > weeks ? 'the finish' : `week ${week}`;
}

const resultsFor = (r: Regimen, results: SkillTestResult[] = []) => results.filter((x) => x.regimenId === r.id).sort((x, y) => x.takenAt - y.takenAt);

export interface TestStatus {
  due: boolean;
  /** No results yet, so these become the starting scores. */
  first: boolean;
  /** Week of the next test day when nothing is due; null once the final tests are done. */
  next: number | null;
}

/** Test days are week 1, then every `every` weeks, then once more at the finish. */
export function testStatus(r: Regimen, results: SkillTestResult[] | undefined): TestStatus {
  const { every } = checkStyle(r.weeks);
  const week = currentWeek(r);
  const day = week > r.weeks ? r.weeks + 1 : Math.floor((week - 1) / every) * every + 1;
  const mine = resultsFor(r, results);
  return {
    due: !mine.some((x) => x.week >= day),
    first: mine.length === 0,
    next: week > r.weeks ? null : Math.min(r.weeks + 1, day + every),
  };
}

export interface TestChange {
  test: SkillTest;
  startWeek: number;
  start: number;
  /** null until the test has been done twice. */
  latest: number | null;
  best: number;
}

/** First score against latest score for each test done in this program. */
export function testChanges(r: Regimen, results: SkillTestResult[] | undefined): TestChange[] {
  const mine = resultsFor(r, results);
  return SKILL_TESTS.flatMap((test) => {
    const xs = mine.filter((x) => x.testId === test.id);
    if (xs.length === 0) return [];
    return [{ test, startWeek: xs[0].week, start: xs[0].value, latest: xs.length > 1 ? xs[xs.length - 1].value : null, best: Math.max(...xs.map((x) => x.value)) }];
  });
}

export interface FormTrend {
  exerciseId: string;
  start: number;
  latest: number;
}

/** First and latest camera form score per exercise since the program began. */
export function formTrends(r: Regimen, logs: FormCheckLog[] | undefined): FormTrend[] {
  const m = new Map<string, FormCheckLog[]>();
  for (const f of logs ?? []) if (f.finishedAt >= r.createdAt) m.set(f.exerciseId, [...(m.get(f.exerciseId) ?? []), f]);
  return [...m]
    .filter(([, xs]) => xs.length > 1)
    .map(([exerciseId, xs]) => {
      const s = [...xs].sort((x, y) => x.finishedAt - y.finishedAt);
      return { exerciseId, start: s[0].score, latest: s[s.length - 1].score };
    });
}
