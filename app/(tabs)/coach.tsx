import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FadeIn } from '@/components/anim';
import { Quiz } from '@/components/coach/Quiz';
import { AccountButton } from '@/components/AccountButton';
import { Ionicons } from '@/components/Icon';
import { Button, Card, Header, Pill, ProgressBar, Screen, SectionTitle, formatSeconds, type IconName } from '@/components/ui';
import { COLORS, skillMeta } from '@/constants/options';
import { CAMERA_EXERCISES, CAMERA_MAP } from '@/data/cameraExercises';
import { DRILL_MAP } from '@/data/drills';
import { useAppState } from '@/hooks/useAppState';
import { useAuth } from '@/hooks/useAuth';
import { planSeconds } from '@/lib/sessionGenerator';
import { assessmentChanges, levelName, levelScore, nextDay, regimenProgress } from '@/lib/trainer';
import type { RegimenDay } from '@/lib/types';

const CHALLENGE_LABEL = { easy: 'Ease in', balanced: 'Balanced', hard: 'Push' } as const;

export default function Coach() {
  const { trainer, saveAssessment, startPlan, progress, resetTrainer, ready } = useAppState();
  const [quiz, setQuiz] = useState<'none' | 'first' | 'retake'>('none');
  const [selected, setSelected] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const { profile, regimen } = trainer;
  const latest = profile?.assessments[profile.assessments.length - 1];
  const first = profile?.assessments[0];
  const today = nextDay(regimen);
  const shown = regimen?.days.find((d) => d.id === selected) ?? today;

  const formByExercise = useMemo(() => {
    const m = new Map<string, { last: number; best: number; count: number }>();
    for (const f of progress.formChecks ?? []) {
      const cur = m.get(f.exerciseId) ?? { last: 0, best: 0, count: 0 };
      m.set(f.exerciseId, { last: f.score, best: Math.max(cur.best, f.score), count: cur.count + 1 });
    }
    return m;
  }, [progress.formChecks]);

  if (!ready) return <Screen>{null}</Screen>;

  if (quiz !== 'none' || !profile || !regimen) {
    const retake = quiz === 'retake';
    return (
      <Screen>
        {!profile && quiz === 'none' ? (
          <>
            <Header eyebrow="Personal coach" title="Your own trainer, anywhere" subtitle="Answer 12 quick questions and get a 4-week program built around your level, your goals, your space and your schedule." />
            {[
              ['clipboard', 'A progressive 4-week plan: Foundations → Build → Push → Test'],
              ['videocam', 'Weekly camera form checks that count reps and give pointers'],
              ['trending-up', 'Check-ins that show how far you’ve come'],
            ].map(([icon, text], i) => (
              <FadeIn key={i} delay={i * 80}>
                <Card className="flex-row items-center gap-3">
                  <Ionicons name={icon as IconName} size={22} color={COLORS.pitch} />
                  <Text className="flex-1 text-sm text-slate-200">{text}</Text>
                </Card>
              </FadeIn>
            ))}
            <Button label="Start my assessment" icon="sparkles" onPress={() => setQuiz('first')} />
            <AccountRow />
          </>
        ) : (
          <Quiz
            retake={retake}
            initial={retake && latest ? latest : undefined}
            initialName={profile?.name}
            onCancel={profile ? () => setQuiz('none') : () => setQuiz('none')}
            onDone={(a, name, newProgram) => {
              saveAssessment(a, name, newProgram);
              setSelected(null);
              setQuiz('none');
            }}
          />
        )}
      </Screen>
    );
  }

  const { done, total } = regimenProgress(regimen);
  const lvl = latest ? levelName(levelScore(latest)) : '';
  const changes = first && latest && profile.assessments.length > 1 ? assessmentChanges(first, latest) : [];
  const complete = done === total;

  return (
    <Screen>
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1">
          <Header eyebrow={`Personal coach · ${lvl}`} title={profile.name ? `Let’s go, ${profile.name}!` : 'Your program'} />
        </View>
        <AccountButton />
      </View>

      <Card className="gap-2">
        <View className="flex-row items-center justify-between">
          <Text className="text-sm font-bold text-white">4-week program</Text>
          <Text className="text-xs text-ink-soft">
            {done}/{total} sessions
          </Text>
        </View>
        <ProgressBar value={done / total} />
        <View className="flex-row flex-wrap gap-1.5">
          {regimen.focusSkills.map((s) => (
            <Pill key={s} label={skillMeta(s).label} icon={skillMeta(s).icon as IconName} color={COLORS.sky} />
          ))}
        </View>
      </Card>

      {complete ? (
        <FadeIn>
          <Card className="items-center gap-2 border-pitch">
            <Ionicons name="trophy" size={36} color={COLORS.amber} />
            <Text className="text-lg font-black text-white">Program complete! 🎉</Text>
            <Text className="text-center text-sm text-slate-300">Take a check-in to see how far you’ve come and build your next 4 weeks.</Text>
            <Button label="Check in & build next program" icon="sparkles" onPress={() => setQuiz('retake')} />
          </Card>
        </FadeIn>
      ) : (
        shown && <DayCard day={shown} isToday={shown.id === today?.id} onStart={() => {
          startPlan(shown.plan);
          router.navigate('/train');
        }} />
      )}

      {/* Calendar */}
      <Card className="gap-2">
        <SectionTitle right={<Text className="text-xs text-ink-soft">Tap a day</Text>}>Schedule</SectionTitle>
        {Array.from({ length: regimen.weeks }, (_, wi) => {
          const days = regimen.days.filter((d) => d.week === wi + 1);
          return (
            <View key={wi} className="flex-row items-center gap-2">
              <Text className="w-14 text-[11px] font-bold text-ink-soft">Week {wi + 1}</Text>
              <View className="flex-1 flex-row gap-1.5">
                {days.map((d) => {
                  const isToday = d.id === today?.id;
                  const isSel = d.id === shown?.id;
                  return (
                    <Pressable
                      key={d.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Week ${d.week} day ${d.day}${d.completedAt ? ', done' : ''}`}
                      onPress={() => setSelected(d.id)}
                      className="flex-1 items-center justify-center rounded-lg py-2"
                      style={{
                        backgroundColor: d.completedAt ? COLORS.pitchDark : isToday ? `${COLORS.pitch}33` : COLORS.line,
                        borderWidth: isSel ? 2 : 0,
                        borderColor: COLORS.white,
                      }}
                    >
                      {d.completedAt ? (
                        <Ionicons name="checkmark" size={14} color={COLORS.white} />
                      ) : (
                        <Text className={`text-xs font-bold ${isToday ? 'text-pitch' : 'text-slate-300'}`}>{d.day}</Text>
                      )}
                      {d.cameraExerciseId && <View className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full" style={{ backgroundColor: d.cameraDoneAt ? COLORS.white : COLORS.amber }} />}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })}
        <Text className="text-[11px] text-ink-soft">● amber dot = camera form check day</Text>
      </Card>

      <Card className="gap-2">
        <SectionTitle>Coach’s pointers for you</SectionTitle>
        {regimen.pointers.map((p, i) => (
          <View key={i} className="flex-row items-start gap-2">
            <Ionicons name="chatbubble-ellipses" size={14} color={COLORS.pitch} />
            <Text className="flex-1 text-sm leading-5 text-slate-200">{p}</Text>
          </View>
        ))}
      </Card>

      <View className="gap-2">
        <SectionTitle>Camera form coach</SectionTitle>
        {CAMERA_EXERCISES.map((e) => {
          const h = formByExercise.get(e.id);
          return (
            <Pressable
              key={e.id}
              onPress={() => router.push({ pathname: '/camera/[id]', params: { id: e.id } })}
              className="flex-row items-center gap-3 rounded-2xl border border-ink-line bg-ink-card p-3 active:opacity-80"
            >
              <View className="h-10 w-10 items-center justify-center rounded-xl bg-pitch/15">
                <Ionicons name="videocam" size={20} color={COLORS.pitch} />
              </View>
              <View className="flex-1">
                <Text className="text-sm font-bold text-white">{e.name}</Text>
                <Text className="text-xs text-ink-soft">{h ? `Last ${h.last}% · best ${h.best}% · ${h.count} check${h.count === 1 ? '' : 's'}` : `${e.seconds}s · counts ${e.repLabel}`}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.soft} />
            </Pressable>
          );
        })}
      </View>

      <Card className="gap-2">
        <SectionTitle>Your journey</SectionTitle>
        {changes.length > 0 ? (
          changes.map((c, i) => (
            <Text key={i} className="text-sm text-white">
              {c}
            </Text>
          ))
        ) : (
          <Text className="text-sm text-ink-soft">
            {profile.assessments.length > 1 ? 'No changes in your self-tests yet. Keep going!' : 'Check in at the end of each week to track your juggling, weak foot and fitness.'}
          </Text>
        )}
        <Button label="Check in (retake assessment)" icon="clipboard" variant="secondary" onPress={() => setQuiz('retake')} />
      </Card>

      {confirmReset ? (
        <Card className="gap-2 border-rose">
          <Text className="text-sm text-white">Delete your coach profile and program? Your training history stays.</Text>
          <View className="flex-row gap-2">
            <Button className="flex-1" label="Cancel" variant="secondary" onPress={() => setConfirmReset(false)} />
            <Button
              className="flex-1"
              label="Delete"
              variant="danger"
              onPress={() => {
                resetTrainer();
                setConfirmReset(false);
              }}
            />
          </View>
        </Card>
      ) : (
        <Pressable onPress={() => setConfirmReset(true)} className="items-center py-2">
          <Text className="text-xs text-ink-soft">Start over with a new coach profile</Text>
        </Pressable>
      )}
    </Screen>
  );
}

function DayCard({ day, isToday, onStart }: { day: RegimenDay; isToday: boolean; onStart: () => void }) {
  const cam = day.cameraExerciseId ? CAMERA_MAP[day.cameraExerciseId] : undefined;
  return (
    <FadeIn key={day.id}>
      <Card className={`gap-3 ${isToday ? 'border-pitch' : ''}`}>
        <View className="flex-row items-center justify-between">
          <View className="flex-1">
            <Text className="text-[11px] font-black uppercase tracking-widest text-pitch">{isToday ? 'Today’s workout' : day.completedAt ? 'Completed' : 'Coming up'}</Text>
            <Text className="text-lg font-bold text-white">
              Week {day.week} · Day {day.day}: {day.theme}
            </Text>
            <Text className="text-xs text-ink-soft">
              {formatSeconds(planSeconds(day.plan))} · {day.plan.blocks.length} drills · {CHALLENGE_LABEL[day.challenge]}
            </Text>
          </View>
          {day.completedAt ? <Ionicons name="checkmark-circle" size={28} color={COLORS.pitch} /> : <Ionicons name="calendar" size={24} color={COLORS.pitch} />}
        </View>
        <View className="flex-row flex-wrap gap-1.5">
          {day.focus.map((s) => (
            <Pill key={s} label={`Focus: ${skillMeta(s).label}`} color={COLORS.sky} />
          ))}
        </View>
        {day.plan.blocks.map((b, i) => (
          <Pressable key={i} onPress={() => router.push({ pathname: '/drill/[id]', params: { id: b.drillId } })} className="flex-row items-center gap-2">
            <Text className="w-5 text-xs font-black text-pitch">{i + 1}</Text>
            <Text className="flex-1 text-sm text-slate-200">{DRILL_MAP[b.drillId]?.name}</Text>
            <Text className="text-[11px] text-ink-soft">
              {b.sets}×{b.workSeconds}s
            </Text>
          </Pressable>
        ))}
        <Button label={day.completedAt ? 'Train it again' : 'Start workout'} icon="play" onPress={onStart} />
        {cam && (
          <Button
            label={day.cameraDoneAt ? `Form check done: ${cam.name}` : `Camera form check: ${cam.name}`}
            icon={day.cameraDoneAt ? 'checkmark-circle' : 'videocam'}
            variant="secondary"
            onPress={() => router.push({ pathname: '/camera/[id]', params: { id: cam.id, day: day.id } })}
          />
        )}
      </Card>
    </FadeIn>
  );
}

function AccountRow() {
  const { user } = useAuth();
  if (user) return null;
  return (
    <Pressable onPress={() => router.push('/account')} className="flex-row items-center justify-center gap-2 py-2">
      <Ionicons name="cloud-upload-outline" size={16} color={COLORS.pitch} />
      <Text className="text-sm font-semibold text-pitch">Sign in to save your program across devices</Text>
    </Pressable>
  );
}
