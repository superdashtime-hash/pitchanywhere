import type { BallStats } from '@/lib/ball/touches';
import type { Tailor } from '@/lib/tailor';

export type SpaceId = 'hallway' | 'living' | 'driveway' | 'park' | 'wall';
export type EquipmentId = 'ball' | 'soft' | 'markers' | 'wall' | 'none';
export type CategoryId = 'touch' | 'dribbling' | 'passing' | 'shooting' | 'fitness';
export type Difficulty = 'Beginner' | 'Intermediate' | 'Advanced';
export type SizeClass = 'hallway' | 'living' | 'driveway' | 'park';
export type SkillId =
  | 'first-touch'
  | 'juggling'
  | 'close-control'
  | 'turns'
  | 'weak-foot'
  | 'passing'
  | 'shooting'
  | 'scanning'
  | 'speed'
  | 'balance'
  | 'defending';
/** How hard the generator should push: set by the user or by post-session feedback. */
export type Challenge = 'easy' | 'balanced' | 'hard';

/** Coordinates live in a 100 x 60 diagram viewBox. */
export type Point = [number, number];

export type DiagramObjectKind = 'player' | 'ball' | 'marker' | 'wall' | 'goal' | 'zone';

export interface DiagramObject {
  kind: DiagramObjectKind;
  x: number;
  y: number;
  /** Width/height for wall, goal and zone. */
  w?: number;
  h?: number;
  /** Short on-pitch label, e.g. "Shoe". */
  label?: string;
  /** Shown when the object is tapped. */
  note?: string;
}

export interface DiagramPath {
  kind: 'run' | 'ball';
  points: Point[];
  label?: string;
  /** Animation step. Paths with the same step play together; steps play in order. Default 0. */
  step?: number;
  /** Lofted ball: rises and falls on each segment in the animation. */
  air?: boolean;
}

export interface DrillDiagram {
  objects: DiagramObject[];
  paths: DiagramPath[];
}

export interface DrillNeeds {
  /** Needs something to kick (regulation ball or a soft substitute). */
  ball: boolean;
  /** Needs makeshift cones (bottles, shoes, backpacks). */
  markers: boolean;
  /** Needs a wall or curb to rebound off. */
  wall: boolean;
}

export interface Drill {
  id: string;
  name: string;
  category: CategoryId;
  difficulty: Difficulty;
  summary: string;
  minSpace: SizeClass;
  needs: DrillNeeds;
  /** Too risky indoors with a regulation ball: requires the soft substitute when inside. */
  indoorNeedsSoftBall?: boolean;
  /** Only works with socks / a tennis ball / paper, wherever you are. */
  needsSoftBall?: boolean;
  substitutionTip: string;
  cues: string[];
  mistakes: string[];
  /** Default interval structure. */
  workSeconds: number;
  restSeconds: number;
  sets: number;
  /** What the rep counter counts, e.g. "touches". */
  repLabel: string;
  diagram: DrillDiagram;
  /** Skills this drill trains (used for skill focus, filters and skill meters). */
  skills: SkillId[];
  /** Why this drill matters in a real match. */
  purpose: string;
  /** Regression: how to make it easier. */
  easier: string;
  /** Progression: how to make it harder. */
  harder: string;
  /** Only put in programs of players in this position. Everyone can still pick it in the library. */
  role?: Role;
}

export type BaseDrill = Omit<Drill, 'skills' | 'purpose' | 'easier' | 'harder'>;

export interface SessionBlock {
  drillId: string;
  sets: number;
  workSeconds: number;
  restSeconds: number;
  role: 'warmup' | 'main' | 'finisher';
  /** Set-up that depends on the player, such as how far apart to put the markers. */
  note?: string;
}

export interface SessionPlan {
  id: string;
  title: string;
  createdAt: number;
  space?: SpaceId;
  equipment?: EquipmentId[];
  minutes: number;
  focus?: SkillId[];
  challenge?: Challenge;
  /** Set when the plan is a day of the personal trainer program. */
  regimenDayId?: string;
  /** What it was fitted to, so a swapped drill fits too. */
  tailor?: Tailor;
  blocks: SessionBlock[];
}

export interface SessionLog {
  id: string;
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  finishedAt: number;
  seconds: number;
  xp: number;
  reps: number;
  drillIds: string[];
  categories: CategoryId[];
  usedSoftBall: boolean;
  usedWall: boolean;
  /** Ball touches the camera saw. */
  ball?: BallStats;
}

export interface ProgressState {
  version: 1;
  sessions: SessionLog[];
  favorites: string[];
  completedChallenges: string[];
  bonusXp: number;
  /** Camera form-check results. */
  formChecks?: FormCheckLog[];
}

// ───────────────────────── Personal trainer ─────────────────────────

export type Experience = 'new' | 'casual' | 'team' | 'competitive';
export type AgeGroup = 'u12' | 'teen' | 'adult' | '35plus';
export type Position = 'attacker' | 'midfielder' | 'defender' | 'unsure';
/** The exact position. `position` keeps the broad group next to it. */
export type Role = 'goalkeeper' | 'centre-back' | 'full-back' | 'defensive-mid' | 'central-mid' | 'attacking-mid' | 'winger' | 'striker';
export type JuggleBand = '0-5' | '6-20' | '21-50' | '50+';
export type FitnessBand = 'low' | 'ok' | 'high';

/** Answers to the trainer questionnaire. */
export interface Assessment {
  takenAt: number;
  experience: Experience;
  age: AgeGroup;
  position: Position;
  /** Preferred position. Missing when the player has none, or on answers saved before this was a choice. */
  role?: Role;
  /** Height, weight and so on when the program was made. */
  body?: BodyProfile;
  goals: SkillId[];
  juggles: JuggleBand;
  /** 1 (can't use it) … 5 (as good as my strong foot). */
  weakFoot: number;
  fitness: FitnessBand;
  daysPerWeek: number;
  minutes: number;
  space: SpaceId;
  equipment: EquipmentId[];
  /** Program length. Missing on answers saved before this was a choice (= 4). */
  weeks?: number;
}

/** What the form coach needs to know about the player's body. */
export interface BodyProfile {
  heightCm: number;
  weightKg: number;
  foot: 'left' | 'right' | 'both';
  build: 'slim' | 'average' | 'athletic' | 'broad';
  age: AgeGroup;
  /** How they like to type it in. */
  units: 'metric' | 'imperial';
}

export interface TrainerProfile {
  name?: string;
  /** First assessment is the baseline; later ones are re-assessments. */
  assessments: Assessment[];
  /** Scores from the skill tests (see lib/improvement.ts). */
  tests?: SkillTestResult[];
}

export interface SkillTestResult {
  id: string;
  testId: string;
  value: number;
  takenAt: number;
  regimenId: string;
  /** Program week it was taken in; weeks + 1 = after the last workout. */
  week: number;
}

export interface RegimenDay {
  id: string;
  week: number; // 1..weeks
  day: number; // 1..daysPerWeek
  theme: string;
  focus: SkillId[];
  challenge: Challenge;
  /** Only on programs saved by older versions; use planFor() to get a day's workout. */
  plan?: SessionPlan;
  /** Optional camera form check to do on this day. */
  cameraExerciseId?: string;
  completedAt?: number;
  cameraDoneAt?: number;
}

export interface Regimen {
  id: string;
  createdAt: number;
  /** Last time the length changed, so the newest version wins when devices sync. */
  updatedAt?: number;
  /** What the workouts are built from. Missing on programs saved by older versions. */
  seed?: number;
  assessment?: Assessment;
  weeks: number;
  daysPerWeek: number;
  days: RegimenDay[];
  /** Personalised coaching pointers derived from the assessment. */
  pointers: string[];
  focusSkills: SkillId[];
}

// ───────────────────────── Camera form coach ─────────────────────────

export interface FormIssueCount {
  id: string;
  count: number;
}

export interface FormCheckLog {
  id: string;
  exerciseId: string;
  date: string;
  finishedAt: number;
  seconds: number;
  reps: number;
  /** 0..100: share of tracked time with good form. */
  score: number;
  issues: FormIssueCount[];
  regimenDayId?: string;
  /** Set on every check done in the same full assessment. */
  assessmentId?: string;
  /** Ball skill scores from that assessment, on its first check only. */
  skills?: SkillScore[];
}

export interface SkillScore {
  testId: string;
  value: number;
}
