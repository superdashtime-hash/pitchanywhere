import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';

import { Ionicons } from '@/components/Icon';
import { Button, type IconName } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { useAppState } from '@/hooks/useAppState';
import { setVideoConsent, useVideoConsent } from '@/hooks/useVideoConsent';
import type { AgeGroup } from '@/lib/types';

const FACTS: [IconName, string, string][] = [
  ['videocam', 'What is saved', 'A video each time you train, get checked or take a test with the camera on. No sound. Anyone else in the picture is on it too, so ask them first.'],
  ['cube', 'What it’s for', 'Turning your movement into a 3D model of you and showing what to fix. 3D doesn’t work without it. Counting and live tips do.'],
  ['phone-portrait', 'Where it stays', 'Only on this device. It is never uploaded, not even when you’re signed in. People who use this device can open the app and see it.'],
  ['time', 'For how long', 'Until you delete it in My videos, one by one or all at once. Clearing this site’s data or removing the app deletes everything too.'],
];

/** Asks, in plain words, whether videos may be saved. Nothing is filmed before a yes. */
export function SaveQuestion({ age, onAnswer, onClose }: { age?: AgeGroup; onAnswer: (yes: boolean) => void; onClose: () => void }) {
  const child = age === 'u12' || age === 'teen';
  const adult = age === 'adult' || age === '35plus';
  const [agreed, setAgreed] = useState(adult);
  const answer = (yes: boolean) => {
    setVideoConsent(yes ? 'yes' : 'no', yes ? (child ? 'guardian' : 'me') : undefined);
    onAnswer(yes);
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/60">
        <Pressable accessibilityLabel="Close without answering" onPress={onClose} className="min-h-6 flex-1" />
        <View className="max-h-[92%] rounded-t-3xl border border-ink-line bg-ink">
          <ScrollView contentContainerClassName="mx-auto w-full max-w-xl gap-4 p-5">
            <Text className="text-2xl font-black text-white">Save videos of you for 3D?</Text>
            {FACTS.map(([icon, title, text]) => (
              <View key={title} className="flex-row items-start gap-3">
                <Ionicons name={icon} size={20} color={COLORS.pitch} />
                <View className="flex-1">
                  <Text className="text-sm font-bold text-white">{title}</Text>
                  <Text className="text-sm leading-5 text-slate-200">{text}</Text>
                </View>
              </View>
            ))}
            {!adult && (
              <Pressable
                accessibilityRole="checkbox"
                aria-checked={agreed}
                onPress={() => setAgreed(!agreed)}
                className={`flex-row items-center gap-3 rounded-xl border p-3 ${agreed ? 'border-pitch bg-pitch/15' : 'border-ink-line bg-ink-card'}`}
              >
                <Ionicons name={agreed ? 'checkbox' : 'square-outline'} size={24} color={agreed ? COLORS.pitch : COLORS.soft} />
                <Text className="flex-1 text-sm font-semibold text-white">{child ? 'My parent or guardian read this and said yes' : 'I’m 18 or older, or my parent or guardian read this and said yes'}</Text>
              </Pressable>
            )}
            <View className="gap-2">
              <Button label="Yes, save my videos" icon="videocam" disabled={!agreed} onPress={() => answer(true)} />
              <Button label="No, don’t save" variant="secondary" onPress={() => answer(false)} />
            </View>
            <Text className="text-center text-xs text-ink-soft">You can change your mind any time in My videos or the camera settings.</Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Put `ask` in front of anything that opens the camera. It asks the first time only and then carries on either way.
 * With `must` it also asks players who said no before, for things that can't work without a saved video.
 */
export function useSaveQuestion(age?: AgeGroup): { ask: (run: (save: boolean) => void, must?: boolean) => void; sheet: ReactNode } {
  const consent = useVideoConsent();
  const { settings, trainer } = useAppState();
  const answers = trainer.profile?.assessments;
  const [open, setOpen] = useState<{ run: (save: boolean) => void } | null>(null);
  return {
    ask: (run, must = false) => {
      if (consent?.answer === 'yes') run(true);
      else if (consent && !must) run(false);
      else setOpen({ run });
    },
    sheet: open && (
      <SaveQuestion
        age={age ?? settings.body?.age ?? answers?.[answers.length - 1]?.age}
        onClose={() => setOpen(null)}
        onAnswer={(yes) => {
          setOpen(null);
          open.run(yes);
        }}
      />
    ),
  };
}
