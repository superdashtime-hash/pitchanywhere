import type { FirebaseApp } from 'firebase/app';
import { browserLocalPersistence, getAuth, setPersistence, type Auth } from 'firebase/auth';

/** Web: keep people signed in across visits (IndexedDB/localStorage). */
export function createAuth(app: FirebaseApp): Auth {
  const auth = getAuth(app);
  void setPersistence(auth, browserLocalPersistence).catch(() => undefined);
  return auth;
}
