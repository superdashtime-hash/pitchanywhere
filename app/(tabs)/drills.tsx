import { Ionicons } from '@/components/Icon';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { TabHeader } from '@/components/AccountButton';
import { DrillCard } from '@/components/DrillCard';
import { Screen } from '@/components/ui';
import { CATEGORIES, COLORS, SKILLS } from '@/constants/options';
import { DRILLS } from '@/data/drills';
import { useAppState } from '@/hooks/useAppState';
import { drillFits } from '@/lib/sessionGenerator';
import type { CategoryId, SkillId } from '@/lib/types';

export default function DrillLibrary() {
  const { progress, toggleFavorite, setup } = useAppState();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryId | 'all'>('all');
  const [skill, setSkill] = useState<SkillId | null>(null);
  const [savedOnly, setSavedOnly] = useState(false);
  const [fitsOnly, setFitsOnly] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DRILLS.filter(
      (d) =>
        (category === 'all' || d.category === category) &&
        (!skill || d.skills.includes(skill)) &&
        (!savedOnly || progress.favorites.includes(d.id)) &&
        (!fitsOnly || drillFits(d, setup.space, setup.equipment)) &&
        (!q || `${d.name} ${d.summary} ${d.substitutionTip} ${d.skills.join(' ')}`.toLowerCase().includes(q)),
    );
  }, [query, category, skill, savedOnly, fitsOnly, progress.favorites, setup]);

  return (
    <Screen>
      <TabHeader eyebrow="Drill library" title={`${DRILLS.length} drills, zero excuses`} subtitle="Every drill comes with a makeshift-equipment swap, coaching cues and an animated diagram." />

      <View className="flex-row items-center gap-2 rounded-xl border border-ink-line bg-ink-card px-3">
        <Ionicons name="search" size={16} color={COLORS.soft} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search drills, e.g. socks, wall, slalom"
          placeholderTextColor={COLORS.soft}
          className="flex-1 py-3 text-sm text-white"
          accessibilityLabel="Search drills"
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={COLORS.soft} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
        <FilterChip role="radio" label="All" on={category === 'all'} onPress={() => setCategory('all')} />
        {CATEGORIES.map((c) => (
          <FilterChip role="radio" key={c.id} label={c.short} color={c.color} on={category === c.id} onPress={() => setCategory(c.id)} />
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
        <Text className="self-center text-xs font-semibold text-ink-soft">Skill:</Text>
        {SKILLS.map((sk) => (
          <FilterChip key={sk.id} label={sk.label} color={COLORS.sky} on={skill === sk.id} onPress={() => setSkill(skill === sk.id ? null : sk.id)} />
        ))}
      </ScrollView>
      <View className="flex-row flex-wrap gap-2">
        <FilterChip label="Saved" icon="bookmark" on={savedOnly} onPress={() => setSavedOnly((v) => !v)} />
        <FilterChip label="Fits my Quick Setup" icon="funnel" on={fitsOnly} onPress={() => setFitsOnly((v) => !v)} />
      </View>

      {CATEGORIES.filter((c) => category === 'all' || c.id === category).map((c) => {
        const list = filtered.filter((d) => d.category === c.id);
        if (!list.length) return null;
        return (
          <View key={c.id} className="gap-2">
            <View className="flex-row items-center gap-2">
              <View style={{ width: 4, height: 18, borderRadius: 2, backgroundColor: c.color }} />
              <Text className="text-base font-bold text-white">{c.label}</Text>
              <Text className="text-xs text-ink-soft">({list.length})</Text>
            </View>
            {list.map((d) => (
              <DrillCard key={d.id} drill={d} favorite={progress.favorites.includes(d.id)} onToggleFavorite={() => toggleFavorite(d.id)} />
            ))}
          </View>
        );
      })}
      {filtered.length === 0 && <Text className="py-10 text-center text-sm text-ink-soft">No drills match those filters.</Text>}
    </Screen>
  );
}

function FilterChip({ label, on, onPress, color = COLORS.pitch, icon, role = 'checkbox' }: { label: string; on: boolean; onPress: () => void; color?: string; icon?: 'bookmark' | 'funnel'; role?: 'checkbox' | 'radio' }) {
  return (
    <Pressable
      accessibilityRole={role}
      aria-checked={on}
      onPress={onPress}
      className="flex-row items-center gap-1 rounded-full border px-3 py-1.5"
      style={{ borderColor: on ? color : COLORS.line, backgroundColor: on ? `${color}26` : 'transparent' }}
    >
      {icon ? <Ionicons name={on ? icon : (`${icon}-outline` as const)} size={12} color={on ? color : COLORS.soft} /> : null}
      <Text className="text-xs font-semibold" style={{ color: on ? color : COLORS.soft }}>
        {label}
      </Text>
    </Pressable>
  );
}
