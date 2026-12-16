/**
 * Firebase is optional: the app works fully offline without it. When the
 * EXPO_PUBLIC_FIREBASE_* variables are set at build time, people can create an
 * account and their training data syncs to Firestore.
 *
 * Firebase is loaded lazily (dynamic import) so the offline app stays small and
 * fast when nobody signs in.
 */
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';

// Each variable must be read statically so Expo can inline it at build time.
export const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? '',
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? '',
};

/** "host:authPort:firestorePort", e.g. "127.0.0.1:9099:8080". Local testing only. */
const EMULATOR = process.env.EXPO_PUBLIC_FIREBASE_EMULATOR ?? '';

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

export interface FirebaseHandles {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

let handles: Promise<FirebaseHandles> | null = null;

export function loadFirebase(): Promise<FirebaseHandles> {
  if (!isFirebaseConfigured) return Promise.reject(new Error('Cloud sync is not configured for this build.'));
  if (!handles) {
    handles = (async () => {
      const [{ initializeApp, getApps, getApp }, { createAuth }, fs, authMod] = await Promise.all([
        import('firebase/app'),
        import('./firebaseAuth'),
        import('firebase/firestore'),
        import('firebase/auth'),
      ]);
      const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
      const auth = createAuth(app);
      const db = fs.initializeFirestore(app, { ignoreUndefinedProperties: true });
      if (EMULATOR) {
        const [host, authPort = '9099', fsPort = '8080'] = EMULATOR.split(':');
        authMod.connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
        fs.connectFirestoreEmulator(db, host, Number(fsPort));
      }
      return { app, auth, db };
    })();
    handles.catch(() => {
      handles = null;
    });
  }
  return handles;
}

/** Turn Firebase error codes into friendly messages. */
export function authErrorMessage(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  const map: Record<string, string> = {
    'auth/invalid-email': 'That email address doesn’t look right.',
    'auth/missing-email': 'Enter your email address.',
    'auth/missing-password': 'Enter your password.',
    'auth/weak-password': 'Use a password with at least 6 characters.',
    'auth/email-already-in-use': 'There’s already an account with that email. Try signing in.',
    'auth/invalid-credential': 'Email or password is incorrect.',
    'auth/wrong-password': 'Email or password is incorrect.',
    'auth/user-not-found': 'No account found with that email.',
    'auth/too-many-requests': 'Too many attempts. Wait a minute and try again.',
    'auth/network-request-failed': 'No connection. Check your internet and try again.',
    'auth/requires-recent-login': 'For your security, enter your password again.',
    'auth/operation-not-allowed': 'Email sign-in isn’t enabled for this app yet.',
    'permission-denied': 'The cloud refused the request (permission denied).',
    unavailable: 'The cloud is unreachable right now. Your data is safe on this device.',
  };
  return map[code] ?? (e instanceof Error ? e.message.replace(/^Firebase: /, '') : 'Something went wrong.');
}
