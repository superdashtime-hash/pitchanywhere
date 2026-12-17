import { Ionicons } from '@/components/Icon';
import { Tabs } from 'expo-router/js-tabs';
import { Platform, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { COLORS } from '@/constants/options';
import type { IconName } from '@/components/ui';
import { useAppState } from '@/hooks/useAppState';
import { tabMeta, tabsOf } from '@/lib/customize';
import { textScale } from '@/lib/look';

function icon(name: IconName, focusedName: IconName) {
  return ({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) => (
    <Ionicons name={focused ? focusedName : name} color={color as string} size={size} />
  );
}

export default function TabsLayout() {
  const { settings } = useAppState();
  const { bottom } = useSafeAreaInsets();
  // Android sizes the bar and follows the phone's text size by itself.
  const web = Platform.OS === 'web';
  const size = Math.round(10.5 * textScale(settings.look?.text));
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.pitch,
        tabBarInactiveTintColor: COLORS.soft,
        tabBarStyle: { backgroundColor: COLORS.ink, borderTopColor: COLORS.line, ...(web ? { height: 44 + Math.round(size * 1.5) + bottom } : {}) },
        tabBarLabelStyle: { fontWeight: '600', ...(web ? { fontSize: size, lineHeight: Math.round(size * 1.4) } : {}) },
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
