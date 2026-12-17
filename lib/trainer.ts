import { CAMERA_EXERCISES } from '@/data/cameraExercises';
import { DRILL_MAP } from '@/data/drills';
import { seededRandom, uid } from '@/lib/random';
import { generateSession, fittingDrills, kitFor } from '@/lib/sessionGenerator';
import { SKILLS } from '@/constants/options';
import { bodySkills, frameOf, GENTLE_WEEKS, HIGH_IMPACT_CHECKS, loadOf, roleInfo, setupNote, tailorFor, type Fit } from '@/lib/tailor';
import type { Assessment, Challenge, Difficulty, JuggleBand, Regimen, RegimenDay, SessionPlan, SkillId } from '@/lib/types';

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

/** Ordered focus list: chosen goals, the position's main skill, weak spots, what suits the body, then the rest of the position's skills. */
export function focusSkills(a: Assessment): SkillId[] {
  const seen = new Set<SkillId>();
  const out: SkillId[] = [];
  const [main, ...rest] = roleInfo(a.role)?.skills ?? [];
  for (const s of [...a.goals, ...(main ? [main] : []), ...weaknesses(a), ...bodySkills(a), ...(main ? rest : POSITION_SKILLS[a.position])]) {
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
  const weak = a.body?.foot === 'right' ? 'left' : a.body?.foot === 'left' ? 'right' : '';
  if (a.weakFoot <= 2) p.push(`Your weak foot${weak ? `, the ${weak} one,` : ''} is your biggest opportunity. Every session includes weak-foot reps. Expect it to feel awkward for 2–3 weeks: that’s the learning happening.`);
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
  const role = roleInfo(a.role);
  if (role) p.push(role.pointer);
  const frame = frameOf(a);
  if (frame === 'tall') p.push('Long legs turn best from low hips. Bend your knees more than feels natural, and take one extra small step before you turn.');
  if (frame === 'compact') p.push('Being close to the ground makes you quick to turn. Get your body between the ball and the defender before they can lean on you.');
  if (loadOf(a) === 'gentle') p.push('Land quietly: knees soft, feet under your hips. If a joint hurts, skip the jumps that day and swap the drill.');
  if (loadOf(a) === 'strength') p.push('Strength wins duels. Do the squats, lunges and planks slowly and with control, even on days you would rather play.');
  if (!role && a.position === 'attacker') p.push('Attackers win games in the box: finish every dribbling drill with a shot or a pass into a target.');
  if (!role && a.position === 'midfielder') {
    const cue = !kit.anyBall ? 'change of direction' : kit.wall ? 'wall pass' : 'touch';
    p.push(`Midfielders live by scanning. Look over your shoulder before every ${cue}, even when training alone.`);
  }
  if (!role && a.position === 'defender') p.push('Defending is footwork and patience. The camera stance check will tell you if you’re low and wide enough.');
  if (a.age === 'u12') p.push('Keep sessions fun and short. Stop when your technique gets sloppy, and always train with a grown-up nearby for the sprint drills.');
  if (a.age === '35plus') p.push('Warm up for 3–5 minutes before every session and build intensity gradually to protect hamstrings and calves.');
  if (a.daysPerWeek >= 5) p.push(`${a.daysPerWeek} days a week is a big commitment. Keep at least one easy day, and sleep counts as training.`);
  if (a.minutes <= 5) p.push('5-minute sessions work if they’re daily: consistency beats long, rare sessions.');
  p.push('Use the camera form checks each week: they spot habits you can’t feel yourself.');
  return p;
}

/** Long programs get harder: one level up for every 12 weeks of training. */
function levelAt(a: Assessment, week: number): number {
  return Math.min(10, levelScore(a) + Math.floor((week - 1) / 12));
}

/** Programs run in 4-week blocks (see WEEK_THEMES). Returns 0..3; the last week is always the test week. */
function phaseOf(week: number, weeks: number): number {
  return week === weeks ? 3 : (week - 1) % 4;
}

function challengeFor(a: Assessment, week: number, weeks: number): Challenge {
  const careful = a.age === 'u12' || a.age === '35plus' || (loadOf(a) === 'gentle' && week <= GENTLE_WEEKS);
  const lvl = levelAt(a, week);
  const phase = phaseOf(week, weeks);
  if (phase === 0) return lvl >= 7 ? 'balanced' : 'easy';
  if (phase === 1) return 'balanced';
  if (phase === 2) return careful ? 'balanced' : 'hard';
  return lvl >= 4 && !careful ? 'hard' : 'balanced';
}

function maxDifficulty(a: Assessment, week: number): Difficulty {
  return levelAt(a, week) <= 2 ? 'Intermediate' : 'Advanced';
}

/** Pick a camera exercise that suits the user's focus (balance/speed/defending), rotating weekly. */
function cameraFor(a: Assessment, focus: SkillId[], week: number): string {
  const gentle = loadOf(a) === 'gentle' && week <= GENTLE_WEEKS;
  const ranked = CAMERA_EXERCISES.filter((e) => !gentle || !HIGH_IMPACT_CHECKS.includes(e.id)).sort((x, y) => y.skills.filter((s) => focus.includes(s)).length - x.skills.filter((s) => focus.includes(s)).length);
  return ranked[(week - 1) % ranked.length].id;
}

/**
 * The schedule, without the workouts: a 4-year program has over 1,000 days, and storing every
 * workout would not fit in one Firestore document (1 MB). planFor() rebuilds them from the seed.
 */
function buildDays(regimenId: string, a: Assessment, seed: number, weeks: number): RegimenDay[] {
  const rand = seededRandom(seed);
  const focus = focusSkills(a);
  const own = roleInfo(a.role)?.skills;
  const days: RegimenDay[] = [];
  for (let week = 1; week <= weeks; week++) {
    for (let day = 1; day <= a.daysPerWeek; day++) {
      const i = (week - 1) * a.daysPerWeek + (day - 1);
      // Each day: one primary focus (rotating) plus a secondary.
      const primary = focus[i % focus.length];
      let secondary = focus[(i + 1 + Math.floor(rand() * Math.max(1, focus.length - 1))) % focus.length];
      // Every week has a day for the position, however many goals there are.
      if (own && day === 2) secondary = own[(week - 1) % 3] === primary ? own[week % 3] : own[(week - 1) % 3];
      days.push({
        id: `${regimenId}-${week}-${day}`,
        week,
        day,
        theme: WEEK_THEMES[phaseOf(week, weeks)],
        focus: [...new Set([primary, secondary])],
        challenge: challengeFor(a, week, weeks),
        cameraExerciseId: day === 1 ? cameraFor(a, focus, week) : undefined,
      });
    }
  }
  return days;
}

/** The workout for one day of a program. The same day always gives the same drills. */
export function planFor(r: Regimen, d: RegimenDay): SessionPlan {
  if (d.plan) return d.plan;
  const a = r.assessment;
  if (!a) throw new Error('Program has no answers to build workouts from');
  const i = (d.week - 1) * r.daysPerWeek + (d.day - 1);
  const plan = generateSession({
    space: a.space,
    equipment: a.equipment,
    // 30-minute users ease in with 15-minute sessions in week 1.
    minutes: a.minutes === 30 && d.week === 1 ? 15 : a.minutes,
    focus: d.focus,
    challenge: d.challenge,
    maxDifficulty: maxDifficulty(a, d.week),
    seed: (r.seed ?? r.createdAt) + i * 7919,
    tailor: tailorFor(a, d.week, i),
  });
  const load = loadOf(a);
  const blocks = plan.blocks.map((b) => {
    const note = setupNote(b.drillId, a.body, load);
    return note ? { ...b, note } : b;
  });
  return { ...plan, blocks, title: `Week ${d.week} · Day ${d.day}: ${d.theme}`, regimenDayId: d.id };
}

/** Builds a progressive program (4 weeks to 4 years) from an assessment. */
export function generateRegimen(a: Assessment, name?: string, seed = Date.now()): Regimen {
  const id = uid('regimen');
  const weeks = a.weeks ?? 4;
  return {
    id,
    createdAt: Date.now(),
    seed,
    assessment: a,
    weeks,
    daysPerWeek: a.daysPerWeek,
    days: buildDays(id, a, seed, weeks),
    pointers: pointersFor(a, name),
    focusSkills: focusSkills(a),
  };
}

/** Shortest length that keeps every finished day. */
export function minWeeks(r: Regimen): number {
  return r.days.reduce((m, d) => (d.completedAt || d.cameraDoneAt ? Math.max(m, d.week) : m), 1);
}

/** Make a program longer or shorter. Finished days are always kept. */
export function resizeRegimen(r: Regimen, weeks: number, latest: Assessment): Regimen {
  if (weeks === r.weeks || weeks < minWeeks(r)) return r;
  const assessment = { ...(r.assessment ?? latest), daysPerWeek: r.daysPerWeek, weeks };
  const seed = r.seed ?? r.createdAt;
  const old = new Map(r.days.map((d) => [`${d.week}-${d.day}`, d]));
  const days = buildDays(r.id, assessment, seed, weeks).map((d) => {
    const o = old.get(`${d.week}-${d.day}`);
    return o && (o.completedAt || o.cameraDoneAt || o.plan) ? o : d;
  });
  return { ...r, weeks, seed, assessment, days, updatedAt: Date.now() };
}

/** Fit a program to a new position or body. Finished days stay finished; the workouts still to come change. */
export function refitRegimen(r: Regimen, latest: Assessment, fit: Fit, name?: string): Regimen {
  const { role: _role, body: _body, ...answers } = r.assessment ?? latest;
  const assessment: Assessment = {
    ...answers,
    daysPerWeek: r.daysPerWeek,
    weeks: r.weeks,
    position: roleInfo(fit.role)?.group ?? fit.position ?? answers.position,
    ...(fit.role ? { role: fit.role } : {}),
    ...(fit.body ? { body: fit.body } : {}),
  };
  const seed = r.seed ?? r.createdAt;
  const old = new Map(r.days.map((d) => [`${d.week}-${d.day}`, d]));
  const days = buildDays(r.id, assessment, seed, r.weeks).map((d) => {
    const o = old.get(`${d.week}-${d.day}`);
    // Keeping the ids lets devices that sync match up the days.
    return !o ? d : o.completedAt || o.cameraDoneAt ? o : { ...d, id: o.id };
  });
  return { ...r, seed, assessment, days, pointers: pointersFor(assessment, name), focusSkills: focusSkills(assessment), updatedAt: Date.now() };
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
