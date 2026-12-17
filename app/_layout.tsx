import '../global.css';

import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { vars } from 'nativewind';
import { useEffect, useMemo, type ReactNode } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Ionicons } from '@/components/Icon';
import { COLORS } from '@/constants/options';
import { AppStateProvider, useAppState } from '@/hooks/useAppState';
import { AuthProvider } from '@/hooks/useAuth';
import { CastProvider } from '@/hooks/useCast';
import { useLook } from '@/hooks/useLook';
import { startTab, tabMeta, tabsOf } from '@/lib/customize';

/** Android: the colours behind the Tailwind classes. The website has them on the page itself (hooks/useLook.ts). */
function Paint({ children }: { children: ReactNode }) {
  const painted = useLook();
  useEffect(() => {
    if (Platform.OS !== 'web') void SystemUI.setBackgroundColorAsync(painted.colors.ink).catch(() => {});
  }, [painted]);
  if (Platform.OS === 'web') return children;
  return <View style={[{ flex: 1 }, vars(painted.vars)]}>{children}</View>;
}

/** Always there, also when the page was opened straight from a link and there is nothing to go back to. */
function BackButton() {
  return (
    <Pressable
      testID="back"
      accessibilityRole="button"
      accessibilityLabel="Back"
      hitSlop={10}
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      className="flex-row items-center gap-1 pr-3"
      style={{ marginLeft: Platform.OS === 'web' ? 12 : 0 }}
    >
      <Ionicons name="arrow-back" size={22} color={COLORS.white} />
      <Text className="text-base font-semibold text-white">Back</Text>
    </Pressable>
  );
}

let launched = false;

/** Goes to the tab the player wants to start on. Only when the app was opened without asking for a page. */
function Launch() {
  const { ready, settings } = useAppState();
  const path = usePathname();
  useEffect(() => {
    if (!ready || launched) return;
    launched = true;
    const to = tabMeta(startTab(tabsOf(settings.tabs), settings.start)).path;
    if (path === '/' && to !== '/') router.replace(to);
  }, [ready, path, settings.tabs, settings.start]);
  return null;
}

function Shell() {
  const painted = useLook();
  const theme = useMemo(() => {
    const base = painted.light ? DefaultTheme : DarkTheme;
    const c = painted.colors;
    return { ...base, colors: { ...base.colors, primary: c.pitch, background: c.ink, card: c.ink, border: c.line, text: c.white } };
  }, [painted]);
  return (
    <ThemeProvider value={theme}>
      <StatusBar style={painted.light ? 'dark' : 'light'} />
      <Launch />
      <Stack screenOptions={{ headerStyle: { backgroundColor: COLORS.ink }, headerTintColor: COLORS.white, contentStyle: { backgroundColor: COLORS.ink } }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="drill/[id]" options={{ title: 'Drill', headerBackTitle: 'Back' }} />
        <Stack.Screen name="camera/[id]" options={{ title: 'Camera form check', headerBackTitle: 'Back' }} />
        <Stack.Screen name="account" options={{ title: 'Account & sync', headerLeft: () => <BackButton /> }} />
        <Stack.Screen name="profile" options={{ title: 'Profile', headerBackTitle: 'Back' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings', headerBackTitle: 'Back' }} />
        <Stack.Screen name="+not-found" options={{ title: 'Not found' }} />
      </Stack>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <Paint>
        <AppStateProvider>
          <AuthProvider>
            <CastProvider>
              <Shell />
            </CastProvider>
          </AuthProvider>
        </AppStateProvider>
      </Paint>
    </SafeAreaProvider>
  );
}
