import type { TrackKind } from '@/lib/pose/workout';

/** The movements the 3D form coach records on purpose. */
export type MoveId = 'strike' | 'juggle' | 'jump' | 'squat' | 'run';

/** Everything a saved video can be judged as. The extra ones come from camera checks and workouts. */
export type FilmKind = MoveId | 'quick' | 'skater' | 'stance' | 'balance' | 'plank' | 'free';

export interface Move {
  id: MoveId;
  name: string;
  icon: string;
  summary: string;
  seconds: number;
  /** Asks which foot, and compares strong with weak. */
  oneFoot: boolean;
  followsBall: boolean;
  /** Where to put the phone. */
  film: string;
  /** What to do once it says go. */
  task: string;
  repLabel: string;
  /** The same for just one. */
  oneRep: string;
}

export const MOVES: Move[] = [
  {
    id: 'strike',
    name: 'Shot or long pass',
    icon: 'football',
    summary: 'Plant foot, backswing, body position and follow-through.',
    seconds: 8,
    oneFoot: true,
    followsBall: true,
    film: 'Phone to your side, on the side of your kicking leg, about 3 m away.',
    task: 'Take 1 to 3 kicks across the picture. No ball or no space? Kick a rolled-up sock, or swing without one.',
    repLabel: 'kicks',
    oneRep: 'kick',
  },
  {
    id: 'juggle',
    name: 'Juggling',
    icon: 'sync',
    summary: 'Standing leg, foot lift, posture and how even your feet are.',
    seconds: 12,
    oneFoot: false,
    followsBall: true,
    film: 'Phone in front of you, about 2.5 m away. Good light helps it see the ball.',
    task: 'Juggle on the spot. Socks are fine.',
    repLabel: 'touches',
    oneRep: 'touch',
  },
  {
    id: 'jump',
    name: 'Jump and land',
    icon: 'arrow-up-circle',
    summary: 'Jump height, soft landing, knees in line.',
    seconds: 10,
    oneFoot: false,
    followsBall: false,
    film: 'Phone in front of you, about 3 m away, with room above your head.',
    task: 'Jump as high as you can, land softly and hold it for a second. Do 3 jumps.',
    repLabel: 'jumps',
    oneRep: 'jump',
  },
  {
    id: 'squat',
    name: 'Squat',
    icon: 'barbell',
    summary: 'Depth, knees, back angle and even weight on both legs.',
    seconds: 14,
    oneFoot: false,
    followsBall: false,
    film: 'Phone at an angle in front of you, about 2.5 m away.',
    task: 'Do 4 slow squats, as deep as feels comfortable.',
    repLabel: 'squats',
    oneRep: 'squat',
  },
  {
    id: 'run',
    name: 'Running form',
    icon: 'walk',
    summary: 'Knee lift, step rate, posture and arms.',
    seconds: 8,
    oneFoot: false,
    followsBall: false,
    film: 'Phone to your side, about 3 m away.',
    task: 'Run on the spot at a fast pace.',
    repLabel: 'steps',
    oneRep: 'step',
  },
];

export const MOVE_MAP = Object.fromEntries(MOVES.map((m) => [m.id, m])) as Record<MoveId, Move>;

/** How to name and count what was seen in each kind of video. */
export const FILMS: Record<FilmKind, Pick<Move, 'name' | 'icon' | 'repLabel' | 'oneRep'>> = {
  ...MOVE_MAP,
  quick: { name: 'Quick feet', icon: 'footsteps', repLabel: 'taps', oneRep: 'tap' },
  skater: { name: 'Side-to-side hops', icon: 'swap-horizontal', repLabel: 'hops', oneRep: 'hop' },
  stance: { name: 'Defending stance', icon: 'shield', repLabel: 'changes of direction', oneRep: 'change of direction' },
  balance: { name: 'Single-leg balance', icon: 'body', repLabel: 'holds', oneRep: 'hold' },
  plank: { name: 'Plank', icon: 'remove', repLabel: 'holds', oneRep: 'hold' },
  free: { name: 'Movement', icon: 'walk', repLabel: 'steps', oneRep: 'step' },
};

const TRACKED: Record<TrackKind, FilmKind> = {
  'quick-feet': 'quick',
  'high-knees': 'run',
  'skater-hops': 'skater',
  'jump-landing': 'jump',
  'defensive-stance': 'stance',
  squats: 'squat',
  'single-leg-balance': 'balance',
  plank: 'plank',
  juggling: 'juggle',
  touches: 'free',
  movement: 'free',
};

/** Counted like these live, but too different to judge as them in 3D: lunges bend one leg at a time, catches stop the juggling. */
const DIFFERENT = ['split-lunges', 'thigh-catch-juggle', 'chest-thigh-foot', 'walking-juggles'];

/** How to judge a drill, test or check that the live camera follows as `kind`. */
export const filmKind = (kind: TrackKind, drillId?: string): FilmKind => (drillId && DIFFERENT.includes(drillId) ? 'free' : TRACKED[kind]);

/** Short names of what to fix, for lists of past checks. */
export const FORM_ISSUES: Record<string, string> = {
  'f-speed': 'Leg speed',
  'f-backswing': 'Backswing',
  'f-plant-knee': 'Standing leg',
  'f-follow': 'Follow-through',
  'f-arm': 'Balance arm',
  'f-lean': 'Body over the ball',
  'f-plant-ball': 'Plant foot position',
  'f-jump': 'Jump height',
  'f-landing': 'Soft landing',
  'f-even-legs': 'Using both legs evenly',
  'f-knees-in': 'Knees falling in',
  'f-depth': 'Squat depth',
  'f-squat-lean': 'Chest up',
  'f-heels': 'Heels down',
  'f-steps': 'Step rate',
  'f-knee-lift': 'Knee lift',
  'f-arms': 'Arms',
  'f-even-knees': 'Even knee lift',
  'f-run-lean': 'Posture',
  'f-stand-knee': 'Standing leg',
  'f-touch-height': 'Touch height',
  'f-side-lean': 'Upper body balance',
  'f-weak-share': 'Weaker foot',
  'f-drift': 'Staying on the spot',
  'f-tempo': 'Quicker feet',
  'f-soft-knees': 'Soft knees',
  'f-posture': 'Posture',
  'f-hop-width': 'Wider hops',
  'f-hop-land': 'Soft landing',
  'f-hop-still': 'Steady landing',
  'f-stance-low': 'Staying low',
  'f-stance-wide': 'Feet width',
  'f-hips-level': 'Level hips',
  'f-sway': 'Swaying',
  'f-body-line': 'Straight body line',
  'f-head-line': 'Head in line',
};

/** How 3D recordings are listed among the other form checks. */
export const formCheckId = (id: MoveId) => `3d-${id}`;
export const moveOfCheck = (exerciseId: string): Move | undefined => (exerciseId.startsWith('3d-') ? MOVE_MAP[exerciseId.slice(3) as MoveId] : undefined);
