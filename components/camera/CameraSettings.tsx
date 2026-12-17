import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';

import { Choice, Toggle } from '@/components/controls';
import { Ionicons } from '@/components/Icon';
import { Button } from '@/components/ui';
import { useSaveQuestion } from '@/components/video/SaveQuestion';
import { COLORS } from '@/constants/options';
import { useAppState } from '@/hooks/useAppState';
import { cameraIsOpen, startBallScan } from '@/hooks/useBallScan';
import { cameraCan, setCameraSettings, useCameraSettings } from '@/hooks/useCameraSettings';
import { useCast } from '@/hooks/useCast';
import { setVideoConsent, useVideoConsent } from '@/hooks/useVideoConsent';
import { isFirebaseConfigured } from '@/lib/firebase';
import { BALL_SIZES } from '@/lib/ball/scan';
import { CAMERA_DEFAULTS } from '@/lib/pose/cameraOptions';

/** Round button over the camera picture. `onOpen` should pause, `onClose` carry on. */
export function CameraSettingsButton({ onOpen, onClose }: { onOpen: () => void; onClose: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View pointerEvents="box-none" className="absolute inset-x-3 bottom-3 items-end gap-2">
      <RelayQuestion />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Camera settings"
        onPress={() => {
          onOpen();
          setOpen(true);
        }}
        className="h-12 w-12 items-center justify-center rounded-full bg-ink/80 active:opacity-80"
      >
        <Ionicons name="settings-outline" size={22} color={COLORS.white} />
      </Pressable>
      {open && (
        <CameraSettingsSheet
          inCamera
          onScan={
            cameraIsOpen()
              ? () => {
                  // The camera screen pauses itself while the ball is scanned.
                  setOpen(false);
                  onClose();
                  startBallScan();
                }
              : undefined
          }
          onClose={() => {
            setOpen(false);
            onClose();
          }}
        />
      )}
    </View>
  );
}

/** The TV can't be reached directly and the player hasn't said whether pictures may go over the internet. */
function RelayQuestion() {
  const { relayWanted, notNow } = useCast();
  const { setSettings } = useAppState();
  if (!relayWanted) return null;
  return (
    <View accessibilityRole="alert" className="w-full max-w-xl gap-3 self-center rounded-2xl border border-amber bg-ink p-4">
      <Text className="text-base font-bold text-white">Your TV can’t get the camera picture directly</Text>
      <Text className="text-sm leading-5 text-slate-200">Send it over the internet instead? Pictures are encrypted on your phone for this TV and deleted when you stop.</Text>
      <View className="flex-row gap-2">
        <Button className="flex-1" label="Not now" variant="secondary" onPress={notNow} />
        <Button className="flex-1" label="Send it" icon="tv" onPress={() => setSettings({ tvRelay: true })} />
      </View>
    </View>
  );
}

/** Covers only the lower part, so the player sees the picture change. */
export function CameraSettingsSheet({ onClose, onScan, inCamera = false }: { onClose: () => void; onScan?: () => void; inCamera?: boolean }) {
  const s = useCameraSettings();
  const { settings, setSettings } = useAppState();
  const saves = useVideoConsent()?.answer === 'yes';
  const { ask, sheet } = useSaveQuestion();
  const [devices, setDevices] = useState<{ id: string; label: string }[]>([]);
  const web = Platform.OS === 'web';
  const computer = web && typeof window !== 'undefined' && Boolean(window.matchMedia?.('(hover: hover) and (pointer: fine)').matches);

  useEffect(() => {
    if (!web) return;
    // Browsers only give names once the camera has been allowed.
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((all) => setDevices(all.filter((d) => d.kind === 'videoinput' && d.deviceId && d.label).map((d) => ({ id: d.deviceId, label: d.label }))))
      .catch(() => {});
  }, [web]);

  const exact = devices.length > (computer ? 1 : 2);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/20">
        <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1" />
        <View className="max-h-[65%] rounded-t-3xl border border-ink-line bg-ink">
          <ScrollView contentContainerClassName="mx-auto w-full max-w-xl gap-4 p-5">
            <View className="flex-row items-center justify-between">
              <Text className="text-xl font-black text-white">Camera settings</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} className="p-1">
                <Ionicons name="close" size={24} color={COLORS.soft} />
              </Pressable>
            </View>

            {!computer && (
              <Choice
                title="Camera"
                value={s.deviceId ? '' : s.facing}
                options={[
                  ['user', 'Front'],
                  ['environment', 'Back'],
                ]}
                onPick={(facing) => setCameraSettings({ facing, deviceId: '' })}
              />
            )}
            {exact && (
              <Choice
                title={computer ? 'Camera' : 'Or one exact lens'}
                value={s.deviceId}
                options={[...(computer ? [['', 'Automatic'] as [string, string]] : []), ...devices.map((d): [string, string] => [d.id, d.label])]}
                onPick={(deviceId) => setCameraSettings({ deviceId })}
              />
            )}
            {cameraCan.zoom !== false && (
              <Choice
                title="Zoom"
                hint={cameraCan.zoom ? 'Widest fits you in from closer up.' : 'Widest fits you in from closer up. Only works on cameras that can zoom.'}
                value={s.zoom}
                options={[
                  ['wide', 'Widest'],
                  ['normal', 'Normal'],
                  ['close', 'Closer'],
                ]}
                onPick={(zoom) => setCameraSettings({ zoom })}
              />
            )}
            <Choice
              title="Picture"
              hint="Sharper helps when you stand far away. If tracking gets jerky, go back to Smooth."
              value={s.quality}
              options={[
                ['fast', 'Smooth'],
                ['sharp', 'Sharper'],
              ]}
              onPick={(quality) => setCameraSettings({ quality })}
            />
            <Toggle label="Mirror the picture" value={s.mirror} onChange={(mirror) => setCameraSettings({ mirror })} />
            <View className="gap-2 rounded-2xl border border-ink-line p-3">
              <Text className="text-base font-bold text-white">Your ball</Text>
              <Text className="text-sm leading-5 text-slate-200">
                {s.ballScan
                  ? `Scanned: ${BALL_SIZES[s.ballScan.size].label.toLowerCase()}. The camera knows it from the first moment, also lying still, and its size tells how far away it is.`
                  : 'Scan your ball so the camera knows its colours and size. It finds it sooner, loses it less, and the 3D model shows it at the right distance.'}
              </Text>
              {onScan || !inCamera ? (
                <View className="flex-row gap-2">
                  <Button
                    className="flex-1"
                    label={s.ballScan ? 'Scan again' : 'Scan your ball'}
                    icon="scan"
                    onPress={() => {
                      if (onScan) return onScan();
                      onClose();
                      router.push('/camera/scan');
                    }}
                  />
                  {s.ballScan && <Button label="Forget" variant="secondary" onPress={() => setCameraSettings({ ballScan: null })} />}
                </View>
              ) : (
                <Text className="text-xs text-ink-soft">You can scan it in Settings → Camera, or from a ball drill.</Text>
              )}
            </View>
            <Toggle label="Draw my skeleton" value={s.skeleton} onChange={(skeleton) => setCameraSettings({ skeleton })} />
            <Toggle label="Draw the ball and its trail" value={s.ball} onChange={(ball) => setCameraSettings({ ball })} />
            <Toggle label="Show my camera on the TV" value={settings.tvCamera} onChange={(tvCamera) => setSettings({ tvCamera })} />
            {settings.tvCamera && isFirebaseConfigured && (
              <View className="gap-1">
                <Toggle label="Use the internet if the TV can’t be reached" value={settings.tvRelay} onChange={(tvRelay) => setSettings({ tvRelay })} />
                <Text className="text-xs leading-4 text-ink-soft">For a TV code on an Xbox or another network. Pictures are encrypted on your phone for that TV and deleted when you stop.</Text>
              </View>
            )}
            <View className="gap-1">
              <Toggle label="Save videos for 3D" value={saves} onChange={(on) => (on ? ask(() => {}, true) : setVideoConsent('no'))} />
              <Text className="text-xs leading-4 text-ink-soft">On this device only, until you delete them in My videos and 3D.</Text>
            </View>
            {sheet}
            <Text className="text-xs leading-4 text-ink-soft">Counting and coaching work the same with the drawings off.</Text>
            <Button label="Done" onPress={onClose} />
            <Button label="Reset camera settings" variant="ghost" onPress={() => setCameraSettings({ ...CAMERA_DEFAULTS, ballScan: s.ballScan })} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
