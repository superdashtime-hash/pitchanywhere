import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { FadeIn } from '@/components/anim';
import { Ionicons } from '@/components/Icon';
import { BodyForm } from '@/components/form/BodyForm';
import { heightText, weightText } from '@/lib/form/body';
import { Button, ProgressBar, type IconName } from '@/components/ui';
import { COLORS, EQUIPMENT, MAX_GOALS, PROGRAM_LENGTHS, SKILLS, SPACES } from '@/constants/options';
import { checkStyle } from '@/lib/improvement';
import { skillPossible } from '@/lib/trainer';
import type { Assessment, BodyProfile, EquipmentId } from '@/lib/types';

type Draft = Omit<Assessment, 'takenAt'>;

const DEFAULT: Draft = {
  experience: 'casual',
  age: 'adult',
  position: 'unsure',
  goals: [],
  juggles: '0-5',
  weakFoot: 2,
  fitness: 'ok',
  daysPerWeek: 3,
  minutes: 15,
  space: 'living',
  equipment: ['soft', 'markers'],
  weeks: 4,
};

const CHECKED = { weekly: 'weekly tests', fortnightly: 'tests every 2 weeks', monthly: 'monthly tests', seasonal: '12-week reviews' } as const;

interface Option<T> {
  value: T;
  label: string;
  detail?: string;
  emoji?: string;
}

function Choice<T extends string | number>({ options, value, onChange }: { options: Option<T>[]; value: T; onChange: (v: T) => void }) {
  return (
    <View className="gap-2">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="radio"
            aria-checked={on}
            onPress={() => onChange(o.value)}
            className={`flex-row items-center gap-3 rounded-xl border p-3 active:opacity-80 ${on ? 'border-pitch bg-pitch/15' : 'border-ink-line bg-ink-card'}`}
          >
            {o.emoji ? <Text className="text-2xl">{o.emoji}</Text> : null}
            <View className="flex-1">
              <Text className={`text-sm font-semibold ${on ? 'text-white' : 'text-slate-200'}`}>{o.label}</Text>
              {o.detail ? <Text className="text-xs text-ink-soft">{o.detail}</Text> : null}
            </View>
            <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? COLORS.pitch : COLORS.line} />
          </Pressable>
        );
      })}
    </View>
  );
}

export function Quiz({
  initial,
  initialName,
  retake,
  programDone = false,
  body,
  onBody,
  onDone,
  onCancel,
}: {
  initial?: Partial<Draft>;
  initialName?: string;
  retake: boolean;
  /** Mid-program check-ins keep the current program unless the player ticks the box. */
  programDone?: boolean;
  body?: BodyProfile;
  /** Saved straight away, separately from the program answers. */
  onBody: (b: BodyProfile) => void;
  onDone: (a: Assessment, name: string | undefined, newProgram: boolean) => void;
  onCancel?: () => void;
}) {
  const [d, setD] = useState<Draft>({ ...DEFAULT, ...initial });
  const [name, setName] = useState(initialName ?? '');
  const [step, setStep] = useState(0);
  const [newProgram, setNewProgram] = useState(programDone);
  const [editBody, setEditBody] = useState(false);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));

  const toggleEq = (id: EquipmentId) => {
    let next = d.equipment.includes(id) ? d.equipment.filter((e) => e !== id) : [...d.equipment, id];
    if (id === 'none' && next.includes('none')) next = next.filter((e) => e !== 'ball' && e !== 'soft');
    if ((id === 'ball' || id === 'soft') && next.includes(id)) next = next.filter((e) => e !== 'none');
    set({ equipment: next });
  };

  const steps: { q: string; help?: string; body: React.ReactNode; valid?: boolean }[] = [
    {
      q: retake ? 'Time for a check-in!' : 'Hi! I’m your PitchAnywhere coach.',
      help: retake ? 'Answer honestly. We’ll compare with when you started.' : 'A few quick questions and I’ll build you a training program. What should I call you?',
      body: (
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Your name or nickname (optional)"
          placeholderTextColor={COLORS.soft}
          maxLength={30}
          accessibilityLabel="Your name"
          className="rounded-xl border border-ink-line bg-ink-card px-4 py-3 text-base text-white"
        />
      ),
    },
    {
      q: 'How much soccer have you played?',
      body: (
        <Choice
          value={d.experience}
          onChange={(experience) => set({ experience })}
          options={[
            { value: 'new', label: 'I’m brand new', emoji: '🌱' },
            { value: 'casual', label: 'Kickabouts with friends', emoji: '⚽' },
            { value: 'team', label: 'I play on a team', emoji: '👕' },
            { value: 'competitive', label: 'Competitive / academy', emoji: '🏆' },
          ]}
        />
      ),
    },
    {
      q: 'How old are you?',
      help: 'This keeps intensity and safety advice right for you.',
      body: (
        <Choice
          value={d.age}
          onChange={(age) => set({ age })}
          options={[
            { value: 'u12', label: 'Under 12', emoji: '🧒' },
            { value: 'teen', label: '12–17', emoji: '🧑' },
            { value: 'adult', label: '18–34', emoji: '🧔' },
            { value: '35plus', label: '35+', emoji: '🧓' },
          ]}
        />
      ),
    },
    {
      q: 'What’s your body like?',
      help: 'Optional. The form coach uses it to build your 3D model and to set goals that fit you. You can skip it and do it later.',
      body:
        body && !editBody ? (
          <View className="flex-row items-center gap-3 rounded-xl border border-pitch bg-pitch/15 p-3">
            <Ionicons name="checkmark-circle" size={22} color={COLORS.pitch} />
            <Text className="flex-1 text-sm font-semibold text-white">
              {heightText(body)} · {weightText(body.weightKg, body)} · {body.foot === 'both' ? 'two-footed' : `${body.foot}-footed`}
            </Text>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setEditBody(true)}>
              <Text className="text-sm font-semibold text-pitch">Change</Text>
            </Pressable>
          </View>
        ) : (
          <BodyForm
            initial={body}
            age={d.age}
            onSave={(b) => {
              onBody(b);
              setEditBody(false);
            }}
          />
        ),
    },
    {
      q: 'Where do you play (or want to)?',
      body: (
        <Choice
          value={d.position}
          onChange={(position) => set({ position })}
          options={[
            { value: 'attacker', label: 'Attacker', detail: 'Scoring, dribbling, beating defenders', emoji: '🎯' },
            { value: 'midfielder', label: 'Midfielder', detail: 'Passing, vision, first touch', emoji: '🧭' },
            { value: 'defender', label: 'Defender', detail: 'Tackling, positioning, clearing', emoji: '🛡️' },
            { value: 'unsure', label: 'Not sure yet', detail: 'A bit of everything', emoji: '🤷' },
          ]}
        />
      ),
    },
    {
      q: 'What do you most want to improve?',
      help: `Pick up to ${MAX_GOALS}. Your top picks come first in the plan.`,
      valid: d.goals.length > 0,
      body: (
        <View className="flex-row flex-wrap gap-2">
          {SKILLS.map((s) => {
            const on = d.goals.includes(s.id);
            const full = d.goals.length >= MAX_GOALS && !on;
            return (
              <Pressable
                key={s.id}
                accessibilityRole="checkbox"
                aria-checked={on}
                aria-disabled={full}
                disabled={full}
                onPress={() => set({ goals: on ? d.goals.filter((g) => g !== s.id) : [...d.goals, s.id] })}
                className={`flex-row items-center gap-1.5 rounded-full border px-3 py-2 ${on ? 'border-pitch bg-pitch/20' : 'border-ink-line bg-ink-card'} ${full ? 'opacity-40' : ''}`}
              >
                <Ionicons name={s.icon as IconName} size={14} color={on ? COLORS.pitch : COLORS.soft} />
                <Text className={`text-xs font-semibold ${on ? 'text-white' : 'text-slate-300'}`}>{s.label}</Text>
              </Pressable>
            );
          })}
        </View>
      ),
    },
    {
      q: 'How many juggles (keepy-uppies) can you do in a row?',
      help: 'Any ball, socks count too. Best guess is fine.',
      body: (
        <Choice
          value={d.juggles}
          onChange={(juggles) => set({ juggles })}
          options={[
            { value: '0-5', label: '0–5', emoji: '🥚' },
            { value: '6-20', label: '6–20', emoji: '🐣' },
            { value: '21-50', label: '21–50', emoji: '🐥' },
            { value: '50+', label: '50+', emoji: '🦅' },
          ]}
        />
      ),
    },
    {
      q: 'How comfortable is your weaker foot?',
      body: (
        <Choice
          value={d.weakFoot}
          onChange={(weakFoot) => set({ weakFoot })}
          options={[
            { value: 1, label: '1 · I never use it', emoji: '😬' },
            { value: 2, label: '2 · Only for simple taps', emoji: '😕' },
            { value: 3, label: '3 · Short passes are OK', emoji: '🙂' },
            { value: 4, label: '4 · Pretty confident', emoji: '😎' },
            { value: 5, label: '5 · As good as my strong foot', emoji: '🤯' },
          ]}
        />
      ),
    },
    {
      q: 'How long can you jog without stopping?',
      body: (
        <Choice
          value={d.fitness}
          onChange={(fitness) => set({ fitness })}
          options={[
            { value: 'low', label: 'Under 5 minutes', emoji: '🐢' },
            { value: 'ok', label: '5–20 minutes', emoji: '🐕' },
            { value: 'high', label: '20+ minutes', emoji: '🐆' },
          ]}
        />
      ),
    },
    {
      q: 'How many days a week can you train?',
      body: (
        <View className="flex-row gap-2">
          {[2, 3, 4, 5, 6].map((n) => (
            <Pressable
              key={n}
              accessibilityRole="radio"
              aria-checked={d.daysPerWeek === n}
              onPress={() => set({ daysPerWeek: n })}
              className={`flex-1 items-center rounded-xl border py-4 ${d.daysPerWeek === n ? 'border-pitch bg-pitch/15' : 'border-ink-line bg-ink-card'}`}
            >
              <Text className={`text-2xl font-black ${d.daysPerWeek === n ? 'text-pitch' : 'text-white'}`}>{n}</Text>
              <Text className="text-[11px] text-ink-soft">days</Text>
            </Pressable>
          ))}
        </View>
      ),
    },
    {
      q: 'How long is a typical session?',
      body: (
        <Choice
          value={d.minutes}
          onChange={(minutes) => set({ minutes })}
          options={[
            { value: 5, label: '5 minutes', detail: 'Quick daily habit', emoji: '⚡' },
            { value: 15, label: '15 minutes', detail: 'The sweet spot', emoji: '⏱️' },
            { value: 30, label: '30 minutes', detail: 'Full session (week 1 eases in at 15)', emoji: '🔥' },
          ]}
        />
      ),
    },
    {
      q: 'How long should your program be?',
      help: 'You can change this any time without losing progress.',
      body: <Choice value={d.weeks ?? 4} onChange={(weeks) => set({ weeks })} options={PROGRAM_LENGTHS.map((l) => ({ value: l.weeks, label: l.label, detail: `${l.detail} · ${CHECKED[checkStyle(l.weeks).id]}` }))} />,
    },
    {
      q: 'Where will you usually train?',
      body: <Choice value={d.space} onChange={(space) => set({ space })} options={SPACES.map((s) => ({ value: s.id, label: s.label, detail: s.detail }))} />,
    },
    {
      q: 'What do you usually have?',
      help: 'Pick everything you can grab.',
      valid: d.equipment.length > 0,
      body: (
        <View className="gap-2">
          {EQUIPMENT.map((e) => {
            const on = d.equipment.includes(e.id);
            return (
              <Pressable
                key={e.id}
                accessibilityRole="checkbox"
                aria-checked={on}
                onPress={() => toggleEq(e.id)}
                className={`flex-row items-center gap-3 rounded-xl border p-3 ${on ? 'border-pitch bg-pitch/15' : 'border-ink-line bg-ink-card'}`}
              >
                <Ionicons name={e.icon as IconName} size={20} color={on ? COLORS.pitch : COLORS.soft} />
                <Text className={`flex-1 text-sm font-semibold ${on ? 'text-white' : 'text-slate-200'}`}>{e.label}</Text>
                <Ionicons name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? COLORS.pitch : COLORS.line} />
              </Pressable>
            );
          })}
          {d.goals.some((g) => !skillPossible(d, g)) && (
            <Text className="text-xs text-amber">
              Heads up: with this space and kit some of your goals have no drills yet (try adding a wall, markers, socks or a ball).
            </Text>
          )}
        </View>
      ),
    },
  ];

  const last = step === steps.length - 1;
  const cur = steps[step];
  const canNext = cur.valid ?? true;

  return (
    <View className="gap-4">
      <View className="gap-1">
        <View className="flex-row items-center justify-between">
          <Text className="text-xs font-bold uppercase tracking-widest text-pitch">
            Question {step + 1} of {steps.length}
          </Text>
          {onCancel && (
            <Pressable onPress={onCancel} hitSlop={8}>
              <Text className="text-xs font-semibold text-ink-soft">Cancel</Text>
            </Pressable>
          )}
        </View>
        <ProgressBar value={(step + 1) / steps.length} />
      </View>
      <FadeIn key={step} distance={20}>
        <View className="gap-3">
          <Text className="text-2xl font-black text-white">{cur.q}</Text>
          {cur.help ? <Text className="text-sm leading-5 text-ink-soft">{cur.help}</Text> : null}
          {cur.body}
        </View>
      </FadeIn>
      {last && retake && (
        <Pressable
          accessibilityRole="switch"
          aria-checked={newProgram}
          onPress={() => setNewProgram((v) => !v)}
          className="flex-row items-center gap-3 rounded-xl border border-ink-line bg-ink-card p-3"
        >
          <Ionicons name={newProgram ? 'checkbox' : 'square-outline'} size={20} color={newProgram ? COLORS.pitch : COLORS.soft} />
          <Text className="flex-1 text-sm text-white">Build a fresh program from these answers (starts again at week 1)</Text>
        </Pressable>
      )}
      <View className="flex-row gap-2">
        {step > 0 && <Button className="flex-1" label="Back" icon="arrow-back" variant="ghost" onPress={() => setStep(step - 1)} />}
        <Button
          className="flex-1"
          label={last ? (retake && !newProgram ? 'Save check-in' : 'Build my program') : 'Next'}
          icon={last ? 'sparkles' : 'arrow-forward'}
          disabled={!canNext}
          onPress={() => (last ? onDone({ ...d, takenAt: Date.now() }, name, !retake || newProgram) : setStep(step + 1))}
        />
      </View>
    </View>
  );
}
