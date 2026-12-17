import { Pressable, Switch, Text, View } from 'react-native';

import { Ionicons } from '@/components/Icon';
import { COLORS } from '@/constants/options';
import { moved, toggled, type Arrangement, type Placed } from '@/lib/customize';

/** One of a few. */
export function Choice<T extends string>({ title, hint, value, options, onPick }: { title: string; hint?: string; value: string; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <View className="gap-2" accessibilityRole="radiogroup" accessibilityLabel={title}>
      <Text className="text-sm font-bold text-white">{title}</Text>
      <View className="flex-row flex-wrap gap-2">
        {options.map(([id, label]) => (
          <Pressable
            key={id}
            accessibilityRole="radio"
            aria-checked={value === id}
            onPress={() => onPick(id)}
            className={`min-w-16 flex-1 items-center justify-center rounded-xl border px-3 py-2.5 ${value === id ? 'border-pitch bg-pitch/15' : 'border-ink-line bg-ink-card'}`}
          >
            <Text className={`text-center text-sm font-semibold ${value === id ? 'text-white' : 'text-slate-200'}`}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {hint && <Text className="text-xs leading-4 text-ink-soft">{hint}</Text>}
    </View>
  );
}

export function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <View className="flex-1 gap-0.5">
        <Text className="text-sm font-bold text-white">{label}</Text>
        {hint && <Text className="text-xs leading-4 text-ink-soft">{hint}</Text>}
      </View>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} trackColor={{ true: COLORS.pitch, false: COLORS.line }} thumbColor="#FFFFFF" />
    </View>
  );
}

export function Stepper({ label, value, text, min, max, onChange }: { label: string; value: number; text: string; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="flex-1 text-sm font-bold text-white">{label}</Text>
      {([-1, 1] as const).map((by) => {
        const off = by < 0 ? value <= min : value >= max;
        const button = (
          <Pressable
            key={by}
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${by < 0 ? 'fewer' : 'more'}`}
            aria-disabled={off}
            disabled={off}
            onPress={() => onChange(value + by)}
            className={`h-10 w-10 items-center justify-center rounded-xl border border-ink-line ${off ? 'opacity-40' : 'active:opacity-70'}`}
          >
            <Ionicons name={by < 0 ? 'remove' : 'add'} size={20} color={COLORS.white} />
          </Pressable>
        );
        if (by < 0) return button;
        return (
          <View key={by} className="flex-row items-center gap-3">
            <Text className="min-w-16 text-center text-sm font-bold text-white">{text}</Text>
            {button}
          </View>
        );
      })}
    </View>
  );
}

/** Puts things in another order and hides them. */
export function Arranger<T extends string>({ list, label, locked = [], onChange }: { list: Placed<T>[]; label: (id: T) => string; locked?: T[]; onChange: (a: Arrangement) => void }) {
  return (
    <View className="gap-2">
      {list.map(({ id, shown }, i) => (
        <View key={id} className="flex-row items-center gap-1 rounded-xl border border-ink-line py-1 pl-1 pr-3">
          {([-1, 1] as const).map((by) => {
            const off = by < 0 ? i === 0 : i === list.length - 1;
            return (
              <Pressable
                key={by}
                accessibilityRole="button"
                accessibilityLabel={`Move ${label(id)} ${by < 0 ? 'up' : 'down'}`}
                aria-disabled={off}
                disabled={off}
                onPress={() => onChange(moved(list, id, by))}
                className={`h-10 w-9 items-center justify-center ${off ? 'opacity-30' : 'active:opacity-70'}`}
              >
                <Ionicons name={by < 0 ? 'chevron-up' : 'chevron-down'} size={20} color={COLORS.soft} />
              </Pressable>
            );
          })}
          <Text className={`flex-1 text-sm font-semibold ${shown ? 'text-white' : 'text-ink-soft'}`}>{label(id)}</Text>
          {locked.includes(id) ? (
            <Text className="text-xs text-ink-soft">Always shown</Text>
          ) : (
            <Switch accessibilityLabel={`Show ${label(id)}`} value={shown} onValueChange={() => onChange(toggled(list, id))} trackColor={{ true: COLORS.pitch, false: COLORS.line }} thumbColor="#FFFFFF" />
          )}
        </View>
      ))}
    </View>
  );
}
