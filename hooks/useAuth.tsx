import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { User } from 'firebase/auth';

import { useAppState } from '@/hooks/useAppState';
import { clearCode } from '@/lib/cast/cloud';
import { deleteCloudData, knownIds, mergeData, pullCloud, pushCloud, type Prefs } from '@/lib/cloudSync';
import { authErrorMessage, isFirebaseConfigured, loadFirebase } from '@/lib/firebase';
import { KEYS, loadJSON, saveJSON } from '@/lib/storage';

export type SyncStatus = 'off' | 'syncing' | 'synced' | 'error';

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
}

interface AuthState {
  /** True when this build has Firebase settings. */
  configured: boolean;
  /** False until Firebase has told us whether someone is signed in. */
  initialized: boolean;
  user: AuthUser | null;
  sync: SyncStatus;
  syncError: string | null;
  lastSyncedAt: number | null;
  signUp: (email: string, password: string, name?: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  syncNow: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

const toAuthUser = (u: User | null): AuthUser | null => (u ? { uid: u.uid, email: u.email, displayName: u.displayName } : null);

type Agreed = Prefs & { uid: string };
const remember = (uid: string, { setup, settings }: Prefs) => void saveJSON<Agreed>(KEYS.synced, { uid, setup, settings });

/** Errors thrown by the actions carry a friendly message. */
function friendly(e: unknown): Error {
  return new Error(authErrorMessage(e));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { ready, dataVersion, exportData, importData } = useAppState();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [initialized, setInitialized] = useState(!isFirebaseConfigured);
  const [sync, setSync] = useState<SyncStatus>('off');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const known = useRef<Set<string>>(new Set());
  /** uid whose cloud data has been merged in; pushes wait for it. */
  const mergedFor = useRef<string | null>(null);
  const exportRef = useRef(exportData);
  exportRef.current = exportData;

  // Only touch Firebase when it's configured, and only after first render (keeps static web export hydration-safe).
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    let unsub: (() => void) | undefined;
    let cancelled = false;
    void loadFirebase()
      .then(async ({ auth }) => {
        const { onAuthStateChanged } = await import('firebase/auth');
        if (cancelled) return;
        unsub = onAuthStateChanged(auth, (u) => {
          setUser(toAuthUser(u));
          setInitialized(true);
        });
      })
      .catch((e) => {
        setInitialized(true);
        setSyncError(authErrorMessage(e));
      });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, []);

  const fullSync = useCallback(
    async (uid: string) => {
      setSync('syncing');
      setSyncError(null);
      try {
        const fb = await loadFirebase();
        const [snap, agreed] = await Promise.all([pullCloud(fb, uid), loadJSON<Agreed | null>(KEYS.synced, null)]);
        const merged = mergeData(exportRef.current(), snap, agreed?.uid === uid ? agreed : null);
        importData(merged);
        known.current = knownIds(snap);
        // From here on changes are sent as they happen, also those made during this push.
        mergedFor.current = uid;
        await pushCloud(fb, uid, merged, known.current);
        remember(uid, merged);
        setSync('synced');
        setLastSyncedAt(Date.now());
      } catch (e) {
        setSync('error');
        setSyncError(authErrorMessage(e));
      }
    },
    [importData],
  );

  // On sign-in (or app start while signed in): merge cloud + device data once local storage has loaded.
  useEffect(() => {
    if (!ready) return;
    if (!user) {
      mergedFor.current = null;
      known.current = new Set();
      setSync('off');
      return;
    }
    if (mergedFor.current !== user.uid) void fullSync(user.uid);
  }, [ready, user, fullSync]);

  // After that, push changes a moment after they happen.
  useEffect(() => {
    if (!user || mergedFor.current !== user.uid) return;
    const uid = user.uid;
    const t = setTimeout(() => {
      setSync('syncing');
      const data = exportRef.current();
      loadFirebase()
        .then((fb) => pushCloud(fb, uid, data, known.current))
        .then(() => {
          remember(uid, data);
          setSync('synced');
          setSyncError(null);
          setLastSyncedAt(Date.now());
        })
        .catch((e) => {
          setSync('error');
          setSyncError(authErrorMessage(e));
        });
    }, 1500);
    return () => clearTimeout(t);
  }, [dataVersion, user]);

  const signUp = useCallback(async (email: string, password: string, name?: string) => {
    try {
      const { auth } = await loadFirebase();
      const { createUserWithEmailAndPassword, updateProfile } = await import('firebase/auth');
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (name?.trim()) {
        await updateProfile(cred.user, { displayName: name.trim() });
        setUser(toAuthUser(cred.user));
      }
    } catch (e) {
      throw friendly(e);
    }
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      const { auth } = await loadFirebase();
      const { signInWithEmailAndPassword } = await import('firebase/auth');
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (e) {
      throw friendly(e);
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      const { auth } = await loadFirebase();
      const fa = await import('firebase/auth');
      await fa.signOut(auth);
    } catch (e) {
      throw friendly(e);
    }
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    try {
      const { auth } = await loadFirebase();
      const { sendPasswordResetEmail } = await import('firebase/auth');
      await sendPasswordResetEmail(auth, email.trim());
    } catch (e) {
      throw friendly(e);
    }
  }, []);

  const deleteAccount = useCallback(async (password: string) => {
    try {
      const fb = await loadFirebase();
      const { EmailAuthProvider, reauthenticateWithCredential, deleteUser } = await import('firebase/auth');
      const current = fb.auth.currentUser;
      if (!current?.email) throw new Error('Not signed in.');
      await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email, password));
      // Usually gone already; it stays behind when the app was closed while showing on a TV.
      const tv = await loadJSON(KEYS.tvCode, '');
      if (tv) await clearCode(tv).catch(() => {});
      await deleteCloudData(fb, current.uid);
      mergedFor.current = null;
      await deleteUser(current);
    } catch (e) {
      throw friendly(e);
    }
  }, []);

  const syncNow = useCallback(async () => {
    if (user) await fullSync(user.uid);
  }, [user, fullSync]);

  const value = useMemo<AuthState>(
    () => ({
      configured: isFirebaseConfigured,
      initialized,
      user,
      sync,
      syncError,
      lastSyncedAt,
      signUp,
      signIn,
      signOut,
      resetPassword,
      deleteAccount,
      syncNow,
    }),
    [initialized, user, sync, syncError, lastSyncedAt, signUp, signIn, signOut, resetPassword, deleteAccount, syncNow],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
