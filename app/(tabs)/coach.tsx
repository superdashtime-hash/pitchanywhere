import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FadeIn } from '@/components/anim';
import { MadeForYou } from '@/components/coach/MadeForYou';
import { Quiz } from '@/components/coach/Quiz';
import { ImprovementCard, TestRunner } from '@/components/coach/SkillTests';
import { TabHeader } from '@/components/AccountButton';
import { AssessmentCard } from '@/components/camera/AssessmentCard';
import { MyVideosCard } from '@/components/video/VideoCard';
import { Ionicons } from '@/components/Icon';
import { Button, Card, Chip, Pill, ProgressBar, Screen, SectionTitle, formatSeconds, type IconName } from '@/components/ui';
import { COLORS, PROGRAM_LENGTHS, programLength, skillMeta } from '@/constants/options';
import { CAMERA_EXERCISES, CAMERA_MAP } from '@/data/cameraExercises';
import { DRILL_MAP } from '@/data/drills';
import { useAppState } from '@/hooks/useAppState';
import { useStartWorkout } from '@/hooks/useStartWorkout';
import { useAuth } from '@/hooks/useAuth';
import { checkStyle, testStatus, testsFor } from '@/lib/improvement';
import { planSeconds } from '@/lib/sessionGenerator';
import { whyDrill } from '@/lib/tailor';
import { assessmentChanges, levelName, levelScore, minWeeks, nextDay, planFor, regimenProgress } from '@/lib/trainer';
import type { Regimen, RegimenDay, SessionPlan } from '@/lib/types';

const CHALLENGE_LABEL = { easy: 'Ease in', balanced: 'Balanced', hard: 'Push' } as const;

export default function Coach() {
  const { profiles } = useAppState();
  // Someone else playing starts every page over.
  return <CoachPage key={profiles.active} />;
}

function CoachPage() {
  const { trainer, settings, setSettings, saveAssessment, changeProgramLength, saveTests, progress, resetTrainer, ready, me } = useAppState();
  const startWorkout = useStartWorkout();
  const [quiz, setQuiz] = useState<'none' | 'first' | 'retake'>('none');
  const [selected, setSelected] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [block, setBlock] = useState<number | null>(null);
  const [editLength, setEditLength] = useState(false);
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
            <TabHeader eyebrow="Personal coach" title="Your own trainer, anywhere" subtitle="Answer a few quick questions and get a program built around your position, height, weight, level, goals, space and schedule." />
            {[
              ['clipboard', '4 weeks to 4 years: Foundations → Build → Push → Test'],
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
            <FormCoachCard />
            <MyVideosCard />
            <AccountRow />
          </>
        ) : (
          <Quiz
            retake={retake}
            programDone={!today}
            initial={{ ...(retake && latest ? { ...latest, weeks: regimen?.weeks ?? latest.weeks ?? 4 } : {}), ...(me.position ? { position: me.position, role: me.role } : {}) }}
            initialName={me.name}
            body={settings.body}
            onBody={(body) => setSettings({ body })}
            onCancel={profile ? () => setQuiz('none') : () => setQuiz('none')}
            onDone={(a, name, newProgram) => {
              saveAssessment(a, name, newProgram);
              if (!newProgram && a.weeks) changeProgramLength(a.weeks);
              setSelected(null);
              setBlock(null);
              setQuiz('none');
            }}
          />
        )}
      </Screen>
    );
  }

  if (testing && latest) {
    // Long programs pair the tests with the full check-in, except on day one when it was just answered.
    const review = checkStyle(regimen.weeks).fullCheckIn && !testStatus(regimen, profile.tests).first && testStatus(regimen, profile.tests).due;
    const previous = new Map((profile.tests ?? []).map((t) => [t.testId, t.value]));
    return (
      <Screen>
        <TestRunner
          tests={testsFor(regimen.weeks, regimen.assessment ?? latest)}
          previous={previous}
          onCancel={() => setTesting(false)}
          onDone={(scores) => {
            saveTests(scores);
            setTesting(false);
            if (review && scores.length > 0) setQuiz('retake');
          }}
        />
      </Screen>
    );
  }

  const { done, total } = regimenProgress(regimen);
  // Long programs show one 4-week block at a time, starting with the current one.
  const blocks = Math.ceil(regimen.weeks / 4);
  const shownBlock = Math.min(blocks - 1, block ?? Math.floor(((today?.week ?? regimen.weeks) - 1) / 4));
  const firstWeek = shownBlock * 4 + 1;
  const lastWeek = Math.min(regimen.weeks, firstWeek + 3);
  const lvl = latest ? levelName(levelScore(latest)) : '';
  const changes = first && latest && profile.assessments.length > 1 ? assessmentChanges(first, latest) : [];
  const complete = done === total;

  return (
    <Screen>
      <TabHeader eyebrow={`Personal coach · ${lvl}`} title={me.name ? `Let’s go, ${me.name}!` : 'Your program'} />

      <Card className="gap-2">
        <View className="flex-row items-center justify-between">
          <Text className="text-sm font-bold text-white">Program length: {programLength(regimen.weeks)}</Text>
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
        {editLength ? (
          <View className="gap-2 pt-1">
            <Text className="text-xs text-ink-soft">Days you’ve finished are always kept.</Text>
            {PROGRAM_LENGTHS.map((l) => (
              <Chip
                key={l.weeks}
                label={l.label}
                detail={l.detail}
                role="radio"
                selected={l.weeks === regimen.weeks}
                disabled={l.weeks < minWeeks(regimen)}
                onPress={() => {
                  changeProgramLength(l.weeks);
                  setSelected(null);
                  setBlock(null);
                  setEditLength(false);
                }}
              />
            ))}
            <Button label="Cancel" variant="ghost" onPress={() => setEditLength(false)} />
          </View>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => setEditLength(true)} hitSlop={8} className="self-start pt-1">
            <Text className="text-xs font-semibold text-pitch">Change program length</Text>
          </Pressable>
        )}
      </Card>

      {complete ? (
        <FadeIn>
          <Card className="items-center gap-2 border-pitch">
            <Ionicons name="trophy" size={36} color={COLORS.amber} />
            <Text className="text-lg font-black text-white">Program complete! 🎉</Text>
            <Text className="text-center text-sm text-slate-300">Take your final tests below, then check in to build your next program, or make this one longer above.</Text>
            <Button label="Check in & build next program" icon="sparkles" onPress={() => setQuiz('retake')} />
          </Card>
        </FadeIn>
      ) : (
        shown && <DayCard regimen={regimen} day={shown} isToday={shown.id === today?.id} onStart={startWorkout} />
      )}

      <ImprovementCard regimen={regimen} results={profile.tests} formChecks={progress.formChecks} onTest={() => setTesting(true)} />

      {latest && <MadeForYou regimen={regimen} latest={latest} />}

      {/* Calendar */}
      <Card className="gap-2">
        <SectionTitle right={<Text className="text-xs text-ink-soft">Tap a day</Text>}>Schedule</SectionTitle>
        {blocks > 1 && (
          <View className="flex-row items-center justify-between">
            <BlockArrow icon="chevron-back" label="Earlier weeks" disabled={shownBlock === 0} onPress={() => setBlock(shownBlock - 1)} />
            <Text className="text-xs font-semibold text-white">
              Weeks {firstWeek}–{lastWeek} of {regimen.weeks}
            </Text>
            <BlockArrow icon="chevron-forward" label="Later weeks" disabled={shownBlock === blocks - 1} onPress={() => setBlock(shownBlock + 1)} />
          </View>
        )}
        {Array.from({ length: lastWeek - firstWeek + 1 }, (_, k) => {
          const wi = firstWeek - 1 + k;
          const days = regimen.days.filter((d) => d.week === wi + 1);
          return (
            <View key={wi} className="flex-row items-center gap-2">
              <Text className="w-16 text-[11px] font-bold text-ink-soft">Week {wi + 1}</Text>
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
        <FormCoachCard />
        <MyVideosCard />
        <AssessmentCard formChecks={progress.formChecks} />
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
            {profile.assessments.length > 1 ? 'No changes in your self-tests yet. Keep going!' : 'A check-in compares your level now with when you started. It suits longer programs best, because levels take time to change.'}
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

function BlockArrow({ icon, label, disabled, onPress }: { icon: IconName; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} hitSlop={8} className={`rounded-lg bg-ink-line p-2 ${disabled ? 'opacity-30' : 'active:opacity-80'}`}>
      <Ionicons name={icon} size={16} color={COLORS.white} />
    </Pressable>
  );
}

function DayCard({ regimen, day, isToday, onStart }: { regimen: Regimen; day: RegimenDay; isToday: boolean; onStart: (plan: SessionPlan) => void }) {
  const plan = useMemo(() => planFor(regimen, day), [regimen, day]);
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
              {formatSeconds(planSeconds(plan))} · {plan.blocks.length} drills · {CHALLENGE_LABEL[day.challenge]}
            </Text>
          </View>
          {day.completedAt ? <Ionicons name="checkmark-circle" size={28} color={COLORS.pitch} /> : <Ionicons name="calendar" size={24} color={COLORS.pitch} />}
        </View>
        <View className="flex-row flex-wrap gap-1.5">
          {day.focus.map((s) => (
            <Pill key={s} label={`Focus: ${skillMeta(s).label}`} color={COLORS.sky} />
          ))}
        </View>
        {plan.blocks.map((b, i) => (
          <Pressable key={i} onPress={() => router.push({ pathname: '/drill/[id]', params: { id: b.drillId } })} className="flex-row items-center gap-2">
            <Text className="w-5 text-xs font-black text-pitch">{i + 1}</Text>
            <View className="flex-1 flex-row flex-wrap items-baseline gap-x-2">
              <Text className="text-sm text-slate-200">{DRILL_MAP[b.drillId]?.name}</Text>
              {whyDrill(b.drillId, plan.tailor) && <Text className="text-[11px] font-semibold text-sky-300">{whyDrill(b.drillId, plan.tailor)}</Text>}
            </View>
            <Text className="text-[11px] text-ink-soft">
              {b.sets}×{b.workSeconds}s
            </Text>
          </Pressable>
        ))}
        <Button label={day.completedAt ? 'Train it again' : 'Start workout'} icon="play" onPress={() => onStart(plan)} />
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

function FormCoachCard() {
  return (
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/camera/form')}
        className="flex-row items-center gap-3 rounded-2xl border border-pitch bg-pitch/10 p-4 active:opacity-80"
      >
        <Ionicons name="cube" size={30} color={COLORS.pitch} />
        <View className="flex-1">
          <Text className="text-base font-bold text-white">3D form coach</Text>
          <Text className="text-xs leading-4 text-slate-300">Record a shot, jump, squat, run or juggle. See it as a 3D model of you and get it critiqued for your height, weight, build and stronger foot.</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={COLORS.pitch} />
      </Pressable>
  );
}
