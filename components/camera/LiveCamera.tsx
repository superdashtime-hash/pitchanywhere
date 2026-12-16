import { useEffect, useRef } from 'react';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { WEB_APP_URL } from '@/lib/cast/url';

import { COLORS } from '@/constants/options';

import type { LiveCameraMessage, LiveCameraProps } from './types';
import { useCameraPermission } from './useCameraPermission';

/** Native: the website's camera page (app/camera/live.tsx) in a WebView. It is told what to watch for and posts back what it sees. */
export function LiveCamera(props: LiveCameraProps) {
  const permission = useCameraPermission();
  const web = useRef<WebView<unknown>>(null);
  const latest = useRef(props);
  latest.current = props;
  const { kind, setKey, active } = props;

  const send = () => {
    const p = latest.current;
    web.current?.injectJavaScript(`window.__pitchCam && window.__pitchCam(${JSON.stringify({ kind: p.kind, setKey: p.setKey, active: p.active })}); true;`);
  };
  useEffect(send, [kind, setKey, active]);
  useEffect(() => {
    if (permission === 'denied') latest.current.onStatus('error', 'Camera permission is off. Turn it on in Android Settings → Apps → PitchAnywhere → Permissions.');
  }, [permission]);

  const onMessage = (e: WebViewMessageEvent) => {
    let msg: LiveCameraMessage;
    try {
      msg = JSON.parse(e.nativeEvent.data) as LiveCameraMessage;
    } catch {
      return; // Unrelated message.
    }
    if (msg.type !== 'pitchanywhere-live') return;
    const p = latest.current;
    if (msg.event === 'mounted') send();
    else if (msg.event === 'status') p.onStatus(msg.status, msg.message);
    else if (msg.event === 'reps') p.onReps(msg.count);
    else if (msg.event === 'seen') p.onSeen(msg.seen);
    else if (msg.event === 'ball') p.onBall?.(msg.ball);
    else if (msg.event === 'frame') p.onFrame(msg.frame, msg.summary, msg.setKey);
  };

  if (permission !== 'granted') return null;
  return (
    <WebView
      ref={web}
      source={{ uri: `${WEB_APP_URL}/camera/live?embed=1` }}
      onMessage={onMessage}
      onError={() => latest.current.onStatus('error', 'The camera coach couldn’t load. Check your internet connection.')}
      javaScriptEnabled
      domStorageEnabled
      mediaPlaybackRequiresUserAction={false}
      allowsInlineMediaPlayback
      mediaCapturePermissionGrantType="grant"
      style={{ flex: 1, backgroundColor: COLORS.ink }}
    />
  );
}
