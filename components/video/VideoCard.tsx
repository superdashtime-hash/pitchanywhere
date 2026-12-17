import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { Ionicons } from '@/components/Icon';
import { COLORS } from '@/constants/options';
import { useVideoConsent } from '@/hooks/useVideoConsent';

import { useSaveQuestion } from './SaveQuestion';

/** On every result page: opens the video that was just saved, to see it in 3D. Without videos it says how to get them. */
export function VideoCard({ group }: { group: string | null }) {
  const consent = useVideoConsent();
  const { ask, sheet } = useSaveQuestion();
  if (consent?.answer === 'yes' && group)
    return <Row title="See yourself in 3D" text="Your video is saved. Turn it into a 3D model and see what to fix." onPress={() => router.push({ pathname: '/camera/videos', params: { group } })} />;
  if (consent?.answer === 'yes') return null;
  return (
    <>
      <Row title="Want to see this in 3D?" text="That needs a saved video. Turn saving on and it works from your next recording." onPress={() => ask(() => {}, true)} />
      {sheet}
    </>
  );
}

/** Opens everything that was saved. */
export function MyVideosCard() {
  return <Row title="My videos and 3D" text="Watch your saved videos, build 3D models from them or delete them." onPress={() => router.push('/camera/videos')} />;
}

function Row({ title, text, onPress }: { title: string; text: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="flex-row items-center gap-3 rounded-2xl border border-pitch/60 bg-pitch/10 p-4 active:opacity-80">
      <Ionicons name="cube" size={26} color={COLORS.pitch} />
      <View className="flex-1">
        <Text className="text-base font-bold text-white">{title}</Text>
        <Text className="text-xs leading-4 text-slate-300">{text}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={COLORS.pitch} />
    </Pressable>
  );
}
