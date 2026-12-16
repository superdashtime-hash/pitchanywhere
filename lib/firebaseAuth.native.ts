import AsyncStorage from '@react-native-async-storage/async-storage';
import type { FirebaseApp } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import type { Auth, Persistence } from 'firebase/auth';

// Metro resolves firebase/auth to its React Native build, which exports
// getReactNativePersistence; the default TypeScript types don't list it.
const { getReactNativePersistence } = FirebaseAuth as unknown as {
  getReactNativePersistence: (storage: typeof AsyncStorage) => Persistence;
};

/** Native: keep the session in AsyncStorage so people stay signed in. */
export function createAuth(app: FirebaseApp): Auth {
  try {
    return FirebaseAuth.initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
  } catch {
    // Already initialised (fast refresh).
    return FirebaseAuth.getAuth(app);
  }
}
