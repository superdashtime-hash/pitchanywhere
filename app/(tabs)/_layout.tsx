import { Ionicons } from '@/components/Icon';
import { Tabs } from 'expo-router/js-tabs';
import type { ColorValue } from 'react-native';

import { COLORS } from '@/constants/options';
import type { IconName } from '@/components/ui';
import { useAppState } from '@/hooks/useAppState';
import { tabMeta, tabsOf } from '@/lib/customize';

function icon(name: IconName, focusedName: IconName) {
  return ({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) => (
    <Ionicons name={focused ? focusedName : name} color={color as string} size={size} />
  );
}

export default function TabsLayout() {
  const { settings } = useAppState();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.pitch,
        tabBarInactiveTintColor: COLORS.soft,
        tabBarStyle: { backgroundColor: COLORS.ink, borderTopColor: COLORS.line },
        tabBarLabelStyle: { fontWeight: '600' },
        sceneStyle: { backgroundColor: COLORS.ink },
      }}
    >
      {tabsOf(settings.tabs).map(({ id, shown }) => {
        const tab = tabMeta(id);
        // A hidden tab still opens from a link inside the app; only its button is gone.
        return <Tabs.Screen key={id} name={id} options={{ title: tab.label, tabBarIcon: icon(`${tab.icon}-outline`, tab.icon), ...(shown ? {} : { href: null }) }} />;
      })}
    </Tabs>
  );
}
