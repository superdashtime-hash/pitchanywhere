import Constants from 'expo-constants';
import { Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { Ionicons } from '@/components/Icon';
import { Button } from '@/components/ui';
import { COLORS } from '@/constants/options';

import type { EmbedResultMessage, PoseCoachProps } from './types';
import { useCameraPermission } from './useCameraPermission';

/**
 * Native (Android) camera coach. Pose tracking runs in the same MediaPipe web
 * coach as the website, hosted in a WebView (video still never leaves the device:
 * the page only downloads the model). The page posts its result back here.
 */
export const WEB_APP_URL: string = (Constants.expoConfig?.extra as { webAppUrl?: string } | undefined)?.webAppUrl ?? 'https://superdashtime-hash.github.io/pitchanywhere';

export function PoseCoach({ exercise, onFinish, onCancel }: PoseCoachProps) {
  const permission = useCameraPermission();

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data) as EmbedResultMessage;
      if (msg.type === 'pitchanywhere-form-check' && msg.exerciseId === exercise.id) onFinish(msg.summary, msg.seconds);
      else if ((msg as { type: string }).type === 'pitchanywhere-cancel') onCancel();
    } catch {
      // Ignore unrelated messages.
    }
  };

  if (permission === 'denied') {
    return (
      <View className="m-4 gap-3 rounded-2xl border border-rose bg-ink-card p-4">
        <Ionicons name="videocam-off" size={28} color={COLORS.rose} />
        <Text className="text-sm leading-5 text-white">Camera permission is off. Enable it for PitchAnywhere in Android Settings → Apps → PitchAnywhere → Permissions.</Text>
        <Button label="Back" variant="secondary" onPress={onCancel} />
      </View>
    );
  }
  if (permission === 'pending') return <View className="flex-1" />;

  return (
    <View className="flex-1">
      <WebView
        source={{ uri: `${WEB_APP_URL}/camera/${exercise.id}?embed=1` }}
        onMessage={onMessage}
        javaScriptEnabled
        domStorageEnabled
        mediaPlaybackRequiresUserAction={false}
        allowsInlineMediaPlayback
        mediaCapturePermissionGrantType="grant"
        style={{ backgroundColor: COLORS.ink }}
      />
    </View>
  );
}
