/** 3D recordings. They are kept with their videos (lib/video/store.ts); older versions kept them here without. */
import type { Report } from '@/lib/form/critique';
import { JOINT_COUNT } from '@/lib/form/body';
import type { Clip } from '@/lib/form/clip';
import type { FilmKind, MoveId } from '@/lib/form/moves';
import { unpack } from '@/lib/form/pack';
import { KEYS, loadJSON, removeKey } from '@/lib/storage';

export interface Recording {
  id: string;
  kind: FilmKind;
  foot?: 'left' | 'right';
  at: number;
  clip: Clip;
  report: Report;
}

interface Old {
  id: string;
  move: MoveId;
  foot?: 'left' | 'right';
  at: number;
  clip: Omit<Clip, 'joints' | 'ball'> & { joints: string; ball: string | null };
  report: Report;
}

/** What older versions saved, newest first. */
export async function oldRecordings(): Promise<(Omit<Old, 'clip'> & { clip: Clip })[]> {
  const all = await loadJSON<Old[]>(KEYS.forms, []);
  return (Array.isArray(all) ? all : []).flatMap((p) => {
    try {
      const joints = unpack(p.clip.joints);
      if (joints.length !== p.clip.n * JOINT_COUNT * 3) return [];
      return [{ ...p, clip: { ...p.clip, joints, ball: p.clip.ball ? unpack(p.clip.ball) : null } }];
    } catch {
      return []; // Damaged: leave it out.
    }
  });
}

export const forgetOldRecordings = () => removeKey(KEYS.forms);
