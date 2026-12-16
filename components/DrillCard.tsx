import { Ionicons } from '@/components/Icon';
import { Link } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { DifficultyBadge, Pill } from '@/components/ui';
import { categoryMeta, COLORS, SIZE_LABEL } from '@/constants/options';
import type { Drill } from '@/lib/types';

export function equipmentSummary(drill: Drill): string {
  const parts: string[] = [];
  if (drill.needs.ball) parts.push(drill.needsSoftBall ? 'Socks or soft ball' : drill.indoorNeedsSoftBall ? 'Ball (soft indoors)' : 'Any ball');
  if (drill.needs.markers) parts.push('Markers');
  if (drill.needs.wall) parts.push('Wall');
  return parts.length ? parts.join(' · ') : 'No equipment';
}

export function DrillCard({ drill, favorite, onToggleFavorite }: { drill: Drill; favorite: boolean; onToggleFavorite: () => void }) {
  const cat = categoryMeta(drill.category);
  return (
    <Link href={{ pathname: '/drill/[id]', params: { id: drill.id } }} asChild>
      <Pressable className="gap-2 rounded-2xl border border-ink-line bg-ink-card p-4 active:opacity-80">
        <View className="flex-row items-start gap-3">
          <View className="h-10 w-10 items-center justify-center rounded-xl" style={{ backgroundColor: `${cat.color}22` }}>
            <Ionicons name={cat.icon as never} size={20} color={cat.color} />
          </View>
          <View className="flex-1 gap-1">
            <Text className="text-base font-bold text-white">{drill.name}</Text>
            <Text className="text-xs leading-4 text-ink-soft" numberOfLines={2}>
              {drill.summary}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={favorite ? 'Remove from saved drills' : 'Save drill'}
            hitSlop={10}
            onPress={(e) => {
              e.preventDefault?.();
              e.stopPropagation?.();
              onToggleFavorite();
            }}
          >
            <Ionicons name={favorite ? 'bookmark' : 'bookmark-outline'} size={20} color={favorite ? COLORS.pitch : COLORS.soft} />
          </Pressable>
        </View>
        <View className="flex-row flex-wrap gap-1.5">
          <DifficultyBadge level={drill.difficulty} />
          <Pill label={SIZE_LABEL[drill.minSpace]} icon="resize-outline" />
          <Pill label={equipmentSummary(drill)} icon="cube-outline" />
        </View>
        <View className="flex-row items-start gap-1.5 rounded-lg bg-ink/60 p-2">
          <Ionicons name="bulb-outline" size={14} color={COLORS.amber} />
          <Text className="flex-1 text-xs leading-4 text-slate-300" numberOfLines={2}>
            {drill.substitutionTip}
          </Text>
        </View>
      </Pressable>
    </Link>
  );
}
