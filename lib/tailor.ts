/**
 * Fits a program to the player: their position, height and weight.
 *
 * Position decides which skills and drills come up more, and how long the rests are. Height sets the
 * distances in a drill and which strengths to build on. Weight, always seen together with height and
 * build, decides how many hard landings there are, how long the rests are and how much strength work
 * there is. Nothing here judges a body, and nothing is ever about losing or gaining weight.
 */
import { heightText, lengthText, validBody, weightText } from '@/lib/form/body';
import type { Assessment, BodyProfile, Position, Role, SkillId } from '@/lib/types';

export interface RoleInfo {
  id: Role;
  label: string;
  detail: string;
  emoji: string;
  /** The broad group, for everything that doesn't need more than that. */
  group: Position;
  skills: [SkillId, SkillId, SkillId];
  drills: string[];
  /** Midfielders and full backs run all match, so they recover on the move. */
  engine?: boolean;
  /** What the coach changes, in one sentence. */
  why: string;
  pointer: string;
}

export const ROLES: RoleInfo[] = [
  {
    id: 'goalkeeper', label: 'Goalkeeper', detail: 'Saves, catching, starting attacks', emoji: '🧤', group: 'defender',
    skills: ['balance', 'passing', 'speed'],
    drills: ['keeper-set-shuffle', 'keeper-w-catch', 'keeper-wall-saves', 'keeper-low-save', 'keeper-throws', 'header-jumps', 'single-leg-reach', 'shoe-gate-precision'],
    why: 'Keeper drills for footwork, catching, low saves and throws, plus the passing a modern keeper needs.',
    pointer: 'Keepers: get your feet set before every save. Most goals go in because the keeper was still moving.',
  },
  {
    id: 'centre-back', label: 'Centre back', detail: 'Duels, headers, calm passing', emoji: '🛡️', group: 'defender',
    skills: ['defending', 'passing', 'balance'],
    drills: ['shadow-defending', 'header-jumps', 'drop-step-recovery', 'shoe-gate-precision', 'chest-thigh-foot', 'basket-chips', 'plank-shoulder-taps'],
    why: 'More defensive stance, jumping, recovery turns and passing out from the back.',
    pointer: 'Centre backs: stay side-on and patient. Use the camera stance check to see if you’re low and wide enough.',
  },
  {
    id: 'full-back', label: 'Full back', detail: 'Defending wide, running forward', emoji: '🚂', group: 'defender',
    skills: ['defending', 'speed', 'passing'],
    drills: ['side-shuffle-mirror', 'drop-step-recovery', 'shoe-shuttle-sprints', 'speed-dribble-brake', 'pass-and-move-diagonals', 'shadow-defending'],
    engine: true,
    why: 'More one-on-one defending, recovery runs and dribbling at speed.',
    pointer: 'Full backs: defend with your feet first. Shuffle, don’t cross your legs, and show the winger to the outside.',
  },
  {
    id: 'defensive-mid', label: 'Defensive midfielder', detail: 'Winning the ball, simple passing', emoji: '⚓', group: 'midfielder',
    skills: ['passing', 'defending', 'scanning'],
    drills: ['shadow-defending', 'scan-and-pass', 'shoe-gate-precision', 'side-shuffle-mirror', 'wall-two-touch', 'wall-rebound-first-touch'],
    engine: true,
    why: 'More shielding and shuffling, and quick, accurate passes under pressure.',
    pointer: 'Defensive midfielders: look over both shoulders before the ball comes. You play with people behind you.',
  },
  {
    id: 'central-mid', label: 'Central midfielder', detail: 'Passing, vision, box to box', emoji: '🧭', group: 'midfielder',
    skills: ['passing', 'scanning', 'first-touch'],
    drills: ['scan-and-pass', 'pass-and-move-diagonals', 'wall-rebound-first-touch', 'eyes-up-dribble', 'skirting-board-passes', 'croqueta-gate'],
    engine: true,
    why: 'More scanning, first touch and passing on the move.',
    pointer: 'Central midfielders live by scanning. Look over your shoulder before every touch, even when you train alone.',
  },
  {
    id: 'attacking-mid', label: 'Attacking midfielder', detail: 'Creating chances between the lines', emoji: '🪄', group: 'midfielder',
    skills: ['turns', 'scanning', 'shooting'],
    drills: ['croqueta-gate', 'turn-and-shoot', 'scan-and-pass', 'cruyff-turn-line', 'eyes-up-dribble', 'basket-chips', 'hallway-v-pulls'],
    why: 'More turning in tight spaces, seeing the pass early and shooting from distance.',
    pointer: 'Attacking midfielders: receive half-turned, so your first touch already faces the goal.',
  },
  {
    id: 'winger', label: 'Winger', detail: 'Speed, dribbling, beating defenders', emoji: '⚡', group: 'attacker',
    skills: ['close-control', 'speed', 'turns'],
    drills: ['speed-dribble-brake', 'stepover-rhythm', 'inside-outside-snake', 'backpack-box-escape', 'curl-around-bottle', 'roulette-spin', 'bottle-slalom'],
    why: 'More moves at speed, stopping and starting, and finishing after a dribble.',
    pointer: 'Wingers: the move only opens the door. Three fast steps after it are what beat the defender.',
  },
  {
    id: 'striker', label: 'Striker', detail: 'Finishing, movement, holding the ball', emoji: '🎯', group: 'attacker',
    skills: ['shooting', 'turns', 'first-touch'],
    drills: ['turn-and-shoot', 'rebound-finisher', 'backpack-goal-finishing', 'bottle-knockdown', 'shadow-strikes', 'wall-target-volleys', 'penalty-routine'],
    why: 'More finishing: turning and shooting, rebounds and first-time strikes.',
    pointer: 'Strikers: pick your corner before the ball arrives, and finish every dribbling drill with a shot or a pass into a target.',
  },
];

export const roleInfo = (id: Role | undefined) => ROLES.find((r) => r.id === id);
export const readRole = (x: unknown): Role | undefined => ROLES.find((r) => r.id === x)?.id;

/** Lots of hard landings or sharp braking. */
export const HIGH_IMPACT = ['skater-hops', 'line-hops', 'header-jumps', 'high-knees-drive', 'shoe-shuttle-sprints', 'speed-dribble-brake', 'rebound-finisher'];
export const HIGH_IMPACT_CHECKS = ['skater-hops', 'high-knees', 'jump-landing'];
const STRENGTH = ['tempo-squats', 'split-lunges', 'plank-shoulder-taps', 'single-leg-reach'];
/** Long legs: balance, high balls and turning need the most work, and bring the most. */
const TALL = ['chest-thigh-foot', 'drop-and-kill', 'single-leg-reach', 'invisible-ladder', 'cruyff-turn-line', 'toe-taps-sole-rolls'];
/** Close to the ground: quick turns and tight control are the edge. */
const COMPACT = ['hallway-v-pulls', 'cruyff-turn-line', 'croqueta-gate', 'inside-outside-snake', 'backpack-box-escape', 'invisible-ladder'];
/** Until this week, then it builds up. */
export const GENTLE_WEEKS = 8;

export type Frame = 'tall' | 'compact';
export type Load = 'gentle' | 'strength';

/** Only what a workout needs, so it can be kept with the plan. */
export interface Tailor {
  role?: Role;
  frame?: Frame;
  load?: Load;
  /** Past the first weeks: hard landings come back, a few at a time. */
  built?: boolean;
  /** Multiplies the rests. */
  rest: number;
  /** Which day it is, so the position's drills take turns. */
  turn: number;
}

type Answers = Pick<Assessment, 'age' | 'fitness' | 'role' | 'body'>;

const bodyOf = (a: Answers) => (a.body && validBody(a.body) ? a.body : undefined);

/** Children under 12 grow too differently for their height to say anything about how they should play. */
export function frameOf(a: Answers): Frame | undefined {
  const b = bodyOf(a);
  if (!b || a.age === 'u12') return undefined;
  const [low, high] = a.age === 'teen' ? [155, 180] : [165, 185];
  return b.heightCm >= high ? 'tall' : b.heightCm <= low ? 'compact' : undefined;
}

/** Weight for height, with room for muscle. Young players have their own, stricter limits. */
export function loadOf(a: Answers): Load | undefined {
  const b = bodyOf(a);
  if (!b) return undefined;
  const ratio = b.weightKg / (b.heightCm / 100) ** 2;
  const heavy = (a.age === 'u12' ? 24 : a.age === 'teen' ? 28 : 30) + (b.build === 'athletic' ? 4 : 0);
  if (ratio >= heavy) return 'gentle';
  if (a.age !== 'u12' && ratio < (a.age === 'teen' ? 17 : 18.5)) return 'strength';
  return undefined;
}

/** Whether the rests get shorter for a position that never stops running. Not for anyone who needs the rest. */
const runsOn = (a: Answers) => Boolean(roleInfo(a.role)?.engine) && a.fitness !== 'low' && loadOf(a) !== 'gentle' && (a.age === 'teen' || a.age === 'adult');

/** Undefined when there is nothing to go by, so programs from before this stay exactly as they were. */
export function tailorFor(a: Answers, week: number, turn: number): Tailor | undefined {
  const role = readRole(a.role);
  const frame = frameOf(a);
  const load = loadOf(a);
  if (!role && !frame && !load) return undefined;
  const built = week > GENTLE_WEEKS;
  return {
    ...(role ? { role } : {}),
    ...(frame ? { frame } : {}),
    ...(load ? { load } : {}),
    ...(built ? { built } : {}),
    rest: load === 'gentle' ? (built ? 1.15 : 1.35) : runsOn(a) ? 0.75 : 1,
    turn,
  };
}

/** Added to a drill's score when a workout is put together. One matching focus skill is worth 10. */
export function tailorScore(drillId: string, t: Tailor | undefined): number {
  if (!t) return 0;
  let s = 0;
  const own = roleInfo(t.role)?.drills.indexOf(drillId) ?? -1;
  if (own >= 0) s += (own + t.turn) % 2 ? 3 : 8;
  if (drillId.startsWith('keeper-')) s += 8;
  if (t.frame && (t.frame === 'tall' ? TALL : COMPACT).includes(drillId)) s += 4;
  if (t.load === 'strength' && STRENGTH.includes(drillId)) s += 6;
  if (t.load === 'gentle') {
    if (HIGH_IMPACT.includes(drillId)) s -= t.built ? 8 : 30;
    if (STRENGTH.includes(drillId)) s += 3;
  }
  return s;
}

export function tailorRest(seconds: number, t: Tailor | undefined): number {
  return !t || t.rest === 1 ? seconds : Math.max(10, Math.round((seconds * t.rest) / 5) * 5);
}

/** Why a drill is in the workout, in a word or two. */
export function whyDrill(drillId: string, t: Tailor | undefined): string | undefined {
  if (!t) return undefined;
  const role = roleInfo(t.role);
  if (role?.drills.includes(drillId)) return role.label;
  if (t.load && STRENGTH.includes(drillId)) return 'Strength';
  if (t.frame && (t.frame === 'tall' ? TALL : COMPACT).includes(drillId)) return 'Your height';
  return undefined;
}

/** Distances as a share of body height, for drills where the right distance depends on your legs. */
const DISTANCE: Record<string, [number, (d: string) => string]> = {
  'bottle-slalom': [0.3, (d) => `put the markers about ${d} apart`],
  'skater-hops': [0.5, (d) => `hop about ${d} to each side`],
  'split-lunges': [0.45, (d) => `step about ${d} forward`],
  'tempo-squats': [0.23, (d) => `stand with your feet about ${d} apart`],
  'single-leg-reach': [0.4, (d) => `reach about ${d} out`],
  'shadow-defending': [0.35, (d) => `keep your feet about ${d} apart`],
  'side-shuffle-mirror': [0.35, (d) => `keep your feet about ${d} apart`],
  'keeper-set-shuffle': [0.3, (d) => `set your feet about ${d} apart`],
  'invisible-ladder': [0.25, (d) => `picture squares about ${d} wide`],
};

/** The right distance for this player, such as "For your height, put the markers about 55 cm apart." */
export function setupNote(drillId: string, body: BodyProfile | undefined, load?: Load): string | undefined {
  const d = DISTANCE[drillId];
  if (!d || !body || !validBody(body)) return undefined;
  const m = (body.heightCm / 100) * d[0] * (load === 'gentle' && drillId === 'skater-hops' ? 0.7 : 1);
  return `For your height, ${d[1](lengthText(body.units === 'metric' ? Math.round(m * 20) / 20 : m, body))}.`;
}

/** Skills that this body gains the most from, after the player's own goals. */
export function bodySkills(a: Answers): SkillId[] {
  const frame = frameOf(a);
  return [...(loadOf(a) ? (['balance'] as const) : []), ...(frame === 'tall' ? (['balance', 'turns'] as const) : frame === 'compact' ? (['turns', 'close-control'] as const) : [])];
}

export interface Reason {
  id: 'position' | 'height' | 'weight';
  icon: string;
  title: string;
  /** What it changed, or why to fill it in. */
  text: string;
  missing?: boolean;
}

/** What the coach did with each of the three, in plain words. */
export function tailoring(a: Answers): Reason[] {
  const role = roleInfo(a.role);
  const b = bodyOf(a);
  const frame = frameOf(a);
  const load = loadOf(a);
  const aerial = a.role === 'striker' || a.role === 'centre-back' || a.role === 'goalkeeper';
  const spacing = 'Distances in drills, like marker gaps and step length, are worked out for you.';
  return [
    role
      ? { id: 'position', icon: 'football', title: role.label, text: `${role.why}${runsOn(a) ? ' Rests are shorter, because you run all match.' : ''}` }
      : { id: 'position', icon: 'football', title: 'Position', text: 'Pick one to get its drills and skills every week.', missing: true },
    b
      ? {
          id: 'height', icon: 'resize', title: heightText(b),
          text: frame === 'tall'
            ? `${spacing} Extra balance, turning and high-ball work${aerial ? ' helps you win the ball in the air and stay sharp on the ground' : ' helps long legs stay quick'}.`
            : frame === 'compact'
              ? `${spacing} Extra turns and tight control make the most of being close to the ground.`
              : spacing,
        }
      : { id: 'height', icon: 'resize', title: 'Height', text: 'Sets the distances in your drills.', missing: true },
    b
      ? {
          id: 'weight', icon: 'barbell', title: weightText(b.weightKg, b),
          text: load === 'gentle'
            ? `Fewer hard landings and longer rests for the first ${GENTLE_WEEKS} weeks, to look after your knees and ankles. Jumps come back bit by bit after that.`
            : load === 'strength'
              ? 'Extra squats, lunges and planks, so you’re hard to push off the ball.'
              : 'The normal rests and jumps suit you, so those stay as they are.',
        }
      : { id: 'weight', icon: 'barbell', title: 'Weight', text: 'Sets how many jumps, how much rest and how much strength work you get.', missing: true },
  ];
}

export interface Fit {
  role?: Role;
  /** Only looked at without a role. Left out, it stays what it was. */
  position?: Position;
  body?: BodyProfile;
}

/** Whether a program was built for this body and position. */
export function sameFit(a: Fit | undefined, b: Fit): boolean {
  const key = (f: Fit | undefined) => JSON.stringify([f?.role ?? null, f?.body ? [f.body.heightCm, f.body.weightKg, f.body.build, f.body.foot, f.body.units] : null]);
  return key(a) === key(b);
}
