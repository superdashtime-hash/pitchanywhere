import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ToApp } from '@/components/controls';
import { BodyForm } from '@/components/form/BodyForm';
import { Ionicons } from '@/components/Icon';
import { Avatar } from '@/components/profile/Avatar';
import { CardEditor } from '@/components/profile/CardEditor';
import { WeekCard } from '@/components/profile/WeekCard';
import { Button, Card, Pill, Screen, SectionTitle, Stat } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { useAppState } from '@/hooks/useAppState';
import { useAuth } from '@/hooks/useAuth';
import { heightText, weightText } from '@/lib/form/body';
import { freshCard, MAX_PROFILES, nameOf, POSITIONS } from '@/lib/profiles';
import { roleInfo, sameFit } from '@/lib/tailor';
import { computeStreaks, currentTier, earnedBadges, totals } from '@/lib/progress';

export default function ProfileScreen() {
  const { ready, profiles } = useAppState();
  if (!ready) return <Screen>{null}</Screen>;
  // Someone else's half-filled form must not carry over.
  return <Page key={profiles.active} />;
}

const FOOT = { left: 'left-footed', right: 'right-footed', both: 'two-footed' } as const;

function Page() {
  const { profiles, me, setMe, openProfile, addProfile, deleteProfile, settings, setSettings, progress, trainer, fitProgram } = useAppState();
  const { user, signOut } = useAuth();
  const [form, setForm] = useState<'card' | 'body' | 'new' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const t = useMemo(() => totals(progress), [progress]);
  const streak = useMemo(() => computeStreaks(progress.sessions).current, [progress.sessions]);
  const tier = useMemo(() => currentTier(progress).tier, [progress]);
  const badges = useMemo(() => earnedBadges(progress).size, [progress]);
  const { list, active } = profiles;
  const mine = list.find((p) => p.id === active) ?? list[0];
  const name = nameOf(mine, list);
  const answers = trainer.profile?.assessments;
  const { body } = settings;

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    try {
      await work();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'That didn’t work. Try again.');
    }
    setBusy(false);
  };

  return (
    <Screen>
      <ToApp />
      {form === 'card' ? (
        <CardEditor
          initial={me}
          saveLabel="Save"
          onCancel={() => setForm(null)}
          onSave={(card) => {
            setMe({ number: undefined, team: undefined, position: undefined, role: undefined, ...card });
            setForm(null);
          }}
        />
      ) : (
        <View className="items-center gap-2 pt-2">
          <Avatar me={me} size={96} />
          <Text className="text-center text-3xl font-black text-white">
            {name}
            {me.number !== undefined && <Text className="text-ink-soft"> #{me.number}</Text>}
          </Text>
          {me.team && <Text className="text-sm text-slate-200">{me.team}</Text>}
          <View className="flex-row flex-wrap justify-center gap-2">
            <Pill label={tier.name} color={COLORS.pitch} icon="ribbon-outline" />
            {me.position && me.position !== 'unsure' && <Pill label={roleInfo(me.role)?.label ?? POSITIONS.find((p) => p.id === me.position)?.label ?? ''} color={COLORS.sky} />}
            {body && <Pill label={FOOT[body.foot]} />}
          </View>
          <Button label={me.name ? 'Edit profile' : 'Set up your profile'} icon="create-outline" variant={me.name ? 'ghost' : 'primary'} onPress={() => setForm('card')} />
        </View>
      )}

      <View className="flex-row flex-wrap gap-2">
        <Stat label="Day streak" value={streak} icon="flame" color={COLORS.amber} />
        <Stat label="Total XP" value={t.xp} icon="star" />
        <Stat label="Minutes trained" value={t.minutes} icon="time" color={COLORS.sky} />
        <Stat label="Badges" value={badges} icon="medal" color={COLORS.rose} />
      </View>

      <WeekCard />

      <Card className="gap-3">
        <SectionTitle
          right={
            form !== 'body' && (
              <Pressable accessibilityRole="button" onPress={() => setForm('body')} hitSlop={8}>
                <Text className="text-xs font-semibold text-pitch">{body ? 'Change' : 'Fill in'}</Text>
              </Pressable>
            )
          }
        >
          Body and stronger foot
        </SectionTitle>
        {form === 'body' ? (
          <BodyForm
            initial={body}
            age={answers?.[answers.length - 1]?.age}
            onCancel={() => setForm(null)}
            onSave={(next) => {
              setSettings({ body: next });
              setForm(null);
            }}
          />
        ) : (
          <Text className="text-sm leading-5 text-slate-200">
            {body ? `${heightText(body)} · ${weightText(body.weightKg, body)} · ${FOOT[body.foot]}` : 'Your height, weight and stronger foot make your coach program, the 3D model and the camera’s advice fit you.'}
          </Text>
        )}
        {trainer.regimen && answers?.length && form !== 'body' && !sameFit(trainer.regimen.assessment, { role: me.role, body }) ? (
          <View className="gap-2">
            <Text className="text-sm leading-5 text-white">Your coach program doesn’t use your latest position and body yet.</Text>
            <Button label="Update my program" icon="sparkles" onPress={() => fitProgram({ role: me.role, position: me.position, body })} />
          </View>
        ) : null}
      </Card>

      <Card className="gap-3">
        <SectionTitle>Players on this device</SectionTitle>
        <Text className="text-xs leading-4 text-ink-soft">Every player has their own progress, coach program, settings and videos. Anyone using this device can switch: there’s no password.</Text>
        <View className="gap-2" accessibilityRole="radiogroup" accessibilityLabel="Who is playing">
          {list.map((p) => {
            const on = p.id === active;
            return (
              <Pressable
                key={p.id}
                accessibilityRole="radio"
                accessibilityLabel={nameOf(p, list)}
                aria-checked={on}
                disabled={busy}
                onPress={() => void run(() => openProfile(p.id))}
                className={`flex-row items-center gap-3 rounded-xl border p-3 active:opacity-80 ${on ? 'border-pitch bg-pitch/15' : 'border-ink-line'}`}
              >
                <Avatar me={p.id === active ? me : p.me} size={40} />
                <View className="flex-1">
                  <Text className="text-base font-bold text-white">{nameOf(p, list)}</Text>
                  <Text className="text-xs text-ink-soft">{[on && 'Playing now', p.uid && (p.uid === user?.uid ? 'Backed up to your account' : 'Has an account')].filter(Boolean).join(' · ') || 'Tap to switch'}</Text>
                </View>
                {on && <Ionicons name="checkmark-circle" size={22} color={COLORS.pitch} />}
              </Pressable>
            );
          })}
        </View>
        {form === 'new' ? (
          <CardEditor initial={freshCard(list)} needsName saveLabel="Add player" onCancel={() => setForm(null)} onSave={(card) => void run(() => addProfile(card))} />
        ) : list.length < MAX_PROFILES ? (
          <Button label="Add a player" icon="person-add-outline" variant="secondary" disabled={busy} onPress={() => setForm('new')} />
        ) : (
          <Text className="text-xs text-ink-soft">That’s the most players one device can have.</Text>
        )}
      </Card>

      {problem !== '' && <Text className="text-sm text-rose">{problem}</Text>}
      <Button label="Settings" icon="settings-outline" variant="ghost" onPress={() => router.push('/settings')} />
      {list.length > 1 &&
        (form === 'delete' ? (
          <Card className="gap-3 border-rose">
            <Text className="text-sm font-bold text-white">Delete {name} from this device?</Text>
            <Text className="text-sm leading-5 text-slate-200">
              This deletes their progress, coach program and settings here and can’t be undone. {mine.uid ? 'What was backed up to their account stays in the account' : 'They have no account, so there is no other copy'}.
              {mine.uid && mine.uid === user?.uid ? ' You’ll be signed out.' : ''} Their videos stay until someone deletes them, and every player on this device can see them from then on. To delete them too, do that in My videos first.
            </Text>
            <View className="flex-row gap-2">
              <Button className="flex-1" label="Keep" variant="secondary" onPress={() => setForm(null)} />
              <Button
                className="flex-1"
                label="Delete"
                variant="danger"
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    // Signed in without its player, the account would move on to the next one.
                    if (mine.uid && mine.uid === user?.uid) await signOut();
                    await deleteProfile(active);
                  })
                }
              />
            </View>
          </Card>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => setForm('delete')} className="items-center py-2">
            <Text className="text-xs text-rose">Delete {name} from this device</Text>
          </Pressable>
        ))}
    </Screen>
  );
}
