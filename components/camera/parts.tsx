/** Pieces shared by the full-screen camera views. Text is large because people read it from 2–3 m away. */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ionicons } from '@/components/Icon';
import { Button, type IconName } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { useFullscreen } from '@/hooks/useFullscreen';
import { useNight } from '@/hooks/useLook';
import { useVideoConsent } from '@/hooks/useVideoConsent';
import { canFullscreen, enterFullscreen, exitFullscreen } from '@/lib/fullscreen';
import type { BallLive } from '@/lib/ball/analyzer';
import { placeText } from '@/lib/ball/touches';
import type { LiveCue } from '@/lib/pose/analyzers';

import type { BallStatus } from './types';

/** Time to walk from the phone into the picture. */
export const WALK_BACK_MS = 10_000;

const WAKE_TAG = 'pitchanywhere-camera';

/** Covers the whole app, tab bar included, and closes itself when the player goes to another tab. */
export function CameraModal({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  useNight();
  const close = useRef(onClose);
  close.current = onClose;
  useFocusEffect(useCallback(() => () => close.current(), []));
  useEffect(() => {
    const awake = activateKeepAwakeAsync(WAKE_TAG).then(
      () => true,
      () => false,
    );
    return () => {
      awake.then((ok) => (ok ? deactivateKeepAwake(WAKE_TAG) : undefined)).catch(() => {});
    };
  }, []);
  return (
    <Modal visible animationType="none" onRequestClose={onClose}>
      <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-black">
        {children}
      </SafeAreaView>
    </Modal>
  );
}

export function CameraError({ message, carryOn, onBack }: { message: string; carryOn?: () => void; onBack: () => void }) {
  return (
    <View className="flex-1 justify-center bg-ink p-4">
      <View className="gap-3 rounded-2xl border border-rose bg-ink-card p-4">
        <Ionicons name="videocam-off" size={28} color={COLORS.rose} />
        <Text className="text-sm leading-5 text-white">{message}</Text>
        {carryOn && <Button label="Carry on without the camera" onPress={carryOn} />}
        <Button label="Back" variant="secondary" onPress={onBack} />
      </View>
    </View>
  );
}

export function CameraLoading() {
  const saves = useVideoConsent()?.answer === 'yes';
  return (
    <View className="absolute inset-0 items-center justify-center gap-2 bg-ink/80 px-6">
      <Ionicons name="hourglass-outline" size={28} color={COLORS.pitch} />
      <Text className="text-center text-base text-white">Starting the camera… Prop your phone up 2–3 m away.</Text>
      <Text className="text-center text-xs text-ink-soft">🔒 Video is analysed on this device. {saves ? 'As you agreed, it’s saved here until you delete it.' : 'It isn’t saved.'} The first run downloads the tracking models (about 10 MB, or 17 MB with a ball).</Text>
    </View>
  );
}

/** Big number in a corner. */
export function Tile({ value, label, color = COLORS.white }: { value: string | number; label: string; color?: string }) {
  return (
    <View className="rounded-xl bg-ink/80 px-4 py-2">
      <Text className="text-5xl font-black" style={{ fontVariant: ['tabular-nums'], color }}>
        {value}
      </Text>
      <Text className="text-xs font-bold uppercase text-ink-soft">{label}</Text>
    </View>
  );
}

/** One line of coaching: what to fix now, or else what to focus on. */
export function CueBar({ title, cue, fallback }: { title: string; cue: LiveCue | null | undefined; fallback: string }) {
  const fix = cue && cue.kind !== 'good' ? cue : null;
  return (
    <View className="flex-row items-center gap-2 rounded-2xl border bg-ink/80 p-3" style={{ borderColor: fix ? COLORS.amber : COLORS.pitch }}>
      <Ionicons name={fix ? 'alert-circle' : 'bulb'} size={28} color={fix ? COLORS.amber : COLORS.pitch} />
      <View className="flex-1">
        <Text className="text-xs font-bold text-ink-soft">{title}</Text>
        <Text className="text-lg font-bold text-white">{fix?.text ?? fallback}</Text>
      </View>
    </View>
  );
}

export function SeenLine({ seen }: { seen: boolean }) {
  return <Text className={`text-center text-base font-bold ${seen ? 'text-pitch' : 'text-amber'}`}>{seen ? '✓ I can see you' : 'Move back until I can see your head and feet'}</Text>;
}

/** Before a drill with a ball: whether the camera has found it, and what to do if not. */
export function BallSeenLine({ ball }: { ball: BallStatus }) {
  if (ball === 'off') return null;
  return (
    <Text className={`text-center text-base font-bold ${ball === 'seen' ? 'text-pitch' : 'text-amber'}`}>
      {ball === 'seen' ? '✓ I can see the ball' : ball === 'loading' ? 'Getting ready to find the ball…' : 'Can’t find the ball. Hold it up, or pause and tap it on the screen'}
    </Text>
  );
}

/** The last touch, large enough to read while juggling. */
export function TouchStrip({ ball, juggling }: { ball: BallLive; juggling: boolean }) {
  return (
    <View className="flex-row items-center justify-between gap-2 rounded-2xl bg-ink/80 px-4 py-2">
      <View className="flex-1">
        <Text className="text-xs font-bold uppercase text-ink-soft">Last touch</Text>
        <Text className="text-xl font-black text-pitch">{ball.last ? placeText(ball.last) : '–'}</Text>
      </View>
      <View className="items-end">
        <Text className="text-xs font-bold uppercase text-ink-soft">{juggling ? 'Best in a row' : 'In the air'}</Text>
        <Text className="text-xl font-black text-white">{juggling ? ball.best : ball.streak}</Text>
      </View>
    </View>
  );
}

export function BarButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} className="items-center justify-center rounded-xl bg-ink-line px-4 active:opacity-80">
      <Ionicons name={icon} size={20} color={COLORS.white} />
    </Pressable>
  );
}

export function RoundButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} className="h-14 w-14 items-center justify-center rounded-2xl bg-ink-line active:opacity-80">
      <Ionicons name={icon} size={24} color={COLORS.white} />
    </Pressable>
  );
}

/** Also leaves full screen when the camera view closes. */
export function FullscreenButton() {
  const full = useFullscreen();
  if (!canFullscreen()) return null;
  return <BarButton icon={full ? 'contract' : 'expand'} label={full ? 'Exit full screen' : 'Full screen'} onPress={full ? exitFullscreen : enterFullscreen} />;
}
