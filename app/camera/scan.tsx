import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { LiveCamera } from '@/components/camera/LiveCamera';
import { CameraError } from '@/components/camera/parts';
import { Button } from '@/components/ui';
import { startBallScan, useBallScanWanted } from '@/hooks/useBallScan';
import { useCameraSettings } from '@/hooks/useCameraSettings';
import { BALL_SIZES } from '@/lib/ball/scan';

const leave = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

/** Scanning the ball on its own, from Settings. Afterwards the ball is drawn as it's moved, to see that it's known. */
export default function BallScanPage() {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const scanning = useBallScanWanted();
  const { ballScan } = useCameraSettings();
  return (
    <View className="flex-1 bg-black">
      <Stack.Screen options={{ title: 'Scan your ball' }} />
      <View className="flex-1">
        <LiveCamera
          kind="touches"
          setKey="scan"
          active={false}
          save={null}
          onStatus={(status, message) => {
            if (status === 'error') setError(message ?? 'The camera couldn’t start.');
            else startBallScan();
          }}
          onReps={() => {}}
          onSeen={() => {}}
          onFrame={() => {}}
          onScanDone={(done) => (done ? setSaved(true) : leave())}
        />
        {error && <View className="absolute inset-0"><CameraError message={error} onBack={leave} /></View>}
      </View>
      {!scanning && (
        <View className="gap-2 bg-ink p-3">
          {saved && ballScan && (
            <Text className="text-center text-base text-white">
              Got it: your {BALL_SIZES[ballScan.size].label.toLowerCase()}. Move it around: the white ring should follow it.
            </Text>
          )}
          <View className="flex-row gap-2">
            <Button className="flex-1" label="Scan again" icon="scan" variant="secondary" onPress={startBallScan} />
            <Button className="flex-1" label="Done" icon="checkmark" onPress={leave} />
          </View>
        </View>
      )}
    </View>
  );
}
