/**
 * Video for a TV code, through the Firebase Realtime Database (see database.rules.json). Unlike Firestore it is made for many
 * small messages a second. live/{code}/v is a ring of slots: each frame overwrites an old one, so nothing piles up, and the
 * server removes all of it when the phone stops or drops off. The frames are already encrypted: see relay.ts.
 */
import { firebaseConfig, loadFirebase } from '@/lib/firebase';
import { KEYS, loadJSON, saveJSON } from '@/lib/storage';

import { readSignal, type CameraSignal } from './camera';

type VideoSignal = Extract<CameraSignal, { rtc: 'video' }>;

/** About a second of video. */
const SLOTS = 32;
/** The free plan allows 10 GB a month for everyone together: about two hours a day for one phone. */
const PER_DAY = 1_000_000_000;

async function open() {
  const [{ app, auth }, rt] = await Promise.all([loadFirebase(), import('firebase/database')]);
  return { auth, rt, db: rt.getDatabase(app, `https://${firebaseConfig.projectId}-default-rtdb.firebaseio.com`) };
}

let spent: { day: string; n: number } = { day: '', n: 0 };
let savedAt = 0;

/** Counts what is about to be sent, and throws when today's share is used up. */
async function spend(bytes: number): Promise<void> {
  const day = new Date().toDateString();
  if (spent.day !== day) {
    const saved = await loadJSON<{ day: string; n: number } | null>(KEYS.video, null);
    if (spent.day !== day) spent = saved?.day === day ? saved : { day, n: 0 };
  }
  if (spent.n >= PER_DAY) throw new Error('Enough video for today.');
  spent.n += bytes;
  if (Date.now() - savedAt < 5000) return;
  savedAt = Date.now();
  void saveJSON(KEYS.video, spent);
}

export function liveSender(code: string): { send(s: VideoSignal): Promise<void>; stop(): void } {
  const begin = async () => {
    await spend(0);
    const { auth, rt, db } = await open();
    const owner = auth.currentUser?.uid;
    if (!owner) throw new Error('Not signed in.');
    const at = rt.ref(db, `live/${code}`);
    await rt.set(at, { owner });
    await rt.onDisconnect(at).remove();
    return {
      put: (s: VideoSignal) => rt.set(rt.child(at, `v/${s.n % SLOTS}`), JSON.stringify([s.to, s.key, s.n, s.data])),
      async end() {
        await rt.remove(at);
        await rt.onDisconnect(at).cancel();
      },
    };
  };
  let pipe: ReturnType<typeof begin> | null = null;
  return {
    async send(s) {
      pipe ??= begin();
      const p = await pipe;
      await spend(s.data.length);
      await p.put(s);
    },
    stop() {
      const old = pipe;
      pipe = null;
      void old?.then((p) => p.end()).catch(() => {});
    },
  };
}

/** Returns a function that stops listening. */
export function liveReceiver(code: string, onSignal: (s: VideoSignal) => void): () => void {
  let cancelled = false;
  let end = () => {};
  void (async () => {
    const { rt, db } = await open();
    if (cancelled) return;
    const at = rt.ref(db, `live/${code}/v`);
    const take = (snap: { val(): unknown }) => {
      try {
        const [to, key, n, data] = JSON.parse(String(snap.val())) as unknown[];
        const s = readSignal({ rtc: 'video', to, key, n, data });
        if (s?.rtc === 'video') onSignal(s);
      } catch {
        // Not one of ours.
      }
    };
    const ends = [rt.onChildAdded(at, take, () => {}), rt.onChildChanged(at, take, () => {})];
    end = () => ends.forEach((stop) => stop());
  })().catch(() => {});
  return () => {
    cancelled = true;
    end();
  };
}
