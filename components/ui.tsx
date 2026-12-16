import { Ionicons } from '@/components/Icon';
import { usePressScale } from '@/components/anim';
import type { ComponentProps, ReactNode } from 'react';
import { Animated, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { COLORS, DIFFICULTY_COLORS } from '@/constants/options';
import type { Difficulty } from '@/lib/types';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-ink">
      {scroll ? (
        <ScrollView contentContainerClassName="mx-auto w-full max-w-3xl gap-5 px-4 pb-16 pt-4" keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View className="mx-auto w-full max-w-3xl flex-1 px-4 pt-4">{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Header({ eyebrow, title, subtitle }: { eyebrow?: string; title: string; subtitle?: string }) {
  return (
    <View className="gap-1">
      {eyebrow ? <Text className="text-xs font-bold uppercase tracking-widest text-pitch">{eyebrow}</Text> : null}
      <Text className="text-3xl font-black text-white">{title}</Text>
      {subtitle ? <Text className="text-sm leading-5 text-ink-soft">{subtitle}</Text> : null}
    </View>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View className="flex-row items-center justify-between">
      <Text className="text-base font-bold text-white">{children}</Text>
      {right}
    </View>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <View className={`rounded-2xl border border-ink-line bg-ink-card p-4 ${className}`}>{children}</View>;
}

export function Chip({
  label,
  detail,
  icon,
  selected,
  onPress,
  disabled,
  role = 'checkbox',
}: {
  label: string;
  detail?: string;
  icon?: IconName;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  role?: 'checkbox' | 'radio';
}) {
  const press = usePressScale(0.98);
  return (
    <Animated.View style={press.style}>
      <Pressable
        {...press.handlers}
        accessibilityRole={role}
        aria-checked={selected}
        aria-disabled={disabled}
        disabled={disabled}
        onPress={onPress}
        className={`flex-row items-center gap-3 rounded-xl border px-3 py-2.5 ${
          selected ? 'border-pitch bg-pitch/15' : 'border-ink-line bg-ink-card'
        } ${disabled ? 'opacity-40' : 'active:opacity-80'}`}
      >
        {icon ? <Ionicons name={icon} size={20} color={selected ? COLORS.pitch : COLORS.soft} /> : null}
        <View className="flex-1">
          <Text className={`text-sm font-semibold ${selected ? 'text-white' : 'text-slate-200'}`}>{label}</Text>
          {detail ? <Text className="text-xs text-ink-soft">{detail}</Text> : null}
        </View>
        <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={selected ? COLORS.pitch : COLORS.line} />
      </Pressable>
    </Animated.View>
  );
}

export function Pill({ label, color = COLORS.soft, icon }: { label: string; color?: string; icon?: IconName }) {
  return (
    <View
      className="flex-row items-center gap-1 self-start rounded-full px-2 py-0.5"
      style={{ backgroundColor: `${color}22`, borderColor: `${color}66`, borderWidth: 1 }}
    >
      {icon ? <Ionicons name={icon} size={11} color={color} /> : null}
      <Text className="text-[11px] font-semibold" style={{ color }}>
        {label}
      </Text>
    </View>
  );
}

export function DifficultyBadge({ level }: { level: Difficulty }) {
  return <Pill label={level} color={DIFFICULTY_COLORS[level]} icon="speedometer-outline" />;
}

export function Button({
  label,
  onPress,
  icon,
  variant = 'primary',
  disabled,
  className = '',
}: {
  label: string;
  onPress: () => void;
  icon?: IconName;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  className?: string;
}) {
  const styles = {
    primary: 'bg-pitch',
    secondary: 'bg-ink-line',
    ghost: 'border border-ink-line',
    danger: 'bg-rose/20 border border-rose',
  }[variant];
  const text = variant === 'primary' ? 'text-ink' : variant === 'danger' ? 'text-rose' : 'text-white';
  const iconColor = variant === 'primary' ? COLORS.ink : variant === 'danger' ? COLORS.rose : COLORS.white;
  const press = usePressScale();
  return (
    <View className={className}>
      <Animated.View style={press.style}>
        <Pressable
          {...press.handlers}
          accessibilityRole="button"
          disabled={disabled}
          onPress={onPress}
          className={`flex-row items-center justify-center gap-2 rounded-xl px-4 py-3.5 ${styles} ${disabled ? 'opacity-40' : 'active:opacity-80'}`}
        >
          {icon ? <Ionicons name={icon} size={18} color={iconColor} /> : null}
          <Text className={`text-base font-bold ${text}`}>{label}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

export function Stat({ label, value, icon, color = COLORS.pitch }: { label: string; value: string | number; icon: IconName; color?: string }) {
  return (
    <View className="min-w-[45%] flex-1 rounded-2xl border border-ink-line bg-ink-card p-3">
      <Ionicons name={icon} size={18} color={color} />
      <Text className="mt-1 text-2xl font-black text-white">{value}</Text>
      <Text className="text-xs text-ink-soft">{label}</Text>
    </View>
  );
}

export function ProgressBar({ value, color = COLORS.pitch }: { value: number; color?: string }) {
  return (
    <View className="h-2 overflow-hidden rounded-full bg-ink-line">
      <View style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`, backgroundColor: color, height: '100%' }} />
    </View>
  );
}

export function formatSeconds(total: number): string {
  const s = Math.max(0, Math.round(total));
  const m = Math.floor(s / 60);
  return `${m}:${`${s % 60}`.padStart(2, '0')}`;
}
