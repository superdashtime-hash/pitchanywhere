import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { Button, Chip } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { LIMITS, toFeet, toPounds, validBody } from '@/lib/form/body';
import type { BodyProfile } from '@/lib/types';

const FEET: { id: BodyProfile['foot']; label: string }[] = [
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'both', label: 'Both' },
];
const BUILDS: { id: BodyProfile['build']; label: string; detail: string }[] = [
  { id: 'slim', label: 'Slim', detail: 'Light frame, long lines' },
  { id: 'average', label: 'Average', detail: 'Somewhere in the middle' },
  { id: 'athletic', label: 'Muscular', detail: 'Broad shoulders, strong legs' },
  { id: 'broad', label: 'Stocky', detail: 'Solid, wider frame' },
];
const AGES: { id: BodyProfile['age']; label: string }[] = [
  { id: 'u12', label: 'Under 12' },
  { id: 'teen', label: '12–17' },
  { id: 'adult', label: '18–34' },
  { id: '35plus', label: '35+' },
];

/** People in the US, Liberia and Myanmar mostly think in feet and pounds. */
const localUnits = (): BodyProfile['units'] => (/-(US|LR|MM)$/.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'imperial' : 'metric');

function Pick<T extends string>({ options, value, onChange }: { options: { id: T; label: string }[]; value: T | undefined; onChange: (v: T) => void }) {
  return (
    <View className="flex-row gap-2">
      {options.map((o) => (
        <Pressable
          key={o.id}
          accessibilityRole="radio"
          aria-checked={value === o.id}
          onPress={() => onChange(o.id)}
          className={`flex-1 items-center rounded-xl border py-3 ${value === o.id ? 'border-pitch bg-pitch/15' : 'border-ink-line bg-ink-card'}`}
        >
          <Text className={`text-sm font-bold ${value === o.id ? 'text-white' : 'text-slate-300'}`}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Amount({ label, unit, value, onChange }: { label: string; unit: string; value: string; onChange: (v: string) => void }) {
  return (
    <View className="flex-1 flex-row items-center rounded-xl border border-ink-line bg-ink-card px-3">
      <TextInput
        value={value}
        onChangeText={(v) => onChange(v.replace(',', '.').replace(/[^\d.]/g, '').slice(0, 5))}
        keyboardType="decimal-pad"
        accessibilityLabel={label}
        placeholder="0"
        placeholderTextColor={COLORS.soft}
        className="min-w-0 flex-1 py-3 text-base font-bold text-white"
      />
      <Text className="text-sm text-ink-soft">{unit}</Text>
    </View>
  );
}

const Label = ({ children }: { children: string }) => <Text className="text-sm font-bold text-white">{children}</Text>;

/** Height, weight, strong foot, build and age, for the form coach. */
export function BodyForm({ initial, age, onSave, onCancel, saveLabel = 'Save' }: { initial?: BodyProfile; age?: BodyProfile['age']; onSave: (b: BodyProfile) => void; onCancel?: () => void; saveLabel?: string }) {
  const [units, setUnits] = useState<BodyProfile['units']>(() => initial?.units ?? localUnits());
  const show = (h: number | undefined, w: number | undefined, u: BodyProfile['units']) => {
    if (u === 'metric') return { a: h ? String(Math.round(h)) : '', b: '', w: w ? String(Math.round(w)) : '' };
    return { a: h ? String(toFeet(h).ft) : '', b: h ? String(toFeet(h).inch) : '', w: w ? String(toPounds(w)) : '' };
  };
  const [text, setText] = useState(() => show(initial?.heightCm, initial?.weightKg, units));
  const [touched, setTouched] = useState(false);
  const [foot, setFoot] = useState<BodyProfile['foot'] | undefined>(initial?.foot);
  const [build, setBuild] = useState<BodyProfile['build']>(initial?.build ?? 'average');
  const [years, setYears] = useState<BodyProfile['age'] | undefined>(initial?.age ?? age);

  const num = (s: string) => Number.parseFloat(s) || 0;
  const height = !touched && initial ? initial.heightCm : units === 'metric' ? num(text.a) : (num(text.a) * 12 + num(text.b)) * 2.54;
  const weight = !touched && initial ? initial.weightKg : units === 'metric' ? num(text.w) : num(text.w) / 2.20462;
  const body: BodyProfile | null = foot && years ? { heightCm: Math.round(height * 10) / 10, weightKg: Math.round(weight * 10) / 10, foot, build, age: years, units } : null;
  const ok = body !== null && validBody(body);
  const odd = (height > 0 && text.a.length > (units === 'metric' ? 2 : 0) && (height < LIMITS.heightCm[0] || height > LIMITS.heightCm[1])) || (weight > 0 && text.w.length > 1 && (weight < LIMITS.weightKg[0] || weight > LIMITS.weightKg[1]));
  const edit = (patch: Partial<typeof text>) => {
    setTouched(true);
    setText((x) => ({ ...x, ...patch }));
  };

  return (
    <View className="gap-4">
      <View className="gap-2">
        <View className="flex-row items-center justify-between">
          <Label>Height and weight</Label>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              const next = units === 'metric' ? 'imperial' : 'metric';
              setText(show(height, weight, next));
              setUnits(next);
            }}
          >
            <Text className="text-xs font-semibold text-pitch">{units === 'metric' ? 'Use feet and pounds' : 'Use cm and kg'}</Text>
          </Pressable>
        </View>
        <View className="flex-row gap-2">
          {units === 'metric' ? (
            <Amount label="Height in centimetres" unit="cm" value={text.a} onChange={(a) => edit({ a })} />
          ) : (
            <>
              <Amount label="Height, feet" unit="ft" value={text.a} onChange={(a) => edit({ a })} />
              <Amount label="Height, inches" unit="in" value={text.b} onChange={(b) => edit({ b })} />
            </>
          )}
          <Amount label="Weight" unit={units === 'metric' ? 'kg' : 'lb'} value={text.w} onChange={(w) => edit({ w })} />
        </View>
        {odd && <Text className="text-xs text-amber">That doesn’t look right. Check the numbers and the units.</Text>}
      </View>
      <View className="gap-2">
        <Label>Stronger foot</Label>
        <Pick options={FEET} value={foot} onChange={setFoot} />
      </View>
      <View className="gap-2">
        <Label>Build</Label>
        {BUILDS.map((b) => (
          <Chip key={b.id} label={b.label} detail={b.detail} role="radio" selected={build === b.id} onPress={() => setBuild(b.id)} />
        ))}
      </View>
      <View className="gap-2">
        <Label>Age</Label>
        <Pick options={AGES} value={years} onChange={setYears} />
      </View>
      <Text className="text-xs leading-4 text-ink-soft">
        🔒 Used to fit your program, your 3D model and your goals to you, never to judge your body. Kept on this device, and in your own account if you’re signed in.
      </Text>
      <View className="flex-row gap-2">
        {onCancel && <Button className="flex-1" label="Cancel" variant="ghost" onPress={onCancel} />}
        <Button className="flex-1" label={saveLabel} icon="checkmark" disabled={!ok} onPress={() => body && onSave(body)} />
      </View>
    </View>
  );
}
