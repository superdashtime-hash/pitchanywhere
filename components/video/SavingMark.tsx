import { Text, View } from 'react-native';

export interface SavingState {
  saving: boolean;
  problem: string | null;
}

/** On the camera picture: shows that this is being saved, or why it isn't. */
export function SavingMark({ saving, problem }: SavingState) {
  if (!saving && !problem) return null;
  return (
    <View pointerEvents="none" accessibilityRole="alert" className="absolute bottom-3 left-3 max-w-[70%] flex-row items-center gap-2 rounded-xl bg-ink/80 px-3 py-2">
      <View className={`h-3 w-3 rounded-full ${problem ? 'bg-amber' : 'bg-rose'}`} />
      <Text className="shrink text-xs font-bold text-white">{problem ?? 'Saving video'}</Text>
    </View>
  );
}
