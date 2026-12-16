import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { CastButton } from '@/components/cast/CastButton';
import { Ionicons } from '@/components/Icon';
import { COLORS } from '@/constants/options';
import { useAuth } from '@/hooks/useAuth';

/** Small header buttons: show on a TV, and the signed-in state, which opens the account screen. */
export function AccountButton() {
  const { user, configured } = useAuth();
  return (
    <View className="flex-row items-center gap-2">
    <CastButton />
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={user ? 'Account and sync' : 'Sign in to sync'}
      onPress={() => router.push('/account')}
      className={`flex-row items-center gap-1.5 rounded-full border px-3 py-2 ${user ? 'border-pitch bg-pitch/15' : 'border-ink-line'}`}
    >
      <Ionicons name={user ? 'cloud-done' : configured ? 'person-circle-outline' : 'cloud-offline-outline'} size={18} color={user ? COLORS.pitch : COLORS.soft} />
      <Text className="text-xs font-semibold text-white">{user ? 'Synced' : 'Sign in'}</Text>
    </Pressable>
    </View>
  );
}
