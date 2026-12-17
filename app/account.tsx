import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';

import { FadeIn } from '@/components/anim';
import { Ionicons } from '@/components/Icon';
import { Button, Card, Header, Screen } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { useAppState } from '@/hooks/useAppState';
import { useAuth } from '@/hooks/useAuth';
import { nameOf } from '@/lib/profiles';

type Mode = 'signin' | 'signup' | 'reset';

const inputClass = 'rounded-xl border border-ink-line bg-ink px-4 py-3 text-base text-white';

function Field(props: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  secure?: boolean;
  email?: boolean;
  testID?: string;
  onSubmit?: () => void;
}) {
  return (
    <View className="gap-1">
      <Text className="text-xs font-semibold text-ink-soft">{props.label}</Text>
      <TextInput
        testID={props.testID}
        accessibilityLabel={props.label}
        value={props.value}
        onChangeText={props.onChangeText}
        secureTextEntry={props.secure}
        autoCapitalize={props.email || props.secure ? 'none' : 'words'}
        autoCorrect={false}
        keyboardType={props.email ? 'email-address' : 'default'}
        autoComplete={props.email ? 'email' : props.secure ? 'password' : 'name'}
        placeholderTextColor={COLORS.soft}
        onSubmitEditing={props.onSubmit}
        className={inputClass}
      />
    </View>
  );
}

export default function Account() {
  const auth = useAuth();
  const { progress, trainer, profiles, openProfile, linkAccount } = useAppState();
  const { list, active } = profiles;
  const mine = list.find((p) => p.id === active) ?? list[0];
  const name = nameOf(mine, list);
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [first, setFirst] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deletePw, setDeletePw] = useState('');

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (ok) setNotice(ok);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  if (!auth.configured) {
    return (
      <Screen>
        <Header eyebrow="Account" title="Cloud sync is off" subtitle="This copy of the app was built without a Firebase project, so everything is saved on this device only. Training works exactly the same." />
        <Card className="gap-2">
          <Text className="text-sm text-slate-300">If you run this app yourself, add your Firebase web config as EXPO_PUBLIC_FIREBASE_* variables and rebuild. See the README for the 5-minute setup.</Text>
        </Card>
      </Screen>
    );
  }

  if (!auth.initialized) {
    return (
      <Screen>
        <View className="items-center py-16">
          <ActivityIndicator color={COLORS.pitch} />
        </View>
      </Screen>
    );
  }

  if (auth.user) {
    const u = auth.user;
    const syncText = {
      off: 'Not syncing',
      syncing: 'Syncing…',
      synced: auth.lastSyncedAt ? `Synced at ${new Date(auth.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Synced',
      error: 'Sync problem',
    }[auth.sync];
    return (
      <Screen>
        <Header eyebrow="Account" title={u.displayName ? `Hi, ${u.displayName}` : 'You’re signed in'} subtitle={u.email ?? undefined} />
        {auth.owner && (
          <Card className="gap-3 border-amber">
            <Text className="text-base font-bold text-white">This account belongs to {nameOf(auth.owner, list)}</Text>
            <Text className="text-sm leading-5 text-slate-200">
              {name} is playing now, so nothing is synced: every player keeps their own account, and their training never mixes. To back up {name}’s training, sign out and sign in with {mine.uid ? 'their own account' : 'another account'}.
            </Text>
            <Button label={`Switch to ${nameOf(auth.owner, list)}`} icon="swap-horizontal" onPress={() => void openProfile(auth.owner!.id)} />
          </Card>
        )}
        {!auth.owner && (
        <FadeIn>
          <Card className="gap-3">
            <View className="flex-row items-center gap-3">
              <Ionicons name={auth.sync === 'error' ? 'cloud-offline' : 'cloud-done'} size={26} color={auth.sync === 'error' ? COLORS.rose : COLORS.pitch} />
              <View className="flex-1">
                <Text testID="sync-status" className="text-base font-bold text-white">
                  {syncText}
                </Text>
                <Text className="text-xs text-ink-soft">
                  {progress.sessions.length} workouts · {(progress.formChecks ?? []).length} form checks · {trainer.regimen ? 'coach program' : 'no coach program yet'}
                </Text>
              </View>
              {auth.sync === 'syncing' && <ActivityIndicator color={COLORS.pitch} />}
            </View>
            {auth.syncError && <Text className="text-sm text-rose">{auth.syncError}</Text>}
            <Text className="text-xs leading-4 text-ink-soft">Your workouts, coach program, form-check scores and settings back up automatically. Sign in on another phone or browser to pick up where you left off.</Text>
            <Button label="Sync now" icon="sync" variant="secondary" disabled={auth.sync === 'syncing'} onPress={() => void auth.syncNow()} />
          </Card>
        </FadeIn>
        )}
        <Button label="Sign out" icon="log-out-outline" variant="ghost" onPress={() => void run(auth.signOut)} />
        <Text className="text-center text-xs text-ink-soft">Signing out keeps a copy of your data on this device.</Text>

        {deleting ? (
          <Card className="gap-3 border-rose">
            <Text className="text-sm font-bold text-white">Delete account</Text>
            <Text className="text-sm text-slate-300">This permanently deletes your account and everything stored in the cloud. Data on this device stays until you reset it in Settings.</Text>
            <Field label="Confirm your password" value={deletePw} onChangeText={setDeletePw} secure testID="delete-password" />
            <View className="flex-row gap-2">
              <Button className="flex-1" label="Cancel" variant="secondary" onPress={() => setDeleting(false)} />
              <Button
                className="flex-1"
                label={busy ? 'Deleting…' : 'Delete forever'}
                variant="danger"
                disabled={busy || !deletePw}
                onPress={() =>
                  void run(async () => {
                    await auth.deleteAccount(deletePw);
                    setDeleting(false);
                    setDeletePw('');
                  }, 'Your account was deleted.')
                }
              />
            </View>
          </Card>
        ) : (
          <Pressable onPress={() => setDeleting(true)} className="items-center py-2">
            <Text className="text-xs text-rose">Delete my account</Text>
          </Pressable>
        )}
        {error && <Text className="text-center text-sm text-rose">{error}</Text>}
      </Screen>
    );
  }

  const submit = () => {
    if (mode === 'reset') {
      void run(() => auth.resetPassword(email), 'If that email has an account, a reset link is on its way. Check your inbox.');
    } else if (mode === 'signup') {
      void run(() => auth.signUp(email, password, first));
    } else {
      void run(() => auth.signIn(email, password));
    }
  };

  const titles: Record<Mode, [string, string]> = {
    signin: ['Welcome back', 'Sign in to sync your training across devices.'],
    signup: ['Create your account', 'Free. Back up your coach program, workouts and form-check scores.'],
    reset: ['Reset password', 'We’ll email you a link to choose a new password.'],
  };

  return (
    <Screen>
      {notice && (
        <Card className="border-pitch">
          <Text className="text-sm text-white">{notice}</Text>
        </Card>
      )}
      <Header eyebrow="Account" title={titles[mode][0]} subtitle={titles[mode][1]} />
      {mode !== 'reset' && mine.uid ? (
        <Card className="gap-2">
          <Text className="text-sm leading-5 text-slate-200">{name}’s training belongs to the account they used before. Sign in with that one to carry on syncing. With a different account you get a new player, so nothing mixes.</Text>
          <Pressable accessibilityRole="button" onPress={() => linkAccount(active, undefined)} hitSlop={8}>
            <Text className="text-sm font-semibold text-pitch">Use a different account for {name} instead</Text>
          </Pressable>
        </Card>
      ) : (
        mode !== 'reset' && list.length > 1 && <Text className="text-sm text-slate-200">This account will be for {name}, who is playing now.</Text>
      )}
      {mode !== 'reset' && (
        <View className="flex-row rounded-xl bg-ink-card p-1">
          {(['signin', 'signup'] as const).map((m) => (
            <Pressable
              key={m}
              accessibilityRole="tab"
              aria-selected={mode === m}
              onPress={() => {
                setMode(m);
                setError(null);
              }}
              className={`flex-1 items-center rounded-lg py-2.5 ${mode === m ? 'bg-pitch' : ''}`}
            >
              <Text className={`text-sm font-bold ${mode === m ? 'text-ink' : 'text-slate-300'}`}>{m === 'signin' ? 'Sign in' : 'Create account'}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <Card className="gap-3">
        {mode === 'signup' && <Field label="First name (optional)" value={first} onChangeText={setFirst} testID="name" />}
        <Field label="Email" value={email} onChangeText={setEmail} email testID="email" />
        {mode !== 'reset' && <Field label="Password" value={password} onChangeText={setPassword} secure testID="password" onSubmit={submit} />}
        {mode === 'signup' && <Text className="text-xs text-ink-soft">At least 6 characters.</Text>}
        {error && (
          <Text testID="auth-error" className="text-sm text-rose">
            {error}
          </Text>
        )}
        <Button
          label={busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
          icon={mode === 'reset' ? 'mail' : 'log-in-outline'}
          disabled={busy || !email || (mode !== 'reset' && !password)}
          onPress={submit}
        />
      </Card>
      <Pressable
        onPress={() => {
          setMode(mode === 'reset' ? 'signin' : 'reset');
          setError(null);
          setNotice(null);
        }}
        className="items-center py-1"
      >
        <Text className="text-sm text-pitch">{mode === 'reset' ? 'Back to sign in' : 'Forgot your password?'}</Text>
      </Pressable>
      <Card className="flex-row items-start gap-3">
        <Ionicons name="shield-checkmark" size={20} color={COLORS.pitch} />
        <Text className="flex-1 text-xs leading-4 text-ink-soft">
          An account is optional: everything works offline without one. Your data is private to your account. Videos of you are only saved if you say yes, stay on this device until you delete them, and are never part of your account. The live camera picture stays on your device too, unless you show it on a TV. Deleting your account doesn’t delete videos: do that in My videos and 3D.
        </Text>
      </Card>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} className="items-center py-2">
        <Text className="text-xs text-ink-soft">Not now</Text>
      </Pressable>
    </Screen>
  );
}
