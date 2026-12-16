/** Keeps the latest 3D recordings on this device. Only joint positions are stored, never pictures. */
import type { Report } from '@/lib/form/critique';
import { JOINT_COUNT } from '@/lib/form/body';
import type { Clip } from '@/lib/form/clip';
import type { MoveId } from '@/lib/form/moves';
import { pack, unpack } from '@/lib/form/pack';
import { KEYS, loadJSON, saveJSON } from '@/lib/storage';

export interface Recording {
  id: string;
  move: MoveId;
  foot?: 'left' | 'right';
  at: number;
  clip: Clip;
  report: Report;
}

type Packed = Omit<Recording, 'clip'> & { clip: Omit<Clip, 'joints' | 'ball'> & { joints: string; ball: string | null } };

/** About 30 KB each, and browsers give an app 5 MB. */
export const KEEP = 12;

const toPacked = (r: Recording): Packed => ({ ...r, clip: { ...r.clip, joints: pack(r.clip.joints), ball: r.clip.ball && pack(r.clip.ball) } });

function fromPacked(p: Packed): Recording | null {
  try {
    const joints = unpack(p.clip.joints);
    if (joints.length !== p.clip.n * JOINT_COUNT * 3) return null;
    return { ...p, clip: { ...p.clip, joints, ball: p.clip.ball ? unpack(p.clip.ball) : null } };
  } catch {
    return null; // Damaged: leave it out.
  }
}

/** Newest first. */
export async function loadRecordings(): Promise<Recording[]> {
  const all = await loadJSON<Packed[]>(KEYS.forms, []);
  return (Array.isArray(all) ? all : []).flatMap((p) => fromPacked(p) ?? []);
}

export async function saveRecordings(all: Recording[]): Promise<void> {
  await saveJSON(KEYS.forms, all.slice(0, KEEP).map(toPacked));
}
