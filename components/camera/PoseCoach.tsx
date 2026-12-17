import { useState } from 'react';
import { Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { Ionicons } from '@/components/Icon';
import { Button } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { useAppState } from '@/hooks/useAppState';
import { setCameraSettings, useCameraSettings } from '@/hooks/useCameraSettings';
import { setVideoConsent, useVideoConsent } from '@/hooks/useVideoConsent';
import { WEB_APP_URL } from '@/lib/cast/url';
import { hostParams } from '@/lib/host';
import { readCameraSettings } from '@/lib/pose/cameraOptions';
import { readConsent } from '@/lib/video/library';

import type { EmbedResultMessage, PoseCoachProps } from './types';
import { useCameraPermission } from './useCameraPermission';

/**
 * Native (Android) camera coach. Pose tracking runs in the same MediaPipe web
 * coach as the website, hosted in a WebView (the video is analysed on the device:
 * the page only downloads the model). The page posts its result back here.
 */
export function PoseCoach({ exercise, save, onFinish, onCancel }: PoseCoachProps) {
  const permission = useCameraPermission();
  const camera = useCameraSettings();
  // The page keeps its own copy once open; loading it again would restart the check.
  const [first] = useState(() => encodeURIComponent(JSON.stringify(camera)));
  const consent = useVideoConsent();
  const { settings, profiles } = useAppState();
  // The page saves the video under this name, so the app can find it again.
  const [saving] = useState(() => `&consent=${encodeURIComponent(JSON.stringify(consent))}${save ? `&group=${encodeURIComponent(save.group)}` : ''}${hostParams(settings.look, profiles)}`);

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data) as EmbedResultMessage;
      if (msg.type === 'pitchanywhere-form-check' && msg.exerciseId === exercise.id) onFinish(msg.summary, msg.seconds);
      else if ((msg as { type: string }).type === 'pitchanywhere-cancel') onCancel();
      else if ((msg as { type: string }).type === 'pitchanywhere-consent') {
        const c = readConsent((msg as unknown as { consent: unknown }).consent);
        if (c) setVideoConsent(c.answer, c.who);
      } else if ((msg as { type: string }).type === 'pitchanywhere-camera') setCameraSettings(readCameraSettings((msg as unknown as { settings: unknown }).settings));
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
        source={{ uri: `${WEB_APP_URL}/camera/${exercise.id}?embed=1&camera=${first}${saving}` }}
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
