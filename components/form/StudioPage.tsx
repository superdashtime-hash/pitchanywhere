import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { useCameraPermission } from '@/components/camera/useCameraPermission';
import { Button } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { useAppState } from '@/hooks/useAppState';
import { setCameraSettings, useCameraSettings } from '@/hooks/useCameraSettings';
import { setVideoConsent, useVideoConsent } from '@/hooks/useVideoConsent';
import { WEB_APP_URL } from '@/lib/cast/url';
import { hostParams } from '@/lib/host';
import { readCameraSettings } from '@/lib/pose/cameraOptions';
import { readConsent } from '@/lib/video/library';

import type { StudioGiven, StudioMessage } from './studioMessages';

interface Props {
  /** A page of the website, starting with a slash. */
  path: string;
  needsCamera?: boolean;
}

/**
 * Native: one of the website's 3D pages in a WebView. It gets the player's details from here and sends back results
 * to save. All these pages share the website's own storage inside the app, so they see the same saved videos.
 */
export function StudioPage(props: Props) {
  return props.needsCamera ? <WithCamera {...props} /> : <Page {...props} />;
}

function WithCamera(props: Props) {
  const permission = useCameraPermission();
  if (permission === 'pending') return <View className="flex-1 bg-ink" />;
  if (permission === 'denied')
    return (
      <View className="flex-1 justify-center gap-3 bg-ink p-6">
        <Text className="text-sm leading-5 text-white">Camera permission is off. Turn it on in Android Settings → Apps → PitchAnywhere → Permissions.</Text>
        <Button label="Back" variant="secondary" onPress={() => router.back()} />
      </View>
    );
  return <Page {...props} />;
}

function Page({ path }: Props) {
  const { settings, setSettings, trainer, logFormCheck, profiles } = useAppState();
  const camera = useCameraSettings();
  const consent = useVideoConsent();
  const web = useRef<WebView<unknown>>(null);
  const assessments = trainer.profile?.assessments;
  const latest = assessments?.[assessments.length - 1];
  const given = useRef<StudioGiven>({});
  given.current = { body: settings.body, sound: settings.sound, voice: settings.voice, camera, consent, experience: latest?.experience, age: latest?.age };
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
    if (msg.type === 'pitchanywhere-consent') {
      const c = readConsent(msg.consent);
      if (c) setVideoConsent(c.answer, c.who);
    }
    if (msg.type !== 'pitchanywhere-form') return;
    if (msg.event === 'mounted') send();
    else if (msg.event === 'body') setSettings({ body: msg.body });
    else if (msg.event === 'log') logFormCheck(msg.log);
    else if (msg.event === 'drill') router.push({ pathname: '/drill/[id]', params: { id: msg.id } });
    else if (msg.event === 'close') router.back();
  };

  // Later changes are sent as messages, so the page isn't loaded again.
  const [uri] = useState(() => `${WEB_APP_URL}${path}${path.includes('?') ? '&' : '?'}embed=1${hostParams(settings.look, profiles)}`);
  return (
    <WebView
      ref={web}
      source={{ uri }}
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
