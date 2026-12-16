import type { SkillId } from '@/lib/types';

export type AnalyzerKind = 'quick-feet' | 'skater-hops' | 'defensive-stance' | 'single-leg-balance';

export interface CameraExercise {
  id: AnalyzerKind;
  name: string;
  summary: string;
  seconds: number;
  repLabel: string;
  skills: SkillId[];
  /** Related drills in the library. */
  drillIds: string[];
  setup: string[];
  howTo: string[];
  /** What the camera scores, shown before starting. */
  scoring: string;
}

export const CAMERA_EXERCISES: CameraExercise[] = [
  {
    id: 'quick-feet',
    name: 'Quick Feet Taps',
    summary: 'Fast alternating foot taps. The camera counts taps, measures your tempo and checks your knees and arms.',
    seconds: 30,
    repLabel: 'taps',
    skills: ['speed', 'close-control'],
    drillIds: ['toe-taps-sole-rolls', 'invisible-ladder'],
    setup: ['Prop your phone 2–3 m away at waist height, facing you.', 'Your whole body, head to feet, must be in the picture.', 'Clear the floor and use good light.'],
    howTo: ['Stand tall for the countdown.', 'Tap your feet alternately as fast as you can, as if a ball is in front of you.', 'Stay on the balls of your feet with soft knees, pumping your arms.'],
    scoring: 'Counts each foot lift, tracks taps per second, and flags straight knees, a slow tempo and still arms.',
  },
  {
    id: 'skater-hops',
    name: 'Skater Hops',
    summary: 'Side-to-side single-leg hops. Every landing is checked for knee position, absorption and balance.',
    seconds: 40,
    repLabel: 'hops',
    skills: ['balance', 'speed'],
    drillIds: ['skater-hops'],
    setup: ['Phone 3 m away, facing you, full body in frame.', 'You need about 2 m of space side to side.'],
    howTo: ['Stand tall for the countdown.', 'Leap sideways from one foot, land on the other and freeze for a second.', 'Land with a bent knee pointing over your toes.'],
    scoring: 'Counts hops and scores each landing: knee caving inward, stiff legs and wobbling are flagged.',
  },
  {
    id: 'defensive-stance',
    name: 'Defensive Stance & Shuffle',
    summary: 'Hold a low, wide defending stance while shuffling side to side. The camera checks depth, width and posture.',
    seconds: 40,
    repLabel: 'shuffles',
    skills: ['defending', 'speed'],
    drillIds: ['shadow-defending'],
    setup: ['Phone 3 m away, facing you, full body in frame.', 'About 2–3 m of space to shuffle side to side.'],
    howTo: ['Stand tall for the countdown.', 'Drop into a defending stance: knees bent, feet wider than shoulders, chest up.', 'Shuffle 2–3 steps one way, then back, without crossing your feet.'],
    scoring: 'Scores the share of time you are in a good stance and counts direction changes.',
  },
  {
    id: 'single-leg-balance',
    name: 'Single-Leg Balance',
    summary: 'Hold on one leg. The camera times your holds and watches for hip drop and sway.',
    seconds: 45,
    repLabel: '3-sec holds',
    skills: ['balance'],
    drillIds: ['skater-hops'],
    setup: ['Phone 2–3 m away, facing you, full body in frame.', 'Stand near a wall in case you need it.'],
    howTo: ['Stand tall for the countdown.', 'Lift one foot (knee up, like controlling a ball) and hold.', 'Switch legs whenever you like. Every 3 seconds held counts as a rep.'],
    scoring: 'Times your holds and scores how still and level your hips stay.',
  },
];

export const CAMERA_MAP: Record<string, CameraExercise> = Object.fromEntries(CAMERA_EXERCISES.map((e) => [e.id, e]));

/** Post-session advice for each issue, with the drill that best fixes it. */
export const ISSUE_ADVICE: Record<string, { title: string; advice: string; drillId?: string }> = {
  'stiff-knees': { title: 'Straight, stiff legs', advice: 'Soft knees let you react and change direction. Imagine sitting slightly on a high stool.', drillId: 'invisible-ladder' },
  'slow-tempo': { title: 'Tempo dropped', advice: 'Shorter, lighter contacts are faster than big ones. Aim for 3+ taps per second.', drillId: 'toe-taps-sole-rolls' },
  'still-arms': { title: 'Arms not working', advice: 'Arms drive your feet. Pump them like a sprinter and your feet speed up.', drillId: 'invisible-ladder' },
  'knee-cave': { title: 'Knee caving in on landing', advice: 'Push the landing knee out over your little toes. This protects your ACL and gives a stronger base.', drillId: 'skater-hops' },
  'wobbly-landing': { title: 'Wobbly landings', advice: 'Freeze each landing for one full second before the next hop. Balance first, speed later.', drillId: 'skater-hops' },
  'stiff-landing': { title: 'Landing with a straight leg', advice: 'Land softly through the ankle, knee and hip, like a spring. It is quieter and safer.', drillId: 'skater-hops' },
  'too-high': { title: 'Stance too tall', advice: 'Defenders who stand tall get beaten by the first touch. Bend your knees until your thighs feel it.', drillId: 'shadow-defending' },
  'too-low': { title: 'Stance too deep', advice: 'Too deep and you can’t push off. Stay in a quarter-squat, springy and ready.', drillId: 'shadow-defending' },
  'narrow-stance': { title: 'Feet too narrow', advice: 'A wider base (a bit beyond shoulder width) keeps you balanced when the attacker changes direction.', drillId: 'shadow-defending' },
  'too-wide': { title: 'Feet too wide', advice: 'Too wide and you can’t move quickly. Bring your feet back to just beyond shoulder width.', drillId: 'shadow-defending' },
  'chest-down': { title: 'Chest dropping', advice: 'Keep your chest up and eyes on the ball and the attacker’s hips. Bending at the waist kills balance.', drillId: 'shadow-defending' },
  'hip-drop': { title: 'Hip dropping', advice: 'Squeeze the glute of your standing leg to keep the hips level. That stability powers every pass and shot.', drillId: 'skater-hops' },
  sway: { title: 'Swaying', advice: 'Fix your eyes on a point at head height and grip the floor with your standing foot.', drillId: 'skater-hops' },
};
