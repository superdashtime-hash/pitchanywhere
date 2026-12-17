import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { CastButton } from '@/components/cast/CastButton';
import { Ionicons } from '@/components/Icon';
import { Avatar } from '@/components/profile/Avatar';
import { Header } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { useAppState } from '@/hooks/useAppState';
import { useAuth } from '@/hooks/useAuth';

/** Small header buttons: show on a TV, settings, and who is playing. */
export function HeaderButtons() {
  const { me } = useAppState();
  const { sync } = useAuth();
  return (
    <View className="flex-row items-center gap-2">
      <CastButton />
      <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => router.push('/settings')} className="rounded-full border border-ink-line p-2 active:opacity-70">
        <Ionicons name="settings-outline" size={18} color={COLORS.soft} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Profile${me.name ? ` of ${me.name}` : ''}${sync === 'error' ? '. Sync problem' : ''}`} onPress={() => router.push('/profile')} className="active:opacity-70">
        <Avatar me={me} />
        {sync === 'error' && <View className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-ink bg-rose" />}
      </Pressable>
    </View>
  );
}

/** The top of every tab. */
export function TabHeader(props: { eyebrow?: string; title: string; subtitle?: string }) {
  return (
    <View className="gap-1">
      <View className="-mb-2 flex-row justify-end">
        <HeaderButtons />
      </View>
      <Header {...props} />
    </View>
  );
}
