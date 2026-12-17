import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { User } from 'firebase/auth';

import { useAppState } from '@/hooks/useAppState';
import { clearCode } from '@/lib/cast/cloud';
import { deleteCloudData, knownIds, mergeData, pullCloud, pushCloud, type Prefs } from '@/lib/cloudSync';
import { authErrorMessage, isFirebaseConfigured, loadFirebase } from '@/lib/firebase';
import { accountHome, freshCard, readCard, scopedKey, type Profile } from '@/lib/profiles';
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
  /** Set when the signed-in account belongs to another player than the one playing now. Nothing syncs then. */
  owner: Profile | null;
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
const remember = (profile: string, uid: string, { setup, settings }: Prefs) => void saveJSON<Agreed>(scopedKey(KEYS.synced, profile), { uid, setup, settings });

/** Errors thrown by the actions carry a friendly message. */
function friendly(e: unknown): Error {
  return new Error(authErrorMessage(e));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { ready, dataVersion, exportData, importData, profiles, me, setMe, addProfile, linkAccount } = useAppState();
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
  const active = useRef(profiles.active);
  active.current = profiles.active;
  const home = user && ready ? (profiles.list.find((p) => p.uid === user.uid) ?? null) : null;
  const owner = home && home.id !== profiles.active ? home : null;
  /** The player whose training goes to the signed-in account, while they are playing. */
  const player = home && !owner ? home.id : null;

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
    async (uid: string, profile: string) => {
      setSync('syncing');
      setSyncError(null);
      try {
        const fb = await loadFirebase();
        const [snap, agreed] = await Promise.all([pullCloud(fb, uid), loadJSON<Agreed | null>(scopedKey(KEYS.synced, profile), null)]);
        // Someone else started playing while this was loading. Their data must not end up in this account.
        const local = exportRef.current(profile);
        if (!local) return;
        const merged = mergeData(local, snap, agreed?.uid === uid ? agreed : null);
        if (!importData(merged, profile)) return;
        known.current = knownIds(snap);
        // From here on changes are sent as they happen, also those made during this push.
        mergedFor.current = uid;
        await pushCloud(fb, uid, merged, known.current);
        remember(profile, uid, merged);
        if (active.current !== profile) return;
        setSync('synced');
        setLastSyncedAt(Date.now());
      } catch (e) {
        if (active.current !== profile) return;
        setSync('error');
        setSyncError(authErrorMessage(e));
      }
    },
    [importData],
  );

  // An account belongs to one player. The first sign-in links whoever is playing.
  const making = useRef('');
  useEffect(() => {
    if (!ready || !user) return;
    const to = accountHome(profiles, user.uid);
    if ('link' in to) {
      linkAccount(to.link, user.uid);
      if (!me.name && user.displayName) setMe({ name: user.displayName });
    } else if ('create' in to && making.current !== user.uid) {
      making.current = user.uid;
      void addProfile(readCard({ ...freshCard(profiles.list), name: user.displayName ?? '' }), user.uid).finally(() => (making.current = ''));
    }
  }, [ready, user, profiles, me.name, linkAccount, setMe, addProfile]);

  // On sign-in (or app start while signed in, or when its player is back): merge cloud + device data.
  useEffect(() => {
    if (!ready) return;
    if (!user || !player) {
      mergedFor.current = null;
      known.current = new Set();
      setSync('off');
      setSyncError(null);
      return;
    }
    if (mergedFor.current !== user.uid) void fullSync(user.uid, player);
  }, [ready, user, player, fullSync]);

  // After that, push changes a moment after they happen.
  useEffect(() => {
    if (!user || !player || mergedFor.current !== user.uid) return;
    const uid = user.uid;
    const t = setTimeout(() => {
      const data = exportRef.current(player);
      if (!data) return;
      setSync('syncing');
      loadFirebase()
        .then((fb) => pushCloud(fb, uid, data, known.current))
        .then(() => {
          remember(player, uid, data);
          if (active.current !== player) return;
          setSync('synced');
          setSyncError(null);
          setLastSyncedAt(Date.now());
        })
        .catch((e) => {
          if (active.current !== player) return;
          setSync('error');
          setSyncError(authErrorMessage(e));
        });
    }, 1500);
    return () => clearTimeout(t);
  }, [dataVersion, user, player]);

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
      // Firebase says so a moment later. Deleting a player right after must not find the account still signed in.
      setUser(null);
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

  const accountPlayer = home?.id;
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
      if (accountPlayer) linkAccount(accountPlayer, undefined);
    } catch (e) {
      throw friendly(e);
    }
  }, [accountPlayer, linkAccount]);

  const syncNow = useCallback(async () => {
    if (user && player) await fullSync(user.uid, player);
  }, [user, player, fullSync]);

  const value = useMemo<AuthState>(
    () => ({
      configured: isFirebaseConfigured,
      initialized,
      user,
      sync,
      owner,
      syncError,
      lastSyncedAt,
      signUp,
      signIn,
      signOut,
      resetPassword,
      deleteAccount,
      syncNow,
    }),
    [initialized, user, sync, owner, syncError, lastSyncedAt, signUp, signIn, signOut, resetPassword, deleteAccount, syncNow],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
