import { CAMERA_EXERCISES } from '@/data/cameraExercises';
import { DRILL_MAP } from '@/data/drills';
import { seededRandom, uid } from '@/lib/random';
import { generateSession, fittingDrills, kitFor } from '@/lib/sessionGenerator';
import { SKILLS } from '@/constants/options';
import type { Assessment, Challenge, Difficulty, JuggleBand, Regimen, RegimenDay, SkillId } from '@/lib/types';

export const JUGGLE_LABEL: Record<JuggleBand, string> = { '0-5': '0–5', '6-20': '6–20', '21-50': '21–50', '50+': '50+' };
const JUGGLE_RANK: Record<JuggleBand, number> = { '0-5': 0, '6-20': 1, '21-50': 2, '50+': 3 };

const POSITION_SKILLS: Record<Assessment['position'], SkillId[]> = {
  attacker: ['shooting', 'turns', 'close-control'],
  midfielder: ['passing', 'scanning', 'first-touch'],
  defender: ['defending', 'passing', 'speed'],
  unsure: ['first-touch', 'close-control', 'passing'],
};

const WEEK_THEMES = ['Foundations', 'Build', 'Push', 'Test & level up'];

/** 0 (brand new) … 10 (very advanced), from experience and the self-tests. */
export function levelScore(a: Assessment): number {
  const exp = { new: 0, casual: 2, team: 4, competitive: 6 }[a.experience];
  return Math.min(10, exp + JUGGLE_RANK[a.juggles] + (a.weakFoot >= 4 ? 1 : 0));
}

export function levelName(score: number): string {
  return score <= 2 ? 'Beginner' : score <= 5 ? 'Developing' : score <= 8 ? 'Intermediate' : 'Advanced';
}

/** Skills the answers suggest are weak spots, most important first. */
export function weaknesses(a: Assessment): SkillId[] {
  const out: SkillId[] = [];
  if (a.weakFoot <= 2) out.push('weak-foot');
  if (JUGGLE_RANK[a.juggles] <= 1) out.push('juggling', 'first-touch');
  if (a.fitness === 'low') out.push('speed', 'balance');
  if (a.experience === 'new') out.push('close-control');
  return out;
}

/** Ordered focus list: chosen goals, then weak spots, then position skills. */
export function focusSkills(a: Assessment): SkillId[] {
  const seen = new Set<SkillId>();
  const out: SkillId[] = [];
  for (const s of [...a.goals, ...weaknesses(a), ...POSITION_SKILLS[a.position]]) {
    if (!seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  }
  // Never drop a goal the player chose; otherwise keep the focus tight.
  return out.slice(0, Math.max(5, a.goals.length));
}

/** Personal, rule-based coaching pointers from the questionnaire. */
export function pointersFor(a: Assessment, name?: string): string[] {
  const p: string[] = [];
  const kit = kitFor(a.space, a.equipment);
  const lvl = levelName(levelScore(a));
  p.push(`${name ? `${name}, you’re` : 'You’re'} starting at ${lvl} level. Week 1 is about clean technique, so go slow and be precise before you go fast.`);
  if (a.weakFoot <= 2) p.push('Your weak foot is your biggest opportunity. Every session includes weak-foot reps. Expect it to feel awkward for 2–3 weeks: that’s the learning happening.');
  if (JUGGLE_RANK[a.juggles] <= 1) {
    const start = kit.soft
      ? 'Start with rolled-up socks: they fall slowly and give you time.'
      : kit.anyBall
        ? 'Start with one touch and a catch, then add a touch at a time.'
        : 'When you can get a ball, start with one touch and a catch.';
    p.push(`Juggling builds the soft touch everything else relies on. ${start}`);
  }
  if (JUGGLE_RANK[a.juggles] >= 3) p.push(`With 50+ juggles your touch is strong. ${kit.soft ? 'Try juggling a tennis ball' : 'Try juggling with your weak foot only'} to sharpen it further.`);
  if (a.fitness === 'low') p.push('Your fitness will climb fast with short, frequent sessions. Rest fully between sets; quality beats exhaustion.');
  if (a.position === 'attacker') p.push('Attackers win games in the box: finish every dribbling drill with a shot or a pass into a target.');
  if (a.position === 'midfielder') {
    const cue = !kit.anyBall ? 'change of direction' : kit.wall ? 'wall pass' : 'touch';
    p.push(`Midfielders live by scanning. Look over your shoulder before every ${cue}, even when training alone.`);
  }
  if (a.position === 'defender') p.push('Defending is footwork and patience. The camera stance check will tell you if you’re low and wide enough.');
  if (a.age === 'u12') p.push('Keep sessions fun and short. Stop when your technique gets sloppy, and always train with a grown-up nearby for the sprint drills.');
  if (a.age === '35plus') p.push('Warm up for 3–5 minutes before every session and build intensity gradually to protect hamstrings and calves.');
  if (a.daysPerWeek >= 5) p.push(`${a.daysPerWeek} days a week is a big commitment. Keep at least one easy day, and sleep counts as training.`);
  if (a.minutes <= 5) p.push('5-minute sessions work if they’re daily: consistency beats long, rare sessions.');
  p.push('Use the camera form checks each week: they spot habits you can’t feel yourself.');
  return p;
}

function challengeFor(a: Assessment, week: number): Challenge {
  const careful = a.age === 'u12' || a.age === '35plus';
  const lvl = levelScore(a);
  if (week === 1) return lvl >= 7 ? 'balanced' : 'easy';
  if (week === 2) return 'balanced';
  if (week === 3) return careful ? 'balanced' : 'hard';
  return lvl >= 4 && !careful ? 'hard' : 'balanced';
}

function maxDifficulty(a: Assessment): Difficulty {
  const lvl = levelScore(a);
  return lvl <= 2 ? 'Intermediate' : 'Advanced';
}

/** Pick a camera exercise that suits the user's focus (balance/speed/defending), rotating weekly. */
function cameraFor(focus: SkillId[], week: number): string {
  const ranked = [...CAMERA_EXERCISES].sort((x, y) => y.skills.filter((s) => focus.includes(s)).length - x.skills.filter((s) => focus.includes(s)).length);
  return ranked[(week - 1) % ranked.length].id;
}

/** Builds a 4-week progressive program from an assessment. */
export function generateRegimen(a: Assessment, name?: string, seed = Date.now()): Regimen {
  const rand = seededRandom(seed);
  const focus = focusSkills(a);
  const days: RegimenDay[] = [];
  // 30-minute users ease in with 15-minute sessions in week 1.
  const minutesByWeek = (w: number) => (a.minutes === 30 && w === 1 ? 15 : a.minutes);
  for (let week = 1; week <= 4; week++) {
    for (let day = 1; day <= a.daysPerWeek; day++) {
      const i = (week - 1) * a.daysPerWeek + (day - 1);
      // Each day: one primary focus (rotating) plus a secondary.
      const primary = focus[i % focus.length];
      const secondary = focus[(i + 1 + Math.floor(rand() * Math.max(1, focus.length - 1))) % focus.length];
      const dayFocus = [...new Set([primary, secondary])];
      const challenge = challengeFor(a, week);
      const plan = generateSession({
        space: a.space,
        equipment: a.equipment,
        minutes: minutesByWeek(week),
        focus: dayFocus,
        challenge,
        maxDifficulty: maxDifficulty(a),
        seed: seed + i * 7919,
      });
      const id = uid('rday');
      plan.title = `Week ${week} · Day ${day}: ${WEEK_THEMES[week - 1]}`;
      plan.regimenDayId = id;
      days.push({
        id,
        week,
        day,
        theme: WEEK_THEMES[week - 1],
        focus: dayFocus,
        challenge,
        plan,
        cameraExerciseId: day === 1 ? cameraFor(focus, week) : undefined,
      });
    }
  }
  return {
    id: uid('regimen'),
    createdAt: Date.now(),
    weeks: 4,
    daysPerWeek: a.daysPerWeek,
    days,
    pointers: pointersFor(a, name),
    focusSkills: focus,
  };
}

export function nextDay(r: Regimen | null | undefined): RegimenDay | undefined {
  return r?.days.find((d) => !d.completedAt);
}

export function regimenProgress(r: Regimen): { done: number; total: number } {
  return { done: r.days.filter((d) => d.completedAt).length, total: r.days.length };
}

/** Human-readable changes between the first and latest assessment. */
export function assessmentChanges(first: Assessment, latest: Assessment): string[] {
  const out: string[] = [];
  if (JUGGLE_RANK[latest.juggles] > JUGGLE_RANK[first.juggles]) out.push(`Juggling: ${JUGGLE_LABEL[first.juggles]} → ${JUGGLE_LABEL[latest.juggles]} 🎉`);
  if (latest.weakFoot > first.weakFoot) out.push(`Weak foot confidence: ${first.weakFoot}/5 → ${latest.weakFoot}/5 💪`);
  const f = { low: 0, ok: 1, high: 2 };
  if (f[latest.fitness] > f[first.fitness]) out.push(`Fitness: ${first.fitness} → ${latest.fitness} 🏃`);
  const l1 = levelScore(first);
  const l2 = levelScore(latest);
  if (l2 > l1) out.push(`Overall level: ${levelName(l1)} → ${levelName(l2)}`);
  return out;
}

/** Whether the user's usual space/kit supports a skill at all (for the quiz hints). */
export function skillPossible(a: Pick<Assessment, 'space' | 'equipment'>, skill: SkillId): boolean {
  return fittingDrills(a.space, a.equipment).some((d) => d.skills.includes(skill));
}

export function skillLabel(id: SkillId) {
  return SKILLS.find((s) => s.id === id)?.label ?? id;
}

export function drillName(id: string) {
  return DRILL_MAP[id]?.name ?? id;
}
