import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { Choice } from '@/components/controls';
import { Ionicons } from '@/components/Icon';
import { Button, Card } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { AVATAR_COLORS, AVATARS, NAME_MAX, readCard, TEAM_MAX, type PlayerCard } from '@/lib/profiles';
import { ROLES } from '@/lib/tailor';
import type { Role } from '@/lib/types';

import { Avatar } from './Avatar';

const COLOR_NAMES = ['Green', 'Sky blue', 'Indigo', 'Purple', 'Pink', 'Red', 'Orange', 'Grey'];
const input = 'rounded-xl border border-ink-line bg-ink px-4 py-3 text-base text-white';

/** Name, picture, shirt number and so on of one player. */
export function CardEditor({ initial, needsName, saveLabel, onSave, onCancel }: { initial: PlayerCard; needsName?: boolean; saveLabel: string; onSave: (me: PlayerCard) => void; onCancel: () => void }) {
  const [me, setMe] = useState(initial);
  const [number, setNumber] = useState(initial.number === undefined ? '' : String(initial.number));
  const set = (patch: Partial<PlayerCard>) => setMe((was) => ({ ...was, ...patch }));
  return (
    <Card className="gap-4 border-pitch">
      <View className="flex-row items-center gap-4">
        <Avatar me={me} size={72} />
        <View className="flex-1 gap-1">
          <Text className="text-xs font-semibold text-ink-soft">Name or nickname</Text>
          <TextInput value={me.name} onChangeText={(name) => set({ name })} maxLength={NAME_MAX} autoCapitalize="words" autoCorrect={false} accessibilityLabel="Name or nickname" placeholder="Your name" placeholderTextColor={COLORS.soft} className={input} />
        </View>
      </View>
      <View className="gap-2" accessibilityRole="radiogroup" accessibilityLabel="Picture">
        <Text className="text-sm font-bold text-white">Picture</Text>
        <View className="flex-row flex-wrap gap-2">
          {AVATARS.map((a) => (
            <Pressable key={a} accessibilityRole="radio" accessibilityLabel={a} aria-checked={me.avatar === a} onPress={() => set({ avatar: a })} className={`h-11 w-11 items-center justify-center rounded-xl border-2 ${me.avatar === a ? 'border-pitch bg-pitch/15' : 'border-ink-line'}`}>
              <Text className="text-xl">{a}</Text>
            </Pressable>
          ))}
        </View>
        <View className="flex-row flex-wrap gap-2">
          {AVATAR_COLORS.map((c, i) => (
            <Pressable key={c} accessibilityRole="radio" accessibilityLabel={COLOR_NAMES[i]} aria-checked={me.color === c} onPress={() => set({ color: c })} className="h-11 w-11 items-center justify-center rounded-full border-2" style={{ backgroundColor: c, borderColor: me.color === c ? COLORS.white : 'transparent' }}>
              {me.color === c && <Ionicons name="checkmark" size={20} color="#0F172A" />}
            </Pressable>
          ))}
        </View>
      </View>
      <View className="flex-row gap-2">
        <View className="w-28 gap-1">
          <Text className="text-xs font-semibold text-ink-soft">Shirt number</Text>
          <TextInput value={number} onChangeText={(v) => setNumber(v.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" accessibilityLabel="Shirt number" placeholder="10" placeholderTextColor={COLORS.soft} className={input} />
        </View>
        <View className="min-w-0 flex-1 gap-1">
          <Text className="text-xs font-semibold text-ink-soft">Team (optional)</Text>
          <TextInput value={me.team ?? ''} onChangeText={(team) => set({ team })} maxLength={TEAM_MAX} autoCorrect={false} accessibilityLabel="Team" placeholder="Your club or favourite" placeholderTextColor={COLORS.soft} className={input} />
        </View>
      </View>
      <Choice<Role | 'unsure'>
        title="Preferred position"
        value={me.role ?? (me.position === 'unsure' ? 'unsure' : '')}
        options={[...ROLES.map((r) => [r.id, r.label] as [Role, string]), ['unsure', 'Not sure']]}
        onPick={(id) => (id === 'unsure' ? set({ role: undefined, position: 'unsure' }) : set({ role: id }))}
      />
      <View className="flex-row gap-2">
        <Button className="flex-1" label="Cancel" variant="secondary" onPress={onCancel} />
        <Button className="flex-1" label={saveLabel} icon="checkmark" disabled={needsName && !me.name.trim()} onPress={() => onSave(readCard({ ...me, number: number === '' ? undefined : Number(number) }))} />
      </View>
    </Card>
  );
}
