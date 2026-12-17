import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { CameraSettingsSheet } from '@/components/camera/CameraSettings';
import { Arranger, Choice, Toggle, ToApp } from '@/components/controls';
import { Ionicons } from '@/components/Icon';
import { Avatar } from '@/components/profile/Avatar';
import { GoalStepper } from '@/components/profile/WeekCard';
import { Button, Card, Header, Screen, type IconName } from '@/components/ui';
import { useSaveQuestion } from '@/components/video/SaveQuestion';
import { COLORS } from '@/constants/options';
import { useAppState } from '@/hooks/useAppState';
import { useAuth } from '@/hooks/useAuth';
import { setVideoConsent, useVideoConsent } from '@/hooks/useVideoConsent';
import { cardsOf, NEXTS, PREPS, PROGRESS_CARDS, readPace, RESTS, shownOf, startTab, tabMeta, tabsOf, type Pace, type VoiceSpeed } from '@/lib/customize';
import { unlockAudio } from '@/lib/feedback';
import { ACCENTS, paint, readLook, TEXT_SIZES, THEMES, type Look } from '@/lib/look';
import { nameOf } from '@/lib/profiles';
import { localDate } from '@/lib/progress';
import { say } from '@/lib/voice';

const WEB = Platform.OS === 'web';

function Section({ title, icon, children }: { title: string; icon: IconName; children: ReactNode }) {
  return (
    <Card className="gap-4">
      <View className="flex-row items-center gap-2">
        <Ionicons name={icon} size={20} color={COLORS.pitch} />
        <Text accessibilityRole="header" className="text-lg font-black text-white">
          {title}
        </Text>
      </View>
      {children}
    </Card>
  );
}

function LinkRow({ label, detail, onPress, left }: { label: string; detail?: string; onPress: () => void; left?: ReactNode }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="flex-row items-center gap-3 active:opacity-70">
      {left}
      <View className="flex-1 gap-0.5">
        <Text className="text-sm font-bold text-white">{label}</Text>
        {detail && <Text className="text-xs leading-4 text-ink-soft">{detail}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={18} color={COLORS.soft} />
    </Pressable>
  );
}

/** A button that only does it after asking. */
function Careful({ label, question, yes, onYes }: { label: string; question: string; yes: string; onYes: () => void }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <Button label={label} variant="ghost" onPress={() => setSure(true)} />;
  return (
    <View className="gap-2">
      <Text className="text-sm leading-5 text-white">{question}</Text>
      <View className="flex-row gap-2">
        <Button className="flex-1" label="Cancel" variant="secondary" onPress={() => setSure(false)} />
        <Button
          className="flex-1"
          label={yes}
          variant="danger"
          onPress={() => {
            setSure(false);
            onYes();
          }}
        />
      </View>
    </View>
  );
}

export default function SettingsScreen() {
  const { ready, profiles } = useAppState();
  if (!ready) return <Screen>{null}</Screen>;
  return <Page key={profiles.active} />;
}

function Page() {
  const { settings, setSettings, resetSettings, profiles, me, exportData, resetProgress } = useAppState();
  const { user, sync, owner, configured } = useAuth();
  const saves = useVideoConsent()?.answer === 'yes';
  const { ask, sheet } = useSaveQuestion();
  const [camera, setCamera] = useState(false);
  const [arranging, setArranging] = useState<'tabs' | 'cards' | null>(null);

  const look = readLook(settings.look);
  const setLook = (patch: Partial<Look>) => setSettings({ look: { ...look, ...patch } });
  const pace = readPace(settings.pace);
  const setPace = (patch: Partial<Pace>) => setSettings({ pace: { ...pace, ...patch } });
  const tabs = tabsOf(settings.tabs);
  const cards = cardsOf(settings.cards);
  const mine = profiles.list.find((p) => p.id === profiles.active) ?? profiles.list[0];
  const deviceIsLight = WEB && window.matchMedia('(prefers-color-scheme: light)').matches;
  const { light } = paint(look, deviceIsLight);

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(exportData(), null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `pitchanywhere-data-${localDate()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  return (
    <Screen>
      {sheet}
      {camera && <CameraSettingsSheet onClose={() => setCamera(false)} />}
      <ToApp />
      <Header eyebrow="Settings" title="Make it yours" subtitle={profiles.list.length > 1 ? `These are ${nameOf(mine, profiles.list)}’s settings. Every player has their own.` : 'Everything is saved as you change it.'} />

      <Card>
        <LinkRow
          left={<Avatar me={me} size={44} />}
          label={nameOf(mine, profiles.list)}
          detail={profiles.list.length > 1 ? 'Profile, weekly goal, switch player' : 'Profile, weekly goal, add another player'}
          onPress={() => router.push('/profile')}
        />
      </Card>

      <Section title="Look" icon="color-palette">
        <View className="gap-2" accessibilityRole="radiogroup" accessibilityLabel="Theme">
          <Text className="text-sm font-bold text-white">Theme</Text>
          <View className="flex-row flex-wrap gap-2">
            {THEMES.map((t) => {
              const { colors } = paint({ theme: t.id, accent: look.accent }, deviceIsLight);
              const on = look.theme === t.id;
              return (
                <Pressable
                  key={t.id}
                  accessibilityRole="radio"
                  accessibilityLabel={`${t.label}. ${t.detail}`}
                  aria-checked={on}
                  onPress={() => setLook({ theme: t.id })}
                  className={`min-w-[30%] flex-1 gap-2 rounded-xl border-2 p-2 active:opacity-80 ${on ? 'border-pitch' : 'border-ink-line'}`}
                >
                  <View className="h-12 justify-end gap-1 rounded-lg border p-1.5" style={{ backgroundColor: colors.ink, borderColor: colors.line }}>
                    <View style={{ height: 6, width: '70%', borderRadius: 3, backgroundColor: colors.white }} />
                    <View style={{ height: 10, width: '45%', borderRadius: 4, backgroundColor: colors.pitch }} />
                  </View>
                  <View>
                    <Text className="text-sm font-bold text-white">{t.label}</Text>
                    <Text className="text-[11px] text-ink-soft">{t.detail}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View className="gap-2" accessibilityRole="radiogroup" accessibilityLabel="Colour">
          <Text className="text-sm font-bold text-white">Colour</Text>
          <View className="flex-row flex-wrap gap-3">
            {ACCENTS.map((a) => {
              const on = look.accent === a.id;
              return (
                <Pressable
                  key={a.id}
                  accessibilityRole="radio"
                  accessibilityLabel={a.label}
                  aria-checked={on}
                  onPress={() => setLook({ accent: a.id })}
                  className="h-11 w-11 items-center justify-center rounded-full border-2 active:opacity-80"
                  style={{ backgroundColor: light ? a.deep : a.bright, borderColor: on ? COLORS.white : 'transparent' }}
                >
                  {on && <Ionicons name="checkmark" size={22} color={COLORS.ink} />}
                </Pressable>
              );
            })}
          </View>
        </View>
        {WEB ? (
          <Choice title="Text size" value={look.text} options={TEXT_SIZES.map((t) => [t.id, t.label])} onPick={(text) => setLook({ text })} />
        ) : (
          <Text className="text-xs leading-4 text-ink-soft">Text size follows your phone’s own setting.</Text>
        )}
        <Toggle label="Animations" hint="Things slide, bounce and pulse. Off if your device asks for less movement." value={look.motion} onChange={(motion) => setLook({ motion })} />
      </Section>

      <Section title="Tabs and start page" icon="apps">
        <Choice title="Open the app on" value={startTab(tabs, settings.start)} options={shownOf(tabs).map((id) => [id, tabMeta(id).label])} onPick={(start) => setSettings({ start })} />
        {arranging === 'tabs' ? (
          <Arranger list={tabs} label={(id) => tabMeta(id).label} locked={['train']} onChange={(next) => setSettings({ tabs: next })} />
        ) : (
          <LinkRow label="Order and hide tabs" detail={shownOf(tabs).map((id) => tabMeta(id).label).join(', ')} onPress={() => setArranging('tabs')} />
        )}
        {arranging === 'cards' ? (
          <Arranger list={cards} label={(id) => PROGRESS_CARDS.find((c) => c.id === id)?.label ?? id} onChange={(next) => setSettings({ cards: next })} />
        ) : (
          <LinkRow label="Order and hide parts of Progress" detail={`${shownOf(cards).length} of ${cards.length} shown`} onPress={() => setArranging('cards')} />
        )}
      </Section>

      <Section title="Training" icon="stopwatch">
        <GoalStepper />
        <Toggle label="Start workouts on camera" hint="It counts your reps and touches. You can still start without it." value={settings.camera} onChange={(on) => setSettings({ camera: on })} />
        <Choice title="Time to get ready" value={String(pace.prep)} options={PREPS.map((s) => [String(s), `${s} s`])} onPick={(s) => setPace({ prep: Number(s) })} />
        <Choice title="Rest between sets" value={String(pace.rest)} options={RESTS.map((x) => [String(x), x === 1 ? 'Normal' : x === 0.5 ? 'Half' : `${x}×`])} onPick={(x) => setPace({ rest: Number(x) })} />
        <Choice title="Time to set up the next drill" value={String(pace.next)} options={NEXTS.map((s) => [String(s), `${s} s`])} onPick={(s) => setPace({ next: Number(s) })} />
        <Text className="text-xs leading-4 text-ink-soft">New times count from the next workout you start. Changing the rest restarts one that’s already loaded.</Text>
        {WEB && <Toggle label="Beeps" value={settings.sound} onChange={(sound) => setSettings({ sound })} />}
        <Toggle label="Vibration" hint={WEB ? 'On phones and browsers that support it.' : undefined} value={settings.vibrate !== false} onChange={(vibrate) => setSettings({ vibrate })} />
        <Toggle
          label="Voice coach"
          hint="Says what’s next and what to focus on."
          value={settings.voice}
          onChange={(voice) => {
            unlockAudio();
            setSettings({ voice });
            if (voice) say('Voice coach on.');
          }}
        />
        {settings.voice && (
          <Choice<VoiceSpeed>
            title="Voice speed"
            value={settings.voiceSpeed ?? 'normal'}
            options={[['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']]}
            onPick={(voiceSpeed) => {
              setSettings({ voiceSpeed });
              say('Set two. Keep your head up.');
            }}
          />
        )}
      </Section>

      <Section title="Camera and videos" icon="videocam">
        <LinkRow label="Camera settings" detail="Which camera, zoom, picture, drawings, TV. The same for everyone on this device." onPress={() => setCamera(true)} />
        <Toggle label="Save videos for 3D" hint="On this device only, until you delete them. Turning it off keeps the videos you have." value={saves} onChange={(on) => (on ? ask(() => {}, true) : setVideoConsent('no'))} />
        <LinkRow label="My videos and 3D" onPress={() => router.push('/camera/videos')} />
      </Section>

      <Section title="Account" icon="cloud">
        <LinkRow
          label={user ? (user.email ?? 'Signed in') : configured ? 'Sign in to back up and sync' : 'Cloud sync is off'}
          detail={owner ? `Belongs to ${nameOf(owner, profiles.list)}, so nothing syncs now` : user ? (sync === 'error' ? 'Sync problem' : sync === 'syncing' ? 'Syncing…' : 'Synced, settings included') : 'Optional. Everything works without an account.'}
          onPress={() => router.push('/account')}
        />
      </Section>

      <Section title="Your data" icon="server">
        {WEB && <Button label="Download my data" icon="download-outline" variant="secondary" onPress={download} />}
        <Careful label="Reset settings" question="Put the look, tabs, Progress page and training settings back to how they came? Your profile and progress stay." yes="Reset" onYes={resetSettings} />
        <Careful
          label="Reset progress"
          question={`Erase all streaks, XP, badges and saved drills${profiles.list.length > 1 ? ` of ${nameOf(mine, profiles.list)}` : ''} on this device? Videos stay; you delete those in My videos and 3D.`}
          yes="Erase"
          onYes={resetProgress}
        />
      </Section>
      <Text className="text-center text-xs text-ink-soft">PitchAnywhere {Constants.expoConfig?.version ?? ''}</Text>
    </Screen>
  );
}
