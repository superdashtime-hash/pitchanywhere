export type SpaceId = 'hallway' | 'living' | 'driveway' | 'park' | 'wall';
export type EquipmentId = 'ball' | 'soft' | 'markers' | 'wall' | 'none';
export type CategoryId = 'touch' | 'dribbling' | 'passing' | 'shooting' | 'fitness';
export type Difficulty = 'Beginner' | 'Intermediate' | 'Advanced';
export type SizeClass = 'hallway' | 'living' | 'driveway' | 'park';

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
}

export interface SessionBlock {
  drillId: string;
  sets: number;
  workSeconds: number;
  restSeconds: number;
  role: 'warmup' | 'main' | 'finisher';
}

export interface SessionPlan {
  id: string;
  title: string;
  createdAt: number;
  space?: SpaceId;
  equipment?: EquipmentId[];
  minutes: number;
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
}

export interface ProgressState {
  version: 1;
  sessions: SessionLog[];
  favorites: string[];
  completedChallenges: string[];
  bonusXp: number;
}
