import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FadeIn } from '@/components/anim';
import { Ionicons } from '@/components/Icon';
import { BodyForm } from '@/components/form/BodyForm';
import { Button, Card, SectionTitle, type IconName } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { useAppState } from '@/hooks/useAppState';
import { ROLES, sameFit, tailoring } from '@/lib/tailor';
import type { Assessment, Regimen, Role } from '@/lib/types';

/** Every position, with what it's about. */
export function RolePicker({ value, unsure, onChange }: { value: Role | undefined; unsure: boolean; onChange: (role: Role | undefined) => void }) {
  return (
    <View className="gap-2" accessibilityRole="radiogroup" accessibilityLabel="Preferred position">
      {[...ROLES, { id: undefined, label: 'Not sure yet', detail: 'A bit of everything', emoji: '🤷' }].map((r) => {
        const on = r.id ? r.id === value : unsure;
        return (
          <Pressable
            key={r.label}
            accessibilityRole="radio"
            aria-checked={on}
            onPress={() => onChange(r.id)}
            className={`flex-row items-center gap-3 rounded-xl border p-3 active:opacity-80 ${on ? 'border-pitch bg-pitch/15' : 'border-ink-line bg-ink-card'}`}
          >
            <Text className="text-2xl">{r.emoji}</Text>
            <View className="flex-1">
              <Text className={`text-sm font-semibold ${on ? 'text-white' : 'text-slate-200'}`}>{r.label}</Text>
              <Text className="text-xs text-ink-soft">{r.detail}</Text>
            </View>
            <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? COLORS.pitch : COLORS.line} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** What the program was fitted to and what that changed, with a way to change it. */
export function MadeForYou({ regimen, latest }: { regimen: Regimen; latest: Assessment }) {
  const { me, settings, fitProgram } = useAppState();
  const [edit, setEdit] = useState<'position' | 'body' | null>(null);
  const answers = regimen.assessment ?? latest;
  const now = { role: me.role, position: me.position, body: settings.body };
  const reasons = tailoring(answers);
  // Filled in or changed somewhere else, such as on the profile page.
  const stale = !sameFit(answers, now);

  return (
    <Card className="gap-3">
      <SectionTitle>Made for you</SectionTitle>
      {edit === 'position' ? (
        <View className="gap-2">
          <Text className="text-sm text-slate-200">Where do you like to play? Finished days stay finished.</Text>
          <RolePicker
            value={me.role}
            unsure={!me.role && answers.position === 'unsure'}
            onChange={(role) => {
              fitProgram({ ...now, role, position: 'unsure' });
              setEdit(null);
            }}
          />
          <Button label="Cancel" variant="ghost" onPress={() => setEdit(null)} />
        </View>
      ) : edit === 'body' ? (
        <BodyForm
          initial={settings.body}
          age={answers.age}
          saveLabel="Save and update"
          onCancel={() => setEdit(null)}
          onSave={(body) => {
            fitProgram({ ...now, body });
            setEdit(null);
          }}
        />
      ) : (
        <>
          {stale && (
            <FadeIn>
              <View className="gap-2 rounded-xl border border-amber p-3">
                <Text className="text-sm text-white">Your profile has changed since this program was made. Update it? Finished days stay finished.</Text>
                <Button label="Update my program" icon="sparkles" onPress={() => fitProgram(now)} />
              </View>
            </FadeIn>
          )}
          {reasons.map((r) => (
            <View key={r.id} className="flex-row items-start gap-3">
              <Ionicons name={r.icon as IconName} size={20} color={r.missing ? COLORS.soft : COLORS.pitch} />
              <View className="flex-1 gap-0.5">
                <Text className="text-sm font-bold text-white">{r.title}</Text>
                <Text className="text-xs leading-4 text-slate-300">{r.text}</Text>
              </View>
              {!(stale && r.missing) && (
                <Pressable accessibilityRole="button" accessibilityLabel={`${r.missing ? 'Add' : 'Change'} ${r.id}`} hitSlop={8} onPress={() => setEdit(r.id === 'position' ? 'position' : 'body')}>
                  <Text className="text-xs font-semibold text-pitch">{r.missing ? 'Add' : 'Change'}</Text>
                </Pressable>
              )}
            </View>
          ))}
        </>
      )}
    </Card>
  );
}
