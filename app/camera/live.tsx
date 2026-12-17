import { Redirect, Stack } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';

import { LiveCamera } from '@/components/camera/LiveCamera';
import { endBallScan, startBallScan } from '@/hooks/useBallScan';
import type { LiveCameraMessage, LiveCameraProps } from '@/components/camera/types';
import { applyCameraSettings } from '@/hooks/useCameraSettings';
import { useNight } from '@/hooks/useLook';
import { readSignal, type CameraLink } from '@/lib/cast/camera';
import { readCameraSettings, type CameraSettings } from '@/lib/pose/cameraOptions';
import { setPlayerHeight } from '@/lib/pose/player';

type Target = Pick<LiveCameraProps, 'kind' | 'setKey' | 'active' | 'save'> & { tv: boolean; relay?: boolean; video?: boolean; camera?: CameraSettings; height?: number };
type Body<T> = T extends unknown ? Omit<T, 'type'> : never;

function post(msg: Body<LiveCameraMessage>) {
  (window as unknown as { ReactNativeWebView?: { postMessage: (s: string) => void } }).ReactNativeWebView?.postMessage(JSON.stringify({ type: 'pitchanywhere-live', ...msg }));
}

/** Only the camera picture, for the Android app's WebView (see components/camera/LiveCamera.tsx). */
export default function EmbeddedCamera() {
  useNight();
  const [embedded, setEmbedded] = useState<boolean | null>(null);
  const [target, setTarget] = useState<Target>({ kind: 'movement', setKey: '', active: false, save: null, tv: false });

  useEffect(() => {
    const yes = Platform.OS === 'web' && new URLSearchParams(window.location.search).get('embed') === '1';
    setEmbedded(yes);
    if (!yes) return;
    (window as unknown as { __pitchCam?: (t: Target) => void }).__pitchCam = ({ camera, height, ...t }) => {
      setPlayerHeight(height);
      if (camera) applyCameraSettings(readCameraSettings(camera));
      setTarget(t);
    };
    (window as unknown as { __pitchScan?: (on: boolean) => void }).__pitchScan = (on) => (on ? startBallScan() : endBallScan());
    post({ event: 'mounted' });
  }, []);

  // The app around this page talks to the TV; see LiveCamera.tsx.
  const tv = useMemo<CameraLink | null>(
    () =>
      target.tv
        ? {
            relay: target.relay,
            video: target.video,
            send: async (signal) => post({ event: 'signal', signal }),
            listen(onSignal) {
              const page = window as unknown as { __pitchTv?: (s: unknown) => void };
              page.__pitchTv = (raw) => {
                const s = readSignal(raw);
                if (s) onSignal(s);
              };
              return () => {
                page.__pitchTv = undefined;
              };
            },
          }
        : null,
    [target.tv, target.relay, target.video],
  );

  if (embedded === false) return <Redirect href="/train" />;
  return (
    <View className="flex-1 bg-black">
      <Stack.Screen options={{ title: 'Camera', headerShown: false }} />
      {embedded && (
        <LiveCamera
          kind={target.kind}
          setKey={target.setKey}
          active={target.active}
          save={target.save ?? null}
          tv={tv}
          onStatus={(status, message) => post({ event: 'status', status, message })}
          onReps={(count) => post({ event: 'reps', count })}
          onSeen={(seen) => post({ event: 'seen', seen })}
          onBall={(ball) => post({ event: 'ball', ball })}
          onScanDone={(saved) => post({ event: 'scanned', saved })}
          onFrame={(frame, summary, setKey) => post({ event: 'frame', frame, summary, setKey })}
        />
      )}
    </View>
  );
}
