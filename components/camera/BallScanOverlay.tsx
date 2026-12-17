import { useEffect, useState, type RefObject } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Button } from '@/components/ui';
import { endBallScan, useBallScanWanted } from '@/hooks/useBallScan';
import { setCameraSettings } from '@/hooks/useCameraSettings';
import { BALL_SIZES, finishScan, SCAN_CIRCLE, SCAN_SHOTS, scanShot, type BallSize, type ScanShot } from '@/lib/ball/scan';

/** Height the ball is looked at in, the same the finder uses. */
const SMALL = 240;

/**
 * Over a camera picture, web only: scanning the player's ball. They hold it in the circle a few times, turning it in
 * between, then say what size it is. `fit` and `aspect` are how the picture is shown, so the circle lands on it.
 */
export function BallScanOverlay({ video, fit, aspect, onDone }: { video: RefObject<HTMLVideoElement | null>; fit: 'cover' | 'contain'; aspect: number; onDone?: (saved: boolean) => void }) {
  const wanted = useBallScanWanted();
  const [shots, setShots] = useState<ScanShot[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [box, setBox] = useState({ w: 1, h: 1 });

  useEffect(() => {
    setShots([]);
    setProblem(null);
  }, [wanted]);
  if (!wanted) return null;

  const close = (saved: boolean) => {
    endBallScan();
    onDone?.(saved);
  };
  const look = () => {
    const v = video.current;
    if (!v?.videoWidth) return setProblem('The camera isn’t ready yet.');
    const c = document.createElement('canvas');
    c.height = SMALL;
    c.width = Math.round((SMALL * v.videoWidth) / v.videoHeight);
    const pen = c.getContext('2d', { willReadFrequently: true });
    if (!pen) return setProblem('This browser can’t read the camera picture.');
    pen.drawImage(v, 0, 0, c.width, c.height);
    const got = scanShot(pen.getImageData(0, 0, c.width, c.height));
    if (!got.ok) return setProblem(got.reason);
    setProblem(null);
    setShots([...shots, got.shot]);
  };
  const pick = (size: BallSize) => {
    const done = finishScan(shots, size, Date.now());
    if (!done.ok) {
      setShots([]);
      setProblem(done.reason);
      return;
    }
    setCameraSettings({ ballScan: done.scan });
    close(true);
  };

  // The picture's height on screen, to draw the circle the right size.
  const shown = fit === 'cover' ? Math.max(box.h, box.w / aspect) : Math.min(box.h, box.w / aspect);
  const d = 2 * SCAN_CIRCLE * shown;
  const sizing = shots.length >= SCAN_SHOTS;
  return (
    <View className="absolute inset-0" onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: Math.max(1, e.nativeEvent.layout.height) })}>
      {!sizing && (
        <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
          <View style={{ width: d, height: d, borderRadius: d / 2, borderWidth: 4, borderColor: '#facc15', borderStyle: 'dashed' }} />
        </View>
      )}
      <View className="absolute inset-x-3 top-3 items-center gap-2 rounded-2xl bg-ink/85 p-4">
        <Text className="text-xl font-black text-white">{sizing ? 'What ball is it?' : `Scan your ball · ${shots.length + 1} of ${SCAN_SHOTS}`}</Text>
        <Text className="text-center text-base text-slate-200">
          {sizing
            ? 'Its real size tells how far away it is.'
            : shots.length === 0
              ? 'Hold your ball up so it fills the yellow circle, then tap Scan.'
              : 'Turn the ball a little so another side faces the camera, then tap Scan.'}
        </Text>
        {problem && (
          <Text accessibilityRole="alert" className="text-center text-base font-bold text-amber">
            {problem}
          </Text>
        )}
      </View>
      <View className="absolute inset-x-3 bottom-3 mx-auto w-full max-w-xl gap-2 self-center">
        {sizing ? (
          <View className="flex-row flex-wrap gap-2">
            {(Object.keys(BALL_SIZES) as BallSize[]).map((k) => (
              <Pressable key={k} accessibilityRole="button" onPress={() => pick(k)} className="min-w-[30%] flex-1 items-center rounded-xl bg-ink/90 px-3 py-3 active:opacity-80">
                <Text className="text-base font-black text-white">{BALL_SIZES[k].label}</Text>
                {BALL_SIZES[k].note ? <Text className="text-xs text-ink-soft">{BALL_SIZES[k].note}</Text> : null}
              </Pressable>
            ))}
          </View>
        ) : (
          <Button label="Scan" icon="scan" onPress={look} />
        )}
        <Button label="Cancel" variant="secondary" onPress={() => close(false)} />
      </View>
    </View>
  );
}
