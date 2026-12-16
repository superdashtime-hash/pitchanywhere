import '../global.css';

import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { COLORS } from '@/constants/options';
import { AppStateProvider } from '@/hooks/useAppState';
import { AuthProvider } from '@/hooks/useAuth';
import { CastProvider } from '@/hooks/useCast';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, primary: COLORS.pitch, background: COLORS.ink, card: COLORS.ink, border: COLORS.line, text: COLORS.white },
};

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider value={theme}>
        <AppStateProvider>
          <AuthProvider>
          <CastProvider>
          <StatusBar style="light" />
          <Stack screenOptions={{ headerStyle: { backgroundColor: COLORS.ink }, headerTintColor: COLORS.white, contentStyle: { backgroundColor: COLORS.ink } }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="drill/[id]" options={{ title: 'Drill', headerBackTitle: 'Back' }} />
            <Stack.Screen name="camera/[id]" options={{ title: 'Camera form check', headerBackTitle: 'Back' }} />
            <Stack.Screen name="account" options={{ title: 'Account & sync', headerBackTitle: 'Back' }} />
            <Stack.Screen name="+not-found" options={{ title: 'Not found' }} />
          </Stack>
          </CastProvider>
          </AuthProvider>
        </AppStateProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
