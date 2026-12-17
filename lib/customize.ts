/** What players can arrange to their liking besides colours. Pure, so it can be tested. */
import type { SessionLog, SessionPlan } from '@/lib/types';

// ───────────────────────── Order and visibility ─────────────────────────

/** Ids the player moved or hid. Things added in a later version show up at the end by themselves. */
export interface Arrangement {
  order: string[];
  hidden: string[];
}
export interface Placed<T extends string> {
  id: T;
  shown: boolean;
}

export function arrange<T extends string>(all: readonly T[], saved?: Partial<Arrangement>, always: readonly T[] = []): Placed<T>[] {
  const order = Array.isArray(saved?.order) ? saved.order : [];
  const hidden = new Set(Array.isArray(saved?.hidden) ? saved.hidden : []);
  const known = [...new Set(order)].filter((id): id is T => all.includes(id as T));
  return [...known, ...all.filter((id) => !known.includes(id))].map((id) => ({ id, shown: always.includes(id) || !hidden.has(id) }));
}

export const shownOf = <T extends string>(list: Placed<T>[]) => list.filter((x) => x.shown).map((x) => x.id);

export function moved<T extends string>(list: Placed<T>[], id: T, by: -1 | 1): Arrangement {
  const ids = list.map((x) => x.id);
  const from = ids.indexOf(id);
  const to = from + by;
  if (from >= 0 && to >= 0 && to < ids.length) [ids[from], ids[to]] = [ids[to], ids[from]];
  return { order: ids, hidden: list.filter((x) => !x.shown).map((x) => x.id) };
}

export function toggled<T extends string>(list: Placed<T>[], id: T): Arrangement {
  return { order: list.map((x) => x.id), hidden: list.filter((x) => (x.id === id ? x.shown : !x.shown)).map((x) => x.id) };
}

// ───────────────────────── Tabs ─────────────────────────

export type TabId = 'index' | 'coach' | 'drills' | 'train' | 'progress';
export const TABS: { id: TabId; label: string; icon: 'flash' | 'person' | 'library' | 'stopwatch' | 'trophy'; path: '/' | '/coach' | '/drills' | '/train' | '/progress' }[] = [
  { id: 'index', label: 'Quick Setup', icon: 'flash', path: '/' },
  { id: 'coach', label: 'Coach', icon: 'person', path: '/coach' },
  { id: 'drills', label: 'Drills', icon: 'library', path: '/drills' },
  { id: 'train', label: 'Train', icon: 'stopwatch', path: '/train' },
  { id: 'progress', label: 'Progress', icon: 'trophy', path: '/progress' },
];
export const tabMeta = (id: TabId) => TABS.find((t) => t.id === id)!;
/** Workouts run in Train, so it can't be hidden. */
export const tabsOf = (saved?: Partial<Arrangement>) =>
  arrange(
    TABS.map((t) => t.id),
    saved,
    ['train'],
  );
/** Where the app opens. Never a hidden tab. */
export function startTab(tabs: Placed<TabId>[], wanted: string = 'index'): TabId {
  const shown = shownOf(tabs);
  return shown.find((id) => id === wanted) ?? shown[0];
}

// ───────────────────────── Progress page ─────────────────────────

export type CardId = 'week' | 'stats' | 'activity' | 'touches' | 'skills' | 'assessment' | 'tree' | 'badges' | 'videos' | 'checks' | 'sessions';
export const PROGRESS_CARDS: { id: CardId; label: string }[] = [
  { id: 'week', label: 'Weekly goal' },
  { id: 'stats', label: 'Streak, XP and minutes' },
  { id: 'activity', label: 'Activity, last 4 weeks' },
  { id: 'touches', label: 'Your touches' },
  { id: 'skills', label: 'Your skills' },
  { id: 'assessment', label: 'Full assessment' },
  { id: 'tree', label: 'Skill tree and challenges' },
  { id: 'badges', label: 'Badges' },
  { id: 'videos', label: 'My videos and 3D' },
  { id: 'checks', label: 'Form checks' },
  { id: 'sessions', label: 'Recent sessions' },
];
export const cardsOf = (saved?: Partial<Arrangement>) =>
  arrange(
    PROGRESS_CARDS.map((c) => c.id),
    saved,
  );

// ───────────────────────── Workouts ─────────────────────────

export interface Pace {
  /** Seconds to get into position before the first set. */
  prep: number;
  /** Rest between sets compared with the drill's own. */
  rest: number;
  /** Seconds to set up the next drill. */
  next: number;
}
export const DEFAULT_PACE: Pace = { prep: 5, rest: 1, next: 10 };
export const PREPS = [3, 5, 10, 20] as const;
export const RESTS = [0.5, 1, 1.5, 2] as const;
export const NEXTS = [5, 10, 20, 40] as const;

const pick = (list: readonly number[], v: unknown, otherwise: number) => (typeof v === 'number' && list.includes(v) ? v : otherwise);
export function readPace(raw?: Partial<Pace>): Pace {
  return { prep: pick(PREPS, raw?.prep, DEFAULT_PACE.prep), rest: pick(RESTS, raw?.rest, DEFAULT_PACE.rest), next: pick(NEXTS, raw?.next, DEFAULT_PACE.next) };
}

/** The plan with the player's own rest times, never under 5 seconds. */
export function paced(plan: SessionPlan, rest: number): SessionPlan {
  if (rest === 1) return plan;
  return { ...plan, blocks: plan.blocks.map((b) => ({ ...b, restSeconds: b.restSeconds > 0 ? Math.max(5, Math.round((b.restSeconds * rest) / 5) * 5) : 0 })) };
}

export type VoiceSpeed = 'slow' | 'normal' | 'fast';
export const VOICE_RATE: Record<VoiceSpeed, number> = { slow: 0.85, normal: 1.02, fast: 1.25 };

// ───────────────────────── Weekly goal ─────────────────────────

/** Monday to Sunday around `today` (YYYY-MM-DD), with whether the player trained. */
export function weekOf(sessions: Pick<SessionLog, 'date'>[], today: string): { date: string; trained: boolean; today: boolean }[] {
  const [y, m, d] = today.split('-').map(Number);
  const at = Date.UTC(y, m - 1, d);
  const monday = at - ((new Date(at).getUTCDay() + 6) % 7) * 86_400_000;
  const days = new Set(sessions.map((s) => s.date));
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(monday + i * 86_400_000).toISOString().slice(0, 10);
    return { date, trained: days.has(date), today: date === today };
  });
}
export const DEFAULT_WEEKLY_GOAL = 3;
export const readGoal = (v: unknown) => (typeof v === 'number' && v >= 1 && v <= 7 ? Math.round(v) : DEFAULT_WEEKLY_GOAL);
