import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { useCameraPermission } from '@/components/camera/useCameraPermission';
import { Button } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { useAppState } from '@/hooks/useAppState';
import { setCameraSettings, useCameraSettings } from '@/hooks/useCameraSettings';
import { WEB_APP_URL } from '@/lib/cast/url';
import { readCameraSettings } from '@/lib/pose/cameraOptions';

import type { StudioGiven, StudioMessage } from './studioMessages';

/** Native: the website's 3D form page in a WebView. It gets the player's details from here and sends back results to save. */
export function FormStudio() {
  const permission = useCameraPermission();
  const { settings, setSettings, trainer, logFormCheck } = useAppState();
  const camera = useCameraSettings();
  const web = useRef<WebView<unknown>>(null);
  const assessments = trainer.profile?.assessments;
  const latest = assessments?.[assessments.length - 1];
  const given = useRef<StudioGiven>({});
  given.current = { body: settings.body, sound: settings.sound, voice: settings.voice, camera, experience: latest?.experience, age: latest?.age };
  const send = () => web.current?.injectJavaScript(`window.__pitchForm && window.__pitchForm(${JSON.stringify(given.current)}); true;`);
  useEffect(() => {
    send();
  }, [settings.body]);

  const onMessage = (e: WebViewMessageEvent) => {
    let msg: StudioMessage;
    try {
      msg = JSON.parse(e.nativeEvent.data) as StudioMessage;
    } catch {
      return; // Unrelated message.
    }
    if (msg.type === 'pitchanywhere-camera') setCameraSettings(readCameraSettings(msg.settings));
    if (msg.type !== 'pitchanywhere-form') return;
    if (msg.event === 'mounted') send();
    else if (msg.event === 'body') setSettings({ body: msg.body });
    else if (msg.event === 'log') logFormCheck(msg.log);
    else if (msg.event === 'drill') router.push({ pathname: '/drill/[id]', params: { id: msg.id } });
    else if (msg.event === 'close') router.back();
  };

  if (permission === 'pending') return <View className="flex-1 bg-ink" />;
  if (permission === 'denied')
    return (
      <View className="flex-1 justify-center gap-3 bg-ink p-6">
        <Text className="text-sm leading-5 text-white">Camera permission is off. Turn it on in Android Settings → Apps → PitchAnywhere → Permissions.</Text>
        <Button label="Back" variant="secondary" onPress={() => router.back()} />
      </View>
    );
  return (
    <WebView
      ref={web}
      source={{ uri: `${WEB_APP_URL}/camera/form?embed=1` }}
      onMessage={onMessage}
      javaScriptEnabled
      domStorageEnabled
      mediaPlaybackRequiresUserAction={false}
      allowsInlineMediaPlayback
      mediaCapturePermissionGrantType="grant"
      style={{ flex: 1, backgroundColor: COLORS.ink }}
    />
  );
}
