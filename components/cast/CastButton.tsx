import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';

import { Ionicons } from '@/components/Icon';
import { Button, Card } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { useAppState } from '@/hooks/useAppState';
import { useAuth } from '@/hooks/useAuth';
import { useCast } from '@/hooks/useCast';
import { cleanCode, CODE_LENGTH, isCode, prettyCode } from '@/lib/cast/code';
import { canCast, canOpenWindow } from '@/lib/cast/screens';
import { TV_ADDRESS } from '@/lib/cast/url';

/** Round button that opens the list of ways to show the workout on a TV. */
export function CastButton() {
  const { target } = useCast();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={target ? 'Showing on a TV. Change or stop' : 'Show on a TV'}
        onPress={() => setOpen(true)}
        className={`rounded-full border p-2 ${target ? 'border-pitch bg-pitch/15' : 'border-ink-line'}`}
      >
        <Ionicons name={target ? 'tv' : 'tv-outline'} size={18} color={target ? COLORS.pitch : COLORS.soft} />
      </Pressable>
      {open && <CastSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function CastSheet({ onClose }: { onClose: () => void }) {
  const { target, error, lastCode, toScreen, toWindow, toCode, stop } = useCast();
  const { user, configured } = useAuth();
  const { settings, setSettings } = useAppState();
  const [typed, setTyped] = useState(lastCode);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => setTyped((t) => t || lastCode), [lastCode]);

  const attempt = async (connect: () => Promise<void> | void) => {
    setProblem('');
    setBusy(true);
    try {
      await connect();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'That didn’t work. Try again.');
    }
    setBusy(false);
  };
  const code = cleanCode(typed);
  const sendCode = () => {
    if (isCode(code)) void attempt(() => toCode(code));
    else setProblem('That code isn’t right. Check the letters on your TV.');
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/60">
        <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1" />
        <View className="max-h-[85%] rounded-t-3xl border border-ink-line bg-ink">
          <ScrollView contentContainerClassName="mx-auto w-full max-w-xl gap-4 p-5" keyboardShouldPersistTaps="handled">
            <View className="flex-row items-center justify-between">
              <Text className="text-xl font-black text-white">Show on a TV</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} className="p-1">
                <Ionicons name="close" size={24} color={COLORS.soft} />
              </Pressable>
            </View>

            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-1">
                <Text className="text-sm font-bold text-white">Show my camera on the TV</Text>
                <Text className="text-xs leading-4 text-ink-soft">The picture goes straight from your phone to the TV, normally over your own Wi-Fi. It’s never saved.</Text>
              </View>
              <Switch
                accessibilityLabel="Show my camera on the TV"
                value={settings.tvCamera}
                onValueChange={(tvCamera) => setSettings({ tvCamera })}
                trackColor={{ true: COLORS.pitch, false: COLORS.line }}
                thumbColor={COLORS.white}
              />
            </View>
            {settings.tvCamera && configured && (
              <View className="flex-row items-center justify-between gap-3">
                <View className="flex-1">
                  <Text className="text-sm font-bold text-white">Use the internet if the TV can’t be reached</Text>
                  <Text className="text-xs leading-4 text-ink-soft">
                    For a TV code on an Xbox or another network. Pictures are encrypted on your phone for that TV, replaced about every second, and deleted when you stop. Choppier, a little behind, and up to about 2 hours a day.
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Use the internet if the TV can’t be reached"
                  value={settings.tvRelay}
                  onValueChange={(tvRelay) => setSettings({ tvRelay })}
                  trackColor={{ true: COLORS.pitch, false: COLORS.line }}
                  thumbColor={COLORS.white}
                />
              </View>
            )}

            {target ? (
              <Card className="gap-3 border-pitch">
                <Text className="text-base font-bold text-white">
                  {target.via === 'code' ? `Sending to TV ${prettyCode(target.code)}` : target.via === 'window' ? 'Showing in the TV window' : 'Showing on your TV'}
                </Text>
                <Text className="text-sm leading-5 text-slate-200">
                  {target.via === 'window'
                    ? 'Drag the window to your other screen and make it full screen.'
                    : target.via === 'code'
                      ? 'Start a workout and it appears on the TV. If the TV still shows its code, check that the codes match. No camera picture after 20 seconds? Turn on “Use the internet” above.'
                      : 'Start a workout and it appears on the TV.'}
                </Text>
                {error && <Text className="text-sm text-amber">{error}</Text>}
                <Button label="Stop showing" icon="stop" variant="danger" onPress={stop} />
              </Card>
            ) : (
              <>
                <Text className="text-sm leading-5 text-ink-soft">
                  Your phone stays the remote and the camera. The TV shows you training, with the timer, cues and live count.
                </Text>
                {canCast() && (
                  <Card className="gap-3">
                    <Text className="text-base font-bold text-white">Chromecast or plugged-in screen</Text>
                    <Button label="Find screens" icon="tv" disabled={busy} onPress={() => void attempt(toScreen)} />
                  </Card>
                )}
                {configured && (
                  <Card className="gap-3">
                    <Text className="text-base font-bold text-white">Any TV or device with a web browser</Text>
                    <Text className="text-sm leading-5 text-slate-200">
                      1. On the TV, open <Text className="font-bold text-pitch">{TV_ADDRESS}</Text>
                    </Text>
                    <Text className="text-sm leading-5 text-slate-200">2. Enter the code it shows.</Text>
                    {user ? (
                      <>
                        <TextInput
                          accessibilityLabel="TV code"
                          value={code.length > 4 ? prettyCode(code) : code}
                          onChangeText={setTyped}
                          onSubmitEditing={sendCode}
                          placeholder="ABCD 2345"
                          placeholderTextColor={COLORS.soft}
                          autoCapitalize="characters"
                          autoCorrect={false}
                          autoComplete="off"
                          className="rounded-xl border border-ink-line bg-ink px-4 py-3 text-center text-2xl font-black text-white"
                        />
                        <Button label={busy ? 'Connecting…' : 'Connect'} icon="link" disabled={busy || code.length < CODE_LENGTH} onPress={sendCode} />
                      </>
                    ) : (
                      <>
                        <Text className="text-sm text-amber">This one needs an account, so nobody else can take over your TV.</Text>
                        <Button
                          label="Sign in"
                          icon="person-circle-outline"
                          variant="secondary"
                          onPress={() => {
                            onClose();
                            router.push('/account');
                          }}
                        />
                      </>
                    )}
                  </Card>
                )}
                {canOpenWindow() && (
                  <Card className="gap-3">
                    <Text className="text-base font-bold text-white">Second screen on this computer</Text>
                    <Button label="Open the TV window" icon="open-outline" variant="secondary" disabled={busy} onPress={() => void attempt(toWindow)} />
                  </Card>
                )}
                {problem ? (
                  <Text accessibilityRole="alert" className="text-sm font-semibold text-amber">
                    {problem}
                  </Text>
                ) : null}
                <Text className="text-xs leading-4 text-ink-soft">
                  To mirror your whole phone screen instead, use the phone’s own button: AirPlay on iPhone, Cast or Smart View on Android.
                </Text>
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
