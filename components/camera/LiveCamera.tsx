import { useEffect, useRef, useState } from 'react';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { COLORS } from '@/constants/options';
import { useAppState } from '@/hooks/useAppState';
import { cameraOpened, endBallScan, useBallScanWanted } from '@/hooks/useBallScan';
import { setCameraSettings, useCameraSettings } from '@/hooks/useCameraSettings';
import { readCameraSettings } from '@/lib/pose/cameraOptions';
import { WEB_APP_URL } from '@/lib/cast/url';
import { hostParams } from '@/lib/host';
import { playerHeight } from '@/lib/pose/player';

import type { LiveCameraMessage, LiveCameraProps } from './types';
import { useCameraPermission } from './useCameraPermission';

/** Native: the website's camera page (app/camera/live.tsx) in a WebView. It is told what to watch for and posts back what it sees. */
export function LiveCamera(props: LiveCameraProps) {
  const permission = useCameraPermission();
  const web = useRef<WebView<unknown>>(null);
  const latest = useRef(props);
  latest.current = props;
  const { kind, setKey, active, tv } = props;
  const save = JSON.stringify(props.save);
  const camera = useCameraSettings();
  const { settings, profiles } = useAppState();
  const options = useRef(camera);
  options.current = camera;

  const send = () => {
    const p = latest.current;
    web.current?.injectJavaScript(`window.__pitchCam && window.__pitchCam(${JSON.stringify({ kind: p.kind, setKey: p.setKey, active: p.active, save: p.save, tv: Boolean(p.tv), relay: Boolean(p.tv?.relay), video: Boolean(p.tv?.video), camera: options.current, height: playerHeight() })}); true;`);
  };
  useEffect(send, [kind, setKey, active, tv, camera, save]);
  // The picture is in the WebView but the link to the TV is out here, so pass its messages on.
  useEffect(() => tv?.listen((signal) => web.current?.injectJavaScript(`window.__pitchTv && window.__pitchTv(${JSON.stringify(signal)}); true;`)), [tv]);
  const scanning = useBallScanWanted();
  useEffect(() => {
    web.current?.injectJavaScript(`window.__pitchScan && window.__pitchScan(${scanning}); true;`);
  }, [scanning]);
  useEffect(() => (permission === 'granted' ? cameraOpened() : undefined), [permission]);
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
    if ((msg as { type: string }).type === 'pitchanywhere-camera') {
      // A ball scan made on the page.
      setCameraSettings(readCameraSettings((msg as unknown as { settings: unknown }).settings));
      return;
    }
    if (msg.type !== 'pitchanywhere-live') return;
    const p = latest.current;
    if (msg.event === 'mounted') send();
    else if (msg.event === 'status') p.onStatus(msg.status, msg.message);
    else if (msg.event === 'reps') p.onReps(msg.count);
    else if (msg.event === 'seen') p.onSeen(msg.seen);
    else if (msg.event === 'ball') p.onBall?.(msg.ball);
    else if (msg.event === 'scanned') {
      endBallScan();
      p.onScanDone?.(msg.saved);
    }
    else if (msg.event === 'signal') void Promise.resolve(p.tv?.send(msg.signal)).catch(() => {});
    else if (msg.event === 'frame') p.onFrame(msg.frame, msg.summary, msg.setKey);
  };

  // Only for opening; later changes are sent as messages, so the page isn't loaded again.
  const [first] = useState(() => `${encodeURIComponent(JSON.stringify(camera))}${hostParams(settings.look, profiles)}`);
  if (permission !== 'granted') return null;
  return (
    <WebView
      ref={web}
      source={{ uri: `${WEB_APP_URL}/camera/live?embed=1&camera=${first}` }}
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
