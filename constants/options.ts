import type { CategoryId, Difficulty, EquipmentId, SizeClass, SpaceId } from '@/lib/types';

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
