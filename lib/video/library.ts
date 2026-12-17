/** What is known about each saved video, and the small sums around it. The videos themselves are kept by store.ts. */
import type { FilmKind } from '@/lib/form/moves';
import { MAIN } from '@/lib/profiles';

export type FilmSource = 'form' | 'check' | 'assessment' | 'test' | 'challenge' | 'workout';

/** What is about to be filmed. */
export interface Take {
  source: FilmSource;
  /** For one video: "High Knees", "Toe taps, set 2". */
  title: string;
  /** How its 3D model will be judged. */
  kind: FilmKind;
  foot?: 'left' | 'right';
  /** Everything filmed in one go belongs together. */
  group: string;
  groupTitle: string;
}

export interface VideoInfo extends Take {
  id: string;
  /** Who is in it. Missing in videos from before there were several players: those are the first player's. */
  profile?: string;
  at: number;
  ms: number;
  /** 0 for 3D recordings made before videos were saved. */
  bytes: number;
  type: string;
  /** Small picture for the list. */
  poster?: string;
  /** They stood up straight until this moment (ms), which shows which way is up. */
  standUntil?: number;
  /** Set once its 3D model has been built. */
  model?: { score: number; reps: number; judged: boolean; from: number; to: number };
}

/** More than this in one 3D model and people wait too long for it. */
export const PART_MS = 20_000;
/** The last part of standing still: before that they may still be walking into place. */
const STAND_MS = 1800;
/** Anything shorter was an accident. */
export const TOO_SHORT_MS = 2500;

/** Which part of a video becomes the 3D model when the player wants it to start at `start`. */
export function partFrom(v: Pick<VideoInfo, 'ms' | 'standUntil'>, start?: number): { from: number; to: number; standUntil?: number } {
  const action = v.standUntil ?? 0;
  const begin = Math.max(action, Math.min(start ?? action, Math.max(action, v.ms - 3000)));
  const to = Math.min(v.ms, begin + PART_MS);
  // Standing still only helps when it is right before the part.
  return begin - action < 500 && v.standUntil ? { from: Math.max(0, action - STAND_MS), to, standUntil: action } : { from: begin, to };
}

/** Whose player was deleted. Videos are only ever deleted by hand, so these stay and everyone on the device sees them. */
export const isLeftOver = (v: Pick<VideoInfo, 'profile'>, players: string[]) => !players.includes(v.profile ?? MAIN);
export const videosOf = (all: VideoInfo[], player: string, players: string[]) => all.filter((v) => (v.profile ?? MAIN) === player || isLeftOver(v, players));

export interface VideoGroup {
  id: string;
  title: string;
  source: FilmSource;
  at: number;
  bytes: number;
  videos: VideoInfo[];
}

/** Newest first; inside a group in the order they were filmed. */
export function groupVideos(all: VideoInfo[]): VideoGroup[] {
  const groups = new Map<string, VideoGroup>();
  for (const v of [...all].sort((a, b) => a.at - b.at)) {
    const g = groups.get(v.group);
    if (!g) groups.set(v.group, { id: v.group, title: v.groupTitle, source: v.source, at: v.at, bytes: v.bytes, videos: [v] });
    else {
      g.videos.push(v);
      g.bytes += v.bytes;
    }
  }
  return [...groups.values()].sort((a, b) => b.at - a.at);
}

export function bytesText(bytes: number): string {
  if (bytes < 1e6) return `${Math.max(bytes > 0 ? 1 : 0, Math.round(bytes / 1e3))} KB`;
  if (bytes < 1e9) return `${bytes < 1e7 ? (bytes / 1e6).toFixed(1) : Math.round(bytes / 1e6)} MB`;
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

/** A name that makes sense outside the app. */
export function fileName(v: Pick<VideoInfo, 'title' | 'at' | 'type'>): string {
  const words = v.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const d = new Date(v.at);
  const two = (n: number) => `${n}`.padStart(2, '0');
  return `pitchanywhere-${words || 'video'}-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.${v.type.includes('mp4') ? 'mp4' : 'webm'}`;
}

/** Enough for coaching, small enough to keep: about 9 MB a minute at the normal picture size. */
export const videoBitrate = (width: number, height: number) => Math.round(Math.max(900_000, Math.min(3_000_000, width * height * 3.9)));

// ───────────────────────── Consent ─────────────────────────

export interface VideoConsent {
  answer: 'yes' | 'no';
  at: number;
  /** Who said yes. */
  who?: 'me' | 'guardian';
}

/** Only a clear yes counts. Anything odd means: ask. */
export function readConsent(raw: unknown): VideoConsent | null {
  const x = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  if ((x.answer !== 'yes' && x.answer !== 'no') || typeof x.at !== 'number') return null;
  return { answer: x.answer, at: x.at, ...(x.who === 'me' || x.who === 'guardian' ? { who: x.who } : {}) };
}
