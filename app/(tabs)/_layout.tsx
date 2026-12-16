import { Ionicons } from '@/components/Icon';
import { Tabs } from 'expo-router/js-tabs';
import type { ColorValue } from 'react-native';

import { COLORS } from '@/constants/options';
import type { IconName } from '@/components/ui';

function icon(name: IconName, focusedName: IconName) {
  return ({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) => (
    <Ionicons name={focused ? focusedName : name} color={color as string} size={size} />
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.pitch,
        tabBarInactiveTintColor: COLORS.soft,
        tabBarStyle: { backgroundColor: COLORS.ink, borderTopColor: COLORS.line },
        tabBarLabelStyle: { fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Quick Setup', tabBarIcon: icon('flash-outline', 'flash') }} />
      <Tabs.Screen name="coach" options={{ title: 'Coach', tabBarIcon: icon('person-outline', 'person') }} />
      <Tabs.Screen name="drills" options={{ title: 'Drills', tabBarIcon: icon('library-outline', 'library') }} />
      <Tabs.Screen name="train" options={{ title: 'Train', tabBarIcon: icon('stopwatch-outline', 'stopwatch') }} />
      <Tabs.Screen name="progress" options={{ title: 'Progress', tabBarIcon: icon('trophy-outline', 'trophy') }} />
    </Tabs>
  );
}
