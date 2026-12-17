/**
 * Web only: saved videos and their 3D models, in this browser's own database (IndexedDB). Nothing here is ever
 * uploaded, and nothing is ever removed except by `deleteVideos`, which only runs when the player asks for it.
 */
import type { Clip } from '@/lib/form/clip';
import type { Report } from '@/lib/form/critique';
import { MOVE_MAP } from '@/lib/form/moves';
import { forgetOldRecordings, oldRecordings } from '@/lib/form/store';
import { currentProfile, knownProfiles, watchProfile } from '@/lib/profiles';
import { videosOf, type VideoInfo } from '@/lib/video/library';

export interface VideoModel {
  clip: Clip;
  report: Report;
}

const DB = 'pitchanywhere-videos';
let opened: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((done, fail) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('info', { keyPath: 'id' });
      // A video arrives a second at a time, so closing the app halfway loses at most the last second.
      req.result.createObjectStore('chunks');
      req.result.createObjectStore('models');
    };
    req.onsuccess = () => {
      req.result.onclose = () => (opened = null);
      done(req.result);
    };
    req.onerror = () => fail(req.error);
  });
  opened.catch(() => (opened = null));
  return opened;
}

type Store = 'info' | 'chunks' | 'models';

/** Runs `work` in one transaction and waits until it is really on disk. */
async function change<T>(stores: Store[], mode: IDBTransactionMode, work: (get: (s: Store) => IDBObjectStore, keep: (v: T) => void) => void): Promise<T | undefined> {
  const db = await database();
  return new Promise((done, fail) => {
    const t = db.transaction(stores, mode);
    let out: T | undefined;
    t.oncomplete = () => done(out);
    t.onabort = () => fail(t.error ?? new Error('Not saved'));
    work(
      (s) => t.objectStore(s),
      (v) => (out = v),
    );
  });
}

const all = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity]);

const listeners = new Set<() => void>();
/** Calls back after videos were added, changed or deleted. */
export function watchVideos(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
const tell = () => listeners.forEach((l) => l());
watchProfile(tell);

/** 3D recordings from before videos were saved lived in localStorage. Moves them over once. */
let moved: Promise<void> | null = null;
async function moveOld() {
  const old = await oldRecordings();
  if (!old.length) return;
  await change<void>(['info', 'models'], 'readwrite', (get) => {
    for (const r of old) {
      const { clip, report } = r;
      const ms = Math.round((clip.n * 1000) / clip.fps);
      const info: VideoInfo = {
        id: r.id, at: r.at, ms, bytes: 0, type: '', source: 'form', title: MOVE_MAP[r.move].name, kind: r.move, foot: r.foot, group: r.id, groupTitle: '3D form coach',
        model: { score: report.score, reps: report.reps, judged: report.findings.length > 0, from: 0, to: ms },
      };
      get('info').put(info);
      get('models').put({ clip, report }, r.id);
    }
  });
  await forgetOldRecordings();
}

/** The videos of whoever is playing. */
export async function listVideos(): Promise<VideoInfo[]> {
  moved ??= moveOld().catch(() => {});
  await moved;
  const all = await change<VideoInfo[]>(['info'], 'readonly', (get, keep) => {
    const req = get('info').getAll();
    req.onsuccess = () => keep(req.result as VideoInfo[]);
  });
  return videosOf(all ?? [], currentProfile(), knownProfiles());
}

/** Adds the next second of a video. The first one also creates it. Throws when there is no room. */
export async function addChunk(info: VideoInfo, n: number, chunk: Blob): Promise<void> {
  const profile = currentProfile();
  await change<void>(['info', 'chunks'], 'readwrite', (get) => {
    const req = get('info').get(info.id);
    req.onsuccess = () => {
      const was = req.result as VideoInfo | undefined;
      // Deleted in the meantime: don't bring it back.
      if (!was && n > 0) return;
      get('info').put({ profile, ...info, ...was, ms: info.ms, poster: info.poster ?? was?.poster, standUntil: info.standUntil ?? was?.standUntil, bytes: (was?.bytes ?? 0) + chunk.size });
      get('chunks').put(chunk, [info.id, n]);
    };
  });
  if (n === 0) tell();
}

export async function readVideo(info: Pick<VideoInfo, 'id' | 'type'>): Promise<Blob | null> {
  const parts = await change<Blob[]>(['chunks'], 'readonly', (get, keep) => {
    const req = get('chunks').getAll(all(info.id));
    req.onsuccess = () => keep(req.result as Blob[]);
  });
  return parts?.length ? new Blob(parts, { type: info.type.split(';')[0] }) : null;
}

export async function loadModel(id: string): Promise<VideoModel | null> {
  return (
    (await change<VideoModel>(['models'], 'readonly', (get, keep) => {
      const req = get('models').get(id);
      req.onsuccess = () => keep(req.result as VideoModel);
    })) ?? null
  );
}

/** Keeps the 3D model next to its video. `info` is for when the video itself couldn't be saved. */
export async function saveModel(info: VideoInfo, model: VideoModel, part: { from: number; to: number }): Promise<void> {
  const { score, reps, findings } = model.report;
  const profile = currentProfile();
  await change<void>(['info', 'models'], 'readwrite', (get) => {
    const req = get('info').get(info.id);
    req.onsuccess = () => {
      get('info').put({ ...((req.result as VideoInfo | undefined) ?? { profile, ...info }), model: { score, reps, judged: findings.length > 0, ...part } });
      get('models').put(model, info.id);
    };
  });
  tell();
}

/** The only way anything is removed. */
export async function deleteVideos(ids: string[]): Promise<void> {
  await change<void>(['info', 'chunks', 'models'], 'readwrite', (get) => {
    for (const id of ids) {
      get('info').delete(id);
      get('models').delete(id);
      get('chunks').delete(all(id));
    }
  });
  tell();
}

export interface Space {
  /** Room left for this app, as far as the browser tells. */
  free: number | null;
  /** False: the browser may clear videos by itself when the device is nearly full. */
  safe: boolean;
}

export async function storageSpace(): Promise<Space> {
  const room = await navigator.storage?.estimate?.().catch(() => null);
  const quota = room?.quota;
  const usage = room?.usage;
  const safe = (await navigator.storage?.persisted?.().catch(() => false)) ?? false;
  return { free: quota === undefined || usage === undefined ? null : Math.max(0, quota - usage), safe };
}

export function storageProblem(e: unknown): string {
  const name = (e as Error | null)?.name ?? '';
  if (/Quota/i.test(name)) return 'This device has no room left, so the rest wasn’t saved. Nothing was deleted. Make room in My videos.';
  return 'This browser can’t save videos. Private windows often can’t, so try a normal one.';
}
