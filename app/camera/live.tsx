import { Redirect, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';

import { LiveCamera } from '@/components/camera/LiveCamera';
import type { LiveCameraMessage, LiveCameraProps } from '@/components/camera/types';

type Target = Pick<LiveCameraProps, 'kind' | 'setKey' | 'active'>;
type Body<T> = T extends unknown ? Omit<T, 'type'> : never;

function post(msg: Body<LiveCameraMessage>) {
  (window as unknown as { ReactNativeWebView?: { postMessage: (s: string) => void } }).ReactNativeWebView?.postMessage(JSON.stringify({ type: 'pitchanywhere-live', ...msg }));
}

/** Only the camera picture, for the Android app's WebView (see components/camera/LiveCamera.tsx). */
export default function EmbeddedCamera() {
  const [embedded, setEmbedded] = useState<boolean | null>(null);
  const [target, setTarget] = useState<Target>({ kind: 'movement', setKey: '', active: false });

  useEffect(() => {
    const yes = Platform.OS === 'web' && new URLSearchParams(window.location.search).get('embed') === '1';
    setEmbedded(yes);
    if (!yes) return;
    (window as unknown as { __pitchCam?: (t: Target) => void }).__pitchCam = setTarget;
    post({ event: 'mounted' });
  }, []);

  if (embedded === false) return <Redirect href="/train" />;
  return (
    <View className="flex-1 bg-black">
      <Stack.Screen options={{ title: 'Camera', headerShown: false }} />
      {embedded && (
        <LiveCamera
          {...target}
          onStatus={(status, message) => post({ event: 'status', status, message })}
          onReps={(count) => post({ event: 'reps', count })}
          onSeen={(seen) => post({ event: 'seen', seen })}
          onBall={(ball) => post({ event: 'ball', ball })}
          onFrame={(frame, summary, setKey) => post({ event: 'frame', frame, summary, setKey })}
        />
      )}
    </View>
  );
}
