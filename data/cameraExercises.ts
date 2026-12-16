import type { SkillId } from '@/lib/types';

export type AnalyzerKind = 'quick-feet' | 'high-knees' | 'skater-hops' | 'jump-landing' | 'defensive-stance' | 'squats' | 'single-leg-balance' | 'plank';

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
  /** The part of the game it stands for in the full assessment. */
  area: string;
  /** One line shown while getting into position. */
  brief: string;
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
    area: 'Foot speed',
    brief: 'Face the camera. Tap your feet alternately as fast as you can.',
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
    area: 'Side-to-side power',
    brief: 'Face the camera. Leap sideways foot to foot and freeze each landing.',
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
    area: 'Defending',
    brief: 'Face the camera. Stay low and wide, and shuffle side to side.',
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
    area: 'Balance',
    brief: 'Face the camera. Lift one foot and hold. Switch legs when you like.',
  },
  {
    id: 'high-knees',
    name: 'High Knees',
    summary: 'Sprint on the spot with your knees up. The camera counts lifts and checks how high your knees come.',
    seconds: 30,
    repLabel: 'lifts',
    skills: ['speed', 'balance'],
    drillIds: ['high-knees-drive'],
    setup: ['Phone 2–3 m away at waist height, facing you, full body in frame.', 'Clear the floor and use good light.'],
    howTo: ['Stand tall for the countdown.', 'Run on the spot and bring each knee up to hip height.', 'Stay tall: don’t lean back to get your knees up.'],
    scoring: 'Scores the share of lifts that reach hip height, and flags a slow tempo.',
    area: 'Sprint form',
    brief: 'Face the camera. Run on the spot with your knees up to your hips.',
  },
  {
    id: 'jump-landing',
    name: 'Jump & Land',
    summary: 'Jump as if for a header and land softly. The camera checks every landing for bent knees that stay over your toes.',
    seconds: 30,
    repLabel: 'jumps',
    skills: ['balance', 'speed'],
    drillIds: ['header-jumps'],
    setup: ['Phone 3 m away at waist height, facing you, full body in frame.', 'Leave space above your head and wear shoes on a hard floor.'],
    howTo: ['Stand tall for the countdown.', 'Jump up with both feet, as if to head a ball.', 'Land on both feet with bent knees, pause for a second, then go again.'],
    scoring: 'Counts jumps and scores each landing. Straight legs and knees falling inward are flagged.',
    area: 'Landing',
    brief: 'Face the camera. Jump, land softly on both feet, pause, repeat.',
  },
  {
    id: 'squats',
    name: 'Squat Strength',
    summary: 'Steady bodyweight squats. The camera counts full ones and tells you when you stop short.',
    seconds: 30,
    repLabel: 'squats',
    skills: ['balance'],
    drillIds: ['tempo-squats'],
    setup: ['Phone 2–3 m away at waist height, full body in frame.', 'Turn slightly to one side so your knee bend is easy to see.'],
    howTo: ['Stand with your feet shoulder-width apart.', 'Sit down and back until your thighs are close to level, chest up.', 'Push the floor away and stand fully tall.'],
    scoring: 'Scores the share of squats that go deep enough.',
    area: 'Leg strength',
    brief: 'Turn slightly side-on. Full squats, chest up.',
  },
  {
    id: 'plank',
    name: 'Plank Hold',
    summary: 'A forearm plank, filmed from the side. The camera times your hold and watches your hips.',
    seconds: 30,
    repLabel: 'reps',
    skills: ['balance'],
    drillIds: ['plank-shoulder-taps'],
    setup: ['Put the phone on the floor or a low step, 2–3 m away.', 'Lie side-on so your head and feet are both in the picture.'],
    howTo: ['Forearms on the floor, elbows under your shoulders.', 'Lift up so your body makes one straight line.', 'Hold and keep breathing. Rest if your back hurts.'],
    scoring: 'Scores the share of time you hold a straight line. Low or high hips are flagged.',
    area: 'Core strength',
    brief: 'Phone low, side-on. Hold a straight line on your forearms.',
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
  'low-knees': { title: 'Knees not high enough', advice: 'Drive each knee up to hip height. High knees mean longer, faster strides when you sprint.', drillId: 'high-knees-drive' },
  'knees-in': { title: 'Knees falling inward', advice: 'Push your knees out over your toes as you land. It protects your knees when you come down from a header.', drillId: 'header-jumps' },
  'loud-landing': { title: 'Landing on straight legs', advice: 'Bend your knees as your feet touch down, so the landing is quiet.', drillId: 'header-jumps' },
  'squat-deeper': { title: 'Squats too shallow', advice: 'Sit back as if into a low chair until your thighs are close to level.', drillId: 'tempo-squats' },
  'hips-low': { title: 'Hips sagging', advice: 'Squeeze your stomach and glutes to lift your hips into line.', drillId: 'plank-shoulder-taps' },
  'hips-high': { title: 'Hips too high', advice: 'Lower your hips until your shoulders, hips and ankles make one line.', drillId: 'plank-shoulder-taps' },
  sway: { title: 'Swaying', advice: 'Fix your eyes on a point at head height and grip the floor with your standing foot.', drillId: 'skater-hops' },
};
