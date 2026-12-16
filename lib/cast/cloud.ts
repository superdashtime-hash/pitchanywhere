/** Phone and TV on different devices: the phone writes casts/{code}, the TV watches it (see firestore.rules). */
import { loadFirebase } from '@/lib/firebase';

import { readMessage, type CastMessage } from './view';

export async function sendToCode(code: string, owner: string, message: CastMessage): Promise<void> {
  const { db } = await loadFirebase();
  const fs = await import('firebase/firestore');
  await fs.setDoc(fs.doc(db, 'casts', code), { owner, at: fs.serverTimestamp(), message: JSON.stringify(message) });
}

export async function clearCode(code: string): Promise<void> {
  const { db } = await loadFirebase();
  const fs = await import('firebase/firestore');
  await fs.deleteDoc(fs.doc(db, 'casts', code));
}

/** Calls back with null when nothing is being sent. Returns a function that stops watching. */
export function watchCode(code: string, onMessage: (m: CastMessage | null) => void, onError: (e: unknown) => void): () => void {
  let stop: (() => void) | undefined;
  let cancelled = false;
  void (async () => {
    const { db } = await loadFirebase();
    const fs = await import('firebase/firestore');
    if (cancelled) return;
    stop = fs.onSnapshot(fs.doc(db, 'casts', code), (snap) => onMessage(snap.exists() ? readMessage(snap.data().message) : null), onError);
  })().catch(onError);
  return () => {
    cancelled = true;
    stop?.();
  };
}
