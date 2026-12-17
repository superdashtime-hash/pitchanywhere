import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Stepper } from '@/components/controls';
import { Ionicons } from '@/components/Icon';
import { Card, SectionTitle } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { useAppState } from '@/hooks/useAppState';
import { readGoal, weekOf } from '@/lib/customize';
import { localDate } from '@/lib/progress';

/** How many days a week this player wants to train. */
export function useWeeklyGoal(): number {
  const { settings, trainer } = useAppState();
  const answers = trainer.profile?.assessments;
  return readGoal(settings.weeklyGoal ?? answers?.[answers.length - 1]?.daysPerWeek);
}

export function GoalStepper() {
  const { setSettings } = useAppState();
  const goal = useWeeklyGoal();
  return <Stepper label="Training days a week" value={goal} text={`${goal} ${goal === 1 ? 'day' : 'days'}`} min={1} max={7} onChange={(weeklyGoal) => setSettings({ weeklyGoal })} />;
}

export function WeekCard() {
  const { progress, ready } = useAppState();
  const goal = useWeeklyGoal();
  const [edit, setEdit] = useState(false);
  // The prebuilt page doesn't know what day it is.
  const week = ready ? weekOf(progress.sessions, localDate()) : [];
  const done = week.filter((d) => d.trained).length;
  const left = goal - done;
  return (
    <Card className="gap-3">
      <SectionTitle
        right={
          <Pressable accessibilityRole="button" onPress={() => setEdit(!edit)} hitSlop={8}>
            <Text className="text-xs font-semibold text-pitch">{edit ? 'Done' : 'Change goal'}</Text>
          </Pressable>
        }
      >
        This week
      </SectionTitle>
      <View className="min-h-[52px] flex-row justify-between">
        {week.map((d, i) => (
          <View key={d.date} accessible accessibilityLabel={`${d.date}: ${d.trained ? 'trained' : 'no training'}`} className="items-center gap-1">
            <View className={`h-9 w-9 items-center justify-center rounded-full border-2 ${d.trained ? 'border-pitch bg-pitch' : d.today ? 'border-pitch' : 'border-ink-line'}`}>
              {d.trained && <Ionicons name="checkmark" size={18} color={COLORS.ink} />}
            </View>
            <Text className={`text-[11px] font-semibold ${d.today ? 'text-white' : 'text-ink-soft'}`}>{'MTWTFSS'[i]}</Text>
          </View>
        ))}
      </View>
      <Text className="text-sm text-slate-200">{left <= 0 ? `Goal reached: ${done} of ${goal} days. 🎉` : `${done} of ${goal} days. ${left} more to reach your goal.`}</Text>
      {edit && <GoalStepper />}
    </Card>
  );
}
