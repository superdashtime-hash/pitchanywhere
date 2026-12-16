/**
 * Cloud sync for signed-in users.
 *
 * Firestore layout (see firestore.rules — every path is owner-only):
 *   users/{uid}                    profile doc: setup, settings, trainer, favorites, challenges
 *   users/{uid}/sessions/{id}      one doc per finished workout
 *   users/{uid}/formChecks/{id}    one doc per camera form check
 *
 * Logs are append-only, so merging two devices is a union by id. The rest is
 * merged field by field (see mergeData).
 */
import type { SyncedData, TrainerState } from '@/hooks/useAppState';
import type { FormCheckLog, Regimen, SessionLog } from '@/lib/types';

import type { FirebaseHandles } from './firebase';

export const SCHEMA = 1;

export interface CloudDoc {
  schema: number;
  updatedAt: number;
  setup: SyncedData['setup'];
  settings: SyncedData['settings'];
  trainer: TrainerState;
  favorites: string[];
  completedChallenges: string[];
}

export interface CloudSnapshot {
  doc: CloudDoc | null;
  sessions: SessionLog[];
  formChecks: FormCheckLog[];
}

function unionById<T extends { id: string; finishedAt: number }>(a: T[], b: T[]): T[] {
  const m = new Map<string, T>();
  for (const x of [...a, ...b]) if (!m.has(x.id)) m.set(x.id, x);
  return [...m.values()].sort((x, y) => x.finishedAt - y.finishedAt);
}

function mergeRegimen(primary: Regimen, other: Regimen | null): Regimen {
  if (!other || other.id !== primary.id) return primary;
  const o = new Map(other.days.map((d) => [d.id, d]));
  return {
    ...primary,
    days: primary.days.map((d) => {
      const x = o.get(d.id);
      return x ? { ...d, completedAt: d.completedAt ?? x.completedAt, cameraDoneAt: d.cameraDoneAt ?? x.cameraDoneAt } : d;
    }),
  };
}

export function mergeTrainer(local: TrainerState, cloud: TrainerState | undefined): TrainerState {
  if (!cloud?.profile) return local;
  if (!local.profile) return cloud;
  // Both devices have a coach profile: keep the newest program (or length change) and the longer assessment history.
  const stamp = (t: TrainerState) => t.regimen?.updatedAt ?? t.regimen?.createdAt ?? 0;
  const localNewer = stamp(local) >= stamp(cloud);
  const [a, b] = localNewer ? [local, cloud] : [cloud, local];
  const longer = local.profile.assessments.length >= cloud.profile.assessments.length ? local.profile : cloud.profile;
  const tests = new Map([...(cloud.profile.tests ?? []), ...(local.profile.tests ?? [])].map((x) => [x.id, x]));
  const profile = tests.size > 0 ? { ...longer, tests: [...tests.values()].sort((x, y) => x.takenAt - y.takenAt) } : longer;
  return { profile, regimen: a.regimen ? mergeRegimen(a.regimen, b.regimen) : b.regimen };
}

export type Prefs = Pick<SyncedData, 'setup' | 'settings'>;

/** The cloud wins, but a change that didn't reach it yet (made offline, or just before the app was closed) is kept. */
function mergePrefs<T extends object>(local: T, cloud: T | undefined, agreed: T | undefined): T {
  if (!cloud) return local;
  const out = { ...local, ...cloud };
  if (!agreed) return out;
  for (const k of Object.keys(local) as (keyof T)[]) {
    if (k in agreed && JSON.stringify(local[k]) !== JSON.stringify(agreed[k])) out[k] = local[k];
  }
  return out;
}

/**
 * Merge this device's data with the cloud copy. Logs, favourites and
 * challenges are unions; the coach keeps the newest program; setup and
 * settings come from the cloud when it has them (signing in on a new phone
 * restores your preferences), except what was changed here since `agreed`.
 */
export function mergeData(local: SyncedData, cloud: CloudSnapshot, agreed?: Prefs | null): SyncedData {
  const d = cloud.doc;
  return {
    progress: {
      ...local.progress,
      sessions: unionById(local.progress.sessions, cloud.sessions),
      formChecks: unionById(local.progress.formChecks ?? [], cloud.formChecks),
      favorites: [...new Set([...local.progress.favorites, ...(d?.favorites ?? [])])],
      completedChallenges: [...new Set([...local.progress.completedChallenges, ...(d?.completedChallenges ?? [])])],
    },
    setup: mergePrefs(local.setup, d?.setup, agreed?.setup),
    settings: mergePrefs(local.settings, d?.settings, agreed?.settings),
    trainer: mergeTrainer(local.trainer, d?.trainer),
  };
}

export function toCloudDoc(data: SyncedData): CloudDoc {
  return {
    schema: SCHEMA,
    updatedAt: Date.now(),
    setup: data.setup,
    settings: data.settings,
    trainer: data.trainer,
    favorites: data.progress.favorites,
    completedChallenges: data.progress.completedChallenges,
  };
}

/** Firestore rejects nested arrays and undefined; JSON round-trip strips undefined. */
function clean<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

export async function pullCloud({ db }: FirebaseHandles, uid: string): Promise<CloudSnapshot> {
  const fs = await import('firebase/firestore');
  const [docSnap, sessSnap, formSnap] = await Promise.all([
    fs.getDoc(fs.doc(db, 'users', uid)),
    fs.getDocs(fs.collection(db, 'users', uid, 'sessions')),
    fs.getDocs(fs.collection(db, 'users', uid, 'formChecks')),
  ]);
  return {
    doc: docSnap.exists() ? (docSnap.data() as CloudDoc) : null,
    sessions: sessSnap.docs.map((s) => s.data() as SessionLog),
    formChecks: formSnap.docs.map((s) => s.data() as FormCheckLog),
  };
}

/**
 * Write the profile doc plus any logs the cloud doesn't have yet.
 * `known` holds ids already in the cloud and is updated in place.
 */
export async function pushCloud({ db }: FirebaseHandles, uid: string, data: SyncedData, known: Set<string>): Promise<void> {
  const fs = await import('firebase/firestore');
  const ops: ((b: ReturnType<typeof fs.writeBatch>) => void)[] = [];
  const doc = clean(toCloudDoc(data));
  ops.push((b) => b.set(fs.doc(db, 'users', uid), doc));
  const added: string[] = [];
  for (const s of data.progress.sessions) {
    const key = `s:${s.id}`;
    if (known.has(key)) continue;
    added.push(key);
    const v = clean(s);
    ops.push((b) => b.set(fs.doc(db, 'users', uid, 'sessions', s.id), v));
  }
  for (const f of data.progress.formChecks ?? []) {
    const key = `f:${f.id}`;
    if (known.has(key)) continue;
    added.push(key);
    const v = clean(f);
    ops.push((b) => b.set(fs.doc(db, 'users', uid, 'formChecks', f.id), v));
  }
  // Firestore batches hold at most 500 writes.
  for (let i = 0; i < ops.length; i += 450) {
    const batch = fs.writeBatch(db);
    ops.slice(i, i + 450).forEach((op) => op(batch));
    await batch.commit();
  }
  added.forEach((k) => known.add(k));
}

export function knownIds(snap: CloudSnapshot): Set<string> {
  return new Set([...snap.sessions.map((s) => `s:${s.id}`), ...snap.formChecks.map((f) => `f:${f.id}`)]);
}

/** Remove everything stored for this user (used before deleting the account). */
export async function deleteCloudData({ db }: FirebaseHandles, uid: string): Promise<void> {
  const fs = await import('firebase/firestore');
  for (const sub of ['sessions', 'formChecks']) {
    const snap = await fs.getDocs(fs.collection(db, 'users', uid, sub));
    for (let i = 0; i < snap.docs.length; i += 450) {
      const batch = fs.writeBatch(db);
      snap.docs.slice(i, i + 450).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }
  await fs.deleteDoc(fs.doc(db, 'users', uid));
}
