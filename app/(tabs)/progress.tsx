import { Ionicons } from '@/components/Icon';
import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { Button, Card, Header, ProgressBar, Screen, SectionTitle, Stat, formatSeconds } from '@/components/ui';
import { categoryMeta, COLORS, skillMeta } from '@/constants/options';
import { DRILL_MAP } from '@/data/drills';
import { CAMERA_MAP, ISSUE_ADVICE } from '@/data/cameraExercises';
import { FORM_ISSUES, moveOfCheck } from '@/lib/form/moves';
import { AccountButton } from '@/components/AccountButton';
import { AssessmentCard } from '@/components/camera/AssessmentCard';
import { CameraRun, type RunResult } from '@/components/camera/CameraRun';
import { TouchMap } from '@/components/camera/TouchMap';
import { addStats } from '@/lib/ball/touches';
import { unlockAudio } from '@/lib/feedback';
import { enterFullscreen } from '@/lib/fullscreen';
import { challengeTracking } from '@/lib/pose/workout';
import { BADGES, TIERS, type Challenge } from '@/data/skillTree';
import { useAppState } from '@/hooks/useAppState';
import { computeStreaks, currentTier, earnedBadges, localDate, skillMeters, totals } from '@/lib/progress';
import { FadeIn } from '@/components/anim';
import { useSaveQuestion } from '@/components/video/SaveQuestion';
import { MyVideosCard, VideoCard } from '@/components/video/VideoCard';
import { uid } from '@/lib/random';
import type { IconName } from '@/components/ui';

export default function Progress() {
  const { progress, completeChallenge, resetProgress, ready, setup, setSetup } = useAppState();
  const [confirmReset, setConfirmReset] = useState(false);
  const [attempt, setAttempt] = useState<Challenge | null>(null);
  const { ask, sheet } = useSaveQuestion();
  const [film, setFilm] = useState('');
  /** After a camera attempt: the result, or a question when only the player knows how it went. */
  const [outcome, setOutcome] = useState<{ id: string; text: string; ask: boolean } | null>(null);

  const onAttempt = (c: Challenge) => ([result]: RunResult[]) => {
    setAttempt(null);
    const { goal, inARow } = challengeTracking(c.id);
    if (!goal) return setOutcome({ id: c.id, text: 'Did you do it?', ask: true });
    if (inARow) {
      const best = result?.summary.ball?.bestStreak ?? 0;
      if (best >= goal) completeChallenge(c.id);
      // Small or soft balls are easy to lose sight of, so the player has the last word.
      return setOutcome(best >= goal ? { id: c.id, text: `${best} in a row. Challenge done!`, ask: false } : { id: c.id, text: `The camera saw ${best} of ${goal} in a row. Did you do it?`, ask: true });
    }
    const reps = result?.summary.reps ?? 0;
    if (reps >= goal) completeChallenge(c.id);
    setOutcome({ id: c.id, text: reps >= goal ? `${reps} in ${result.seconds} seconds. Challenge done!` : `The camera counted ${reps} of ${goal}. Go again!`, ask: false });
  };

  const t = useMemo(() => totals(progress), [progress]);
  const touches = useMemo(() => addStats(progress.sessions.map((s) => s.ball)), [progress.sessions]);
  const streaks = useMemo(() => computeStreaks(progress.sessions), [progress.sessions]);
  const tierInfo = useMemo(() => currentTier(progress), [progress]);
  const badges = useMemo(() => earnedBadges(progress), [progress]);
  const meters = useMemo(() => skillMeters(progress), [progress]);
  const weakest = useMemo(() => [...meters].sort((a, b) => a.points - b.points)[0], [meters]);

  // Last 28 days of activity (minutes per local day).
  // Date-dependent UI renders only on the client (static HTML was built on another day).
  const heat = useMemo(() => {
    if (!ready) return [];
    const perDay = new Map<string, number>();
    progress.sessions.forEach((s) => perDay.set(s.date, (perDay.get(s.date) ?? 0) + s.seconds / 60));
    const days: { date: string; minutes: number }[] = [];
    for (let i = 27; i >= 0; i--) {
      const date = localDate(Date.now() - i * 86_400_000);
      days.push({ date, minutes: perDay.get(date) ?? 0 });
    }
    return days;
  }, [progress.sessions, ready]);

  return (
    <Screen>
      {sheet}
      {attempt && (
        <CameraRun
          steps={[{ ...challengeTracking(attempt.id), id: attempt.id, title: attempt.title, how: attempt.detail, repLabel: 'taps', seconds: challengeTracking(attempt.id).seconds ?? null }]}
          film={{ source: 'challenge', group: film, groupTitle: `Challenge: ${attempt.title}` }}
          onDone={onAttempt(attempt)}
          onClose={() => setAttempt(null)}
        />
      )}
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1">
          <Header eyebrow="Progress" title={tierInfo.tier.name} subtitle={tierInfo.tier.tagline} />
        </View>
        <AccountButton />
      </View>

      <View className="flex-row flex-wrap gap-2">
        <Stat label={streaks.trainedToday ? 'Day streak (today ✓)' : 'Day streak'} value={streaks.current} icon="flame" color={COLORS.amber} />
        <Stat label="Total XP" value={t.xp} icon="star" />
        <Stat label="Minutes trained" value={t.minutes} icon="time" color={COLORS.sky} />
        <Stat label={`Sessions · best streak ${streaks.longest}`} value={t.sessions} icon="calendar" color={COLORS.rose} />
      </View>

      <Card className="gap-2">
        <SectionTitle right={<Text className="text-xs text-ink-soft">Last 4 weeks</Text>}>Activity</SectionTitle>
        <View className="min-h-[40px] flex-row flex-wrap gap-1.5">
          {heat.map((d) => {
            const lvl = d.minutes === 0 ? 0 : d.minutes < 10 ? 1 : d.minutes < 25 ? 2 : 3;
            const bg = ['#334155', '#065F46', '#059669', '#10B981'][lvl];
            return (
              <View
                key={d.date}
                accessibilityLabel={`${d.date}: ${Math.round(d.minutes)} minutes`}
                style={{ width: '12.4%', aspectRatio: 1, borderRadius: 6, backgroundColor: bg, borderWidth: d.date === localDate() ? 1.5 : 0, borderColor: COLORS.white }}
              />
            );
          })}
        </View>
      </Card>

      {touches.touches > 0 && (
        <Card className="gap-3">
          <SectionTitle right={<Text className="text-xs text-ink-soft">All workouts</Text>}>Your touches</SectionTitle>
          <TouchMap stats={touches} />
        </Card>
      )}

      <Card className="gap-3">
        <SectionTitle right={<Text className="text-xs text-ink-soft">Lv 0–5</Text>}>Your skills</SectionTitle>
        {meters.map((m, i) => {
          const meta = skillMeta(m.id);
          return (
            <FadeIn key={m.id} delay={i * 40}>
              <View className="gap-1">
                <View className="flex-row items-center gap-2">
                  <Ionicons name={meta.icon as IconName} size={14} color={m.level > 0 ? COLORS.sky : COLORS.soft} />
                  <Text className="flex-1 text-xs font-semibold text-slate-200">{meta.label}</Text>
                  <Text className="text-[11px] font-bold text-sky-300">Lv {m.level}</Text>
                </View>
                <ProgressBar value={m.level >= 5 ? 1 : (m.level + m.toNext) / 5} color={COLORS.sky} />
              </View>
            </FadeIn>
          );
        })}
        {weakest && (
          <Button
            label={`Train your weakest: ${skillMeta(weakest.id).label}`}
            icon="fitness"
            variant="secondary"
            onPress={() => {
              setSetup({ ...setup, focus: [weakest.id] });
              router.navigate('/');
            }}
          />
        )}
        <Text className="text-[11px] text-ink-soft">Every completed drill adds a point to each skill it trains.</Text>
      </Card>

      <AssessmentCard formChecks={progress.formChecks} />

      {/* Skill progression tree */}
      <View className="gap-2">
        <SectionTitle>Skill tree</SectionTitle>
        {TIERS.map((tier, i) => {
          const unlocked = i <= tierInfo.index;
          const isCurrent = i === tierInfo.index;
          return (
            <View key={tier.id} className="flex-row gap-3">
              <View className="items-center">
                <View
                  className="h-12 w-12 items-center justify-center rounded-full border-2"
                  style={{ borderColor: unlocked ? COLORS.pitch : COLORS.line, backgroundColor: isCurrent ? COLORS.pitch : unlocked ? '#064E3B' : COLORS.card }}
                >
                  <Ionicons name={(unlocked ? tier.icon : 'lock-closed') as never} size={22} color={isCurrent ? COLORS.ink : unlocked ? COLORS.pitch : COLORS.soft} />
                </View>
                {i < TIERS.length - 1 && <View style={{ width: 3, flex: 1, minHeight: 24, backgroundColor: i < tierInfo.index ? COLORS.pitch : COLORS.line }} />}
              </View>
              <View className={`mb-3 flex-1 gap-2 rounded-2xl border p-3 ${isCurrent ? 'border-pitch bg-pitch/10' : 'border-ink-line bg-ink-card'}`}>
                <View className="flex-row items-center justify-between">
                  <Text className={`text-base font-bold ${unlocked ? 'text-white' : 'text-ink-soft'}`}>{tier.name}</Text>
                  <Text className="text-[11px] text-ink-soft">
                    {tier.minXp} XP · {tier.minSessions} sessions
                  </Text>
                </View>
                <Text className="text-xs text-ink-soft">{tier.tagline}</Text>
                {isCurrent && tierInfo.next && (
                  <View className="gap-1">
                    <ProgressBar value={tierInfo.progressToNext} />
                    <Text className="text-[11px] text-ink-soft">
                      Next: {tierInfo.next.name}, needs {Math.max(0, tierInfo.next.minXp - t.xp)} more XP and {Math.max(0, tierInfo.next.minSessions - t.sessions)} more sessions
                    </Text>
                  </View>
                )}
                {tier.challenges.map((c) => {
                  const done = progress.completedChallenges.includes(c.id);
                  return (
                    <View key={c.id} className="gap-2">
                    <View className="flex-row items-center gap-2">
                    <Pressable
                      disabled={!unlocked || done}
                      onPress={() => completeChallenge(c.id)}
                      accessibilityRole="checkbox"
                      aria-checked={done}
                      aria-disabled={!unlocked}
                      className={`flex-1 flex-row items-start gap-2 rounded-xl p-2 ${unlocked ? 'bg-ink/60' : 'opacity-50'}`}
                    >
                      <Ionicons name={done ? 'checkmark-circle' : unlocked ? 'ellipse-outline' : 'lock-closed-outline'} size={18} color={done ? COLORS.pitch : COLORS.soft} />
                      <View className="flex-1">
                        <Text className={`text-sm font-semibold ${done ? 'text-pitch' : 'text-white'}`}>{c.title}</Text>
                        <Text className="text-xs text-ink-soft">{c.detail}</Text>
                      </View>
                      <Text className="text-xs font-bold text-amber">+{c.xp}</Text>
                    </Pressable>
                    {unlocked && !done && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Try ${c.title} on camera`}
                        onPress={() =>
                          ask(() => {
                            unlockAudio();
                            enterFullscreen();
                            setOutcome(null);
                            setFilm(uid('film'));
                            setAttempt(c);
                          })
                        }
                        className="h-11 w-11 items-center justify-center rounded-xl bg-pitch active:opacity-80"
                      >
                        <Ionicons name="videocam" size={18} color={COLORS.ink} />
                      </Pressable>
                    )}
                    </View>
                    {outcome?.id === c.id && <VideoCard group={film} />}
                    {outcome?.id === c.id && (
                      <View className="flex-row items-center gap-2 px-2">
                        <Text className="flex-1 text-sm font-semibold text-pitch">{outcome.text}</Text>
                        {outcome.ask && (
                          <>
                            <Button
                              label="Yes!"
                              onPress={() => {
                                completeChallenge(c.id);
                                setOutcome(null);
                              }}
                            />
                            <Button label="Not yet" variant="secondary" onPress={() => setOutcome(null)} />
                          </>
                        )}
                      </View>
                    )}
                    </View>
                  );
                })}
              </View>
            </View>
          );
        })}
        <Text className="text-xs text-ink-soft">Try a challenge on camera, or tap it once you’ve nailed it to claim its XP.</Text>
      </View>

      <View className="gap-2">
        <SectionTitle right={<Text className="text-xs text-ink-soft">{badges.size}/{BADGES.length}</Text>}>Badges</SectionTitle>
        <View className="flex-row flex-wrap gap-2">
          {BADGES.map((b) => {
            const got = badges.has(b.id);
            return (
              <View key={b.id} className={`w-[48%] flex-row items-center gap-2 rounded-xl border p-2.5 ${got ? 'border-amber/50 bg-amber/10' : 'border-ink-line bg-ink-card opacity-60'}`}>
                <Ionicons name={(got ? b.icon : `${b.icon}-outline`) as never} size={22} color={got ? COLORS.amber : COLORS.soft} />
                <View className="flex-1">
                  <Text className={`text-xs font-bold ${got ? 'text-white' : 'text-slate-300'}`}>{b.name}</Text>
                  <Text className="text-[10px] leading-3 text-ink-soft">{b.detail}</Text>
                </View>
              </View>
            );
          })}
        </View>
      </View>

      <MyVideosCard />

      {(progress.formChecks ?? []).length > 0 && (
        <View className="gap-2">
          <SectionTitle right={<Text className="text-xs text-ink-soft">Camera coach</Text>}>Form checks</SectionTitle>
          {[...(progress.formChecks ?? [])]
            .reverse()
            .slice(0, 8)
            .map((f) => {
              const in3d = moveOfCheck(f.exerciseId);
              const ex = in3d ? { name: `3D: ${in3d.name}`, repLabel: in3d.repLabel } : CAMERA_MAP[f.exerciseId];
              const color = f.score >= 80 ? COLORS.pitch : f.score >= 55 ? COLORS.amber : COLORS.rose;
              return (
                <Pressable
                  key={f.id}
                  onPress={() => (in3d ? router.push('/camera/form') : router.push({ pathname: '/camera/[id]', params: { id: f.exerciseId } }))}
                  className="flex-row items-center gap-3 rounded-2xl border border-ink-line bg-ink-card p-3"
                >
                  <View className="h-11 w-11 items-center justify-center rounded-full border-2" style={{ borderColor: color }}>
                    <Text className="text-sm font-black" style={{ color }}>
                      {f.score}
                    </Text>
                  </View>
                  <View className="flex-1">
                    <Text className="text-sm font-bold text-white">{ex?.name ?? f.exerciseId}</Text>
                    <Text className="text-xs text-ink-soft">
                      {f.date} · {f.reps} {ex?.repLabel ?? 'reps'}
                      {f.issues.length > 0 ? ` · work on: ${ISSUE_ADVICE[f.issues[0].id]?.title ?? FORM_ISSUES[f.issues[0].id] ?? f.issues[0].id}` : ' · clean form'}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
        </View>
      )}

      <View className="gap-2">
        <SectionTitle>Recent sessions</SectionTitle>
        {progress.sessions.length === 0 && <Text className="text-sm text-ink-soft">No sessions yet. Your first one is a hallway away.</Text>}
        {[...progress.sessions]
          .reverse()
          .slice(0, 10)
          .map((s) => (
            <Card key={s.id} className="gap-1 p-3">
              <View className="flex-row items-center justify-between">
                <Text className="text-sm font-bold text-white">{s.date}</Text>
                <Text className="text-xs font-bold text-pitch">+{s.xp} XP</Text>
              </View>
              <Text className="text-xs text-ink-soft">
                {formatSeconds(s.seconds)} · {s.reps} reps · {s.drillIds.length} drill{s.drillIds.length === 1 ? '' : 's'}
              </Text>
              <View className="flex-row flex-wrap gap-1">
                {s.drillIds.map((id, i) => {
                  const d = DRILL_MAP[id];
                  if (!d) return null;
                  return (
                    <Text key={`${id}-${i}`} className="text-[11px]" style={{ color: categoryMeta(d.category).color }}>
                      • {d.name}
                    </Text>
                  );
                })}
              </View>
            </Card>
          ))}
      </View>

      {confirmReset ? (
        <Card className="gap-2 border-rose">
          <Text className="text-sm text-white">Erase all streaks, XP, badges and saved drills on this device? Your videos stay; you delete those in My videos and 3D.</Text>
          <View className="flex-row gap-2">
            <Button className="flex-1" label="Cancel" variant="secondary" onPress={() => setConfirmReset(false)} />
            <Button
              className="flex-1"
              label="Erase"
              variant="danger"
              onPress={() => {
                resetProgress();
                setConfirmReset(false);
              }}
            />
          </View>
        </Card>
      ) : (
        <Button label="Reset progress" icon="trash-outline" variant="ghost" onPress={() => setConfirmReset(true)} />
      )}
    </Screen>
  );
}
