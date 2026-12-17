/** Several players can share one device. Each has their own progress, program, settings and videos. */
import { readRole, roleInfo } from '@/lib/tailor';
import type { Position, Role } from '@/lib/types';

/** How a player shows up in the app. */
export interface PlayerCard {
  name: string;
  avatar: string;
  color: string;
  /** Shirt number. */
  number?: number;
  position?: Position;
  /** Preferred position. */
  role?: Role;
  team?: string;
}

export interface Profile {
  id: string;
  me: PlayerCard;
  /** The account this player's training is backed up to. */
  uid?: string;
}

export interface Profiles {
  active: string;
  list: Profile[];
}

/** The first player. Their data sits where it was before there were profiles. */
export const MAIN = 'main';
export const MAX_PROFILES = 8;

export const AVATARS = ['⚽', '🦁', '🐯', '🦊', '🐺', '🦅', '🐉', '🦈', '🐼', '🐸', '🦄', '🐙', '👑', '⚡', '🔥', '🚀', '🌟', '🧤', '👟', '🤖'];
export const AVATAR_COLORS = ['#10B981', '#38BDF8', '#6366F1', '#A78BFA', '#F472B6', '#F43F5E', '#F59E0B', '#64748B'];
/** The broad groups, which is all that players saved before there were exact positions have. */
export const POSITIONS: { id: Position; label: string }[] = [
  { id: 'attacker', label: 'Attacker' },
  { id: 'midfielder', label: 'Midfielder' },
  { id: 'defender', label: 'Defender' },
  { id: 'unsure', label: 'Any' },
];
export const NAME_MAX = 24;
export const TEAM_MAX = 32;

export const EMPTY_CARD: PlayerCard = { name: '', avatar: AVATARS[0], color: AVATAR_COLORS[0] };

export function readCard(raw: unknown): PlayerCard {
  const x = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof PlayerCard, unknown>>;
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const team = text(x.team, TEAM_MAX);
  const role = readRole(x.role);
  const position = roleInfo(role)?.group ?? POSITIONS.find((p) => p.id === x.position)?.id;
  return {
    name: text(x.name, NAME_MAX),
    avatar: AVATARS.find((a) => a === x.avatar) ?? EMPTY_CARD.avatar,
    color: AVATAR_COLORS.find((c) => c === x.color) ?? EMPTY_CARD.color,
    ...(typeof x.number === 'number' && Number.isInteger(x.number) && x.number >= 0 && x.number <= 99 ? { number: x.number } : {}),
    ...(position ? { position } : {}),
    ...(role ? { role } : {}),
    ...(team ? { team } : {}),
  };
}

const ID = /^[\w-]{1,60}$/;

/** What is saved on the device, repaired if needed. There is always at least one player, and the active one exists. */
export function readProfiles(raw: unknown): Profiles {
  const x = (typeof raw === 'object' && raw !== null ? raw : {}) as { active?: unknown; list?: unknown };
  const list: Profile[] = [];
  for (const p of Array.isArray(x.list) ? (x.list as (Partial<Profile> | null)[]) : []) {
    if (typeof p?.id !== 'string' || !ID.test(p.id) || list.some((q) => q.id === p.id)) continue;
    list.push({ id: p.id, me: readCard(p.me), ...(typeof p.uid === 'string' ? { uid: p.uid } : {}) });
  }
  if (!list.length) list.push({ id: MAIN, me: EMPTY_CARD });
  return { active: list.find((p) => p.id === x.active)?.id ?? list[0].id, list };
}

/** Where this player's copy of something is kept. */
export const scopedKey = (key: string, profile: string) => (profile === MAIN ? key : `${key}.${profile}`);

export function nameOf(p: Profile, list: Profile[]): string {
  return p.me.name || `Player ${list.findIndex((q) => q.id === p.id) + 1}`;
}

/** A look nobody on this device has yet. */
export function freshCard(list: Profile[]): PlayerCard {
  return {
    name: '',
    avatar: AVATARS.find((a) => !list.some((p) => p.me.avatar === a)) ?? AVATARS[0],
    color: AVATAR_COLORS.find((c) => !list.some((p) => p.me.color === c)) ?? AVATAR_COLORS[0],
  };
}

/**
 * Which player an account belongs to. Accounts never get mixed: a player who already has another account keeps it,
 * and the new one gets a player of its own.
 */
export function accountHome({ active, list }: Profiles, uid: string): { profile: string } | { link: string } | { create: true } {
  const home = list.find((p) => p.uid === uid);
  if (home) return { profile: home.id };
  return list.find((p) => p.id === active)?.uid ? { create: true } : { link: active };
}

/** Who videos are saved for right now. The Android app tells the pages it shows in their address (lib/host.ts). */
let current = MAIN;
let known: string[] = [MAIN];
let hosted = false;
export function setCurrentProfile(id: string, all: string[], byApp = false) {
  if (hosted && !byApp) return;
  hosted = byApp;
  const same = current === id && known.join() === all.join();
  current = id;
  known = all;
  if (!same) listeners.forEach((l) => l());
}
const listeners = new Set<() => void>();
/** Calls back when someone else starts playing, or the list of players changes. */
export function watchProfile(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export const currentProfile = () => current;
export const knownProfiles = () => known;
