import type { CategoryId, Challenge, Difficulty, EquipmentId, SizeClass, SkillId, SpaceId } from '@/lib/types';

export const COLORS = {
  pitch: '#10B981',
  pitchDark: '#059669',
  pitchLight: '#34D399',
  ink: '#0F172A',
  card: '#1E293B',
  line: '#334155',
  soft: '#94A3B8',
  white: '#F8FAFC',
  amber: '#F59E0B',
  rose: '#F43F5E',
  sky: '#38BDF8',
} as const;

export const SPACES: { id: SpaceId; label: string; detail: string; icon: string; size: SizeClass }[] = [
  { id: 'hallway', label: 'Tiny Bedroom / Hallway', detail: '≈2×2 m, soft touches only', icon: 'bed-outline', size: 'hallway' },
  { id: 'living', label: 'Living Room / Garage', detail: '≈4×4 m, short passes', icon: 'home-outline', size: 'living' },
  { id: 'driveway', label: 'Driveway / Concrete', detail: '≈6×10 m, hard surface', icon: 'car-outline', size: 'driveway' },
  { id: 'park', label: 'Backyard / Park', detail: 'Open grass, full power', icon: 'leaf-outline', size: 'park' },
  { id: 'wall', label: 'Wall Access', detail: 'Any outdoor wall or curb', icon: 'grid-outline', size: 'driveway' },
];

export const EQUIPMENT: { id: EquipmentId; label: string; detail: string; icon: string }[] = [
  { id: 'ball', label: 'Regulation Soccer Ball', detail: 'Size 3–5', icon: 'football-outline' },
  { id: 'soft', label: 'Socks / Tennis Ball / Paper', detail: 'Rolled-up socks, tennis ball or balled-up paper', icon: 'ellipse-outline' },
  { id: 'markers', label: 'Bottles / Shoes / Backpacks', detail: 'Anything that works as a cone', icon: 'flag-outline' },
  { id: 'wall', label: 'A Wall or Curb', detail: 'Rebound surface', icon: 'albums-outline' },
  { id: 'none', label: 'No Ball at All', detail: 'Footwork & agility only', icon: 'walk-outline' },
];

export const DURATIONS = [5, 15, 30] as const;

export const CATEGORIES: { id: CategoryId; label: string; short: string; color: string; icon: string }[] = [
  { id: 'touch', label: 'First Touch & Control', short: 'First Touch', color: '#10B981', icon: 'hand-left-outline' },
  { id: 'dribbling', label: 'Dribbling & Tight Spaces', short: 'Dribbling', color: '#38BDF8', icon: 'git-branch-outline' },
  { id: 'passing', label: 'Passing & Wall Work', short: 'Passing', color: '#A78BFA', icon: 'swap-horizontal-outline' },
  { id: 'shooting', label: 'Shooting & Finishing', short: 'Shooting', color: '#F59E0B', icon: 'locate-outline' },
  { id: 'fitness', label: 'Solo Fitness & Footwork', short: 'Fitness', color: '#F43F5E', icon: 'flash-outline' },
];

export const DIFFICULTY_COLORS: Record<Difficulty, string> = {
  Beginner: '#10B981',
  Intermediate: '#F59E0B',
  Advanced: '#F43F5E',
};

export const SIZE_LABEL: Record<SizeClass, string> = {
  hallway: 'Hallway (2×2 m)',
  living: 'Living room (4×4 m)',
  driveway: 'Driveway (6×10 m)',
  park: 'Backyard / park',
};

export const SIZE_RANK: Record<SizeClass, number> = { hallway: 0, living: 1, driveway: 2, park: 3 };

export function categoryMeta(id: CategoryId) {
  return CATEGORIES.find((c) => c.id === id)!;
}

export const SKILLS: { id: SkillId; label: string; icon: string; blurb: string }[] = [
  { id: 'first-touch', label: 'First Touch', icon: 'magnet-outline', blurb: 'Kill the ball and move it into space in one touch.' },
  { id: 'juggling', label: 'Juggling & Aerial', icon: 'cloud-upload-outline', blurb: 'Soft feet for balls that drop from the sky.' },
  { id: 'close-control', label: 'Close Control', icon: 'locate-outline', blurb: 'Keep the ball glued to your feet in tight spaces.' },
  { id: 'turns', label: 'Turns & Moves', icon: 'sync-outline', blurb: 'Change direction and beat a defender.' },
  { id: 'weak-foot', label: 'Weak Foot', icon: 'footsteps-outline', blurb: 'Become two-footed and impossible to predict.' },
  { id: 'passing', label: 'Passing Accuracy', icon: 'paper-plane-outline', blurb: 'Pass firm, flat and on target.' },
  { id: 'shooting', label: 'Shooting', icon: 'football-outline', blurb: 'Clean strikes, placed into the corners.' },
  { id: 'scanning', label: 'Scanning (Head Up)', icon: 'eye-outline', blurb: 'Look up and see the game before the ball arrives.' },
  { id: 'speed', label: 'Speed & Agility', icon: 'flash-outline', blurb: 'Quick feet and sharp changes of direction.' },
  { id: 'balance', label: 'Balance & Strength', icon: 'body-outline', blurb: 'Stay on your feet and strike with power.' },
  { id: 'defending', label: 'Defending', icon: 'shield-outline', blurb: 'Body shape, jockeying and recovery runs.' },
];

export function skillMeta(id: SkillId) {
  return SKILLS.find((s) => s.id === id)!;
}

export const CHALLENGES: { id: Challenge; label: string; detail: string; icon: string }[] = [
  { id: 'easy', label: 'Ease in', detail: 'Simpler drills', icon: 'leaf-outline' },
  { id: 'balanced', label: 'Balanced', detail: 'Matches your level', icon: 'options-outline' },
  { id: 'hard', label: 'Push me', detail: 'Harder drills', icon: 'rocket-outline' },
];

/** Most goals a player can pick. The shortest program (2 days × 4 weeks) still gives each one a main day. */
export const MAX_GOALS = 8;

/** How long a coach program can run. */
export const PROGRAM_LENGTHS: { weeks: number; label: string; detail: string }[] = [
  { weeks: 4, label: '4 weeks', detail: 'A quick boost' },
  { weeks: 8, label: '8 weeks', detail: 'Build a habit' },
  { weeks: 12, label: '3 months', detail: 'Pre-season' },
  { weeks: 26, label: '6 months', detail: 'Half a season' },
  { weeks: 52, label: '1 year', detail: 'A full season and more' },
  { weeks: 104, label: '2 years', detail: 'Serious progress' },
  { weeks: 156, label: '3 years', detail: 'Long-term development' },
  { weeks: 208, label: '4 years', detail: 'The full journey' },
];

export const programLength = (weeks: number) => PROGRAM_LENGTHS.find((l) => l.weeks === weeks)?.label ?? `${weeks} weeks`;
