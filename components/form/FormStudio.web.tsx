import { Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ionicons } from '@/components/Icon';
import { Button, Card, Header, Pill, Screen, SectionTitle, type IconName } from '@/components/ui';
import { useSaveQuestion } from '@/components/video/SaveQuestion';
import { TakeView, VideoRow } from '@/components/video/TakeView';
import { MyVideosCard } from '@/components/video/VideoCard';
import { COLORS } from '@/constants/options';
import { heightText, weightText } from '@/lib/form/body';
import { formCheckId, MOVE_MAP, MOVES, type Move, type MoveId } from '@/lib/form/moves';
import type { Recording } from '@/lib/form/store';
import { enterFullscreen, exitFullscreen } from '@/lib/fullscreen';
import { formCheckXp, localDate } from '@/lib/progress';
import type { BodyProfile, FormCheckLog } from '@/lib/types';
import type { VideoInfo } from '@/lib/video/library';
import { listVideos, saveModel, storageProblem, watchVideos } from '@/lib/video/store';

import { BodyForm } from './BodyForm';
import { FormRecorder } from './FormRecorder';
import { MotionLab } from './MotionLab';
import { Line, scoreColor } from './ModelResult';
import { useStudioHost } from './studioHost';

const BUILD_TEXT: Record<BodyProfile['build'], string> = { slim: 'slim', average: 'average build', athletic: 'muscular', broad: 'stocky' };

type Stage = { at: 'pick' } | { at: 'live' } | { at: 'body'; then?: MoveId } | { at: 'record'; move: Move; foot?: 'left' | 'right'; n: number } | { at: 'view'; info: VideoInfo; made?: Recording };

/** Record a movement, turn it into a 3D model of yourself and get it critiqued. */
export function FormStudio() {
  const host = useStudioHost();
  const { embed, body, experience } = host;
  const { ask, sheet } = useSaveQuestion(host.age);
  const [all, setAll] = useState<VideoInfo[] | null>(null);
  const [stage, setStage] = useState<Stage>({ at: 'pick' });
  const [problem, setProblem] = useState('');

  const load = useCallback(
    () =>
      listVideos().then(setAll, (e) => {
        setAll([]);
        setProblem(storageProblem(e));
      }),
    [],
  );
  useEffect(() => {
    void load();
    return watchVideos(() => void load());
  }, [load]);

  const begin = (move: Move, foot?: 'left' | 'right') =>
    ask((save) => {
      if (!save) return setProblem('3D needs your recording to be saved as a video, so it can’t start without your OK. The other camera checks work without saving.');
      setProblem('');
      enterFullscreen();
      setStage((s) => ({ at: 'record', move, foot, n: s.at === 'record' ? s.n + 1 : 0 }));
    }, true);
  const back = () => (stage.at !== 'pick' ? setStage({ at: 'pick' }) : host.close());

  if (stage.at === 'live')
    return (
      <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-black">
        <Stack.Screen options={{ title: 'Live 3D', headerShown: false }} />
        <MotionLab body={body} inApp={embed} onClose={() => setStage({ at: 'pick' })} />
      </SafeAreaView>
    );

  if (stage.at === 'record' && body)
    return (
      <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-black">
        <Stack.Screen options={{ title: stage.move.name, headerShown: false }} />
        <FormRecorder
          key={stage.n}
          move={stage.move}
          foot={stage.foot}
          body={body}
          experience={experience}
          onCancel={() => {
            exitFullscreen();
            setStage({ at: 'pick' });
          }}
          onDone={(r, info, seconds) => {
            exitFullscreen();
            const part = { from: info.standUntil ?? 0, to: info.ms };
            saveModel(info, { clip: r.clip, report: r.report }, part).catch((e) => setProblem(storageProblem(e)));
            if (r.report.findings.length) {
              const log: FormCheckLog = {
                id: r.id,
                exerciseId: formCheckId(stage.move.id),
                date: localDate(),
                finishedAt: r.at,
                seconds,
                reps: r.report.reps,
                score: r.report.score,
                issues: r.report.findings.filter((f) => f.kind === 'fix').map((f) => ({ id: f.id, count: 1 })),
              };
              host.log(log);
            }
            setStage({ at: 'view', info, made: r });
          }}
        />
      </SafeAreaView>
    );

  const shown = stage.at === 'view' ? (all?.find((v) => v.id === stage.info.id) ?? stage.info) : undefined;
  const made = stage.at === 'view' ? stage.made : undefined;
  const mine = (all ?? []).filter((v) => v.source === 'form').sort((x, y) => y.at - x.at);
  return (
    <Screen>
      <Stack.Screen
        options={{
          title: shown ? shown.title : '3D form coach',
          headerShown: !embed,
          headerLeft: () => (
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} className="pr-3">
              <Ionicons name="chevron-back" size={24} color={COLORS.white} />
            </Pressable>
          ),
        }}
      />
      {embed && stage.at !== 'pick' && (
        <Pressable accessibilityRole="button" onPress={back} hitSlop={8} className="flex-row items-center gap-1 self-start">
          <Ionicons name="chevron-back" size={18} color={COLORS.pitch} />
          <Text className="text-sm font-semibold text-pitch">All movements</Text>
        </Pressable>
      )}
      {sheet}
      {problem !== '' && (
        <Card className="border-amber">
          <Text className="text-sm leading-5 text-white">{problem}</Text>
        </Card>
      )}
      {!host.ready || all === null ? null : stage.at === 'body' ? (
        <>
          <Header eyebrow="3D form coach" title="About your body" subtitle="A tall player and a short one shouldn’t move the same way. This sets the size of your 3D model and the goals you’re judged by." />
          <BodyForm
            initial={body}
            age={host.age}
            saveLabel={stage.then ? 'Save and continue' : 'Save'}
            onCancel={() => setStage({ at: 'pick' })}
            onSave={(b) => {
              host.saveBody(b);
              setStage({ at: 'pick' });
            }}
          />
        </>
      ) : shown ? (
        <>
          <TakeView
            key={shown.id}
            info={shown}
            all={all}
            host={host}
            made={made}
            subtitle={made?.report.findings.length ? `+${formCheckXp(made.report.score)} XP · saved to Progress` : undefined}
            onGone={() => setStage({ at: 'pick' })}
          />
          <Button label="Record again" icon="videocam" onPress={() => begin(MOVE_MAP[shown.kind as MoveId] ?? MOVES[0], shown.foot)} />
        </>
      ) : (
        <>
          <Header eyebrow="3D form coach" title="See yourself in 3D" subtitle="Record a movement. The app builds a 3D model with your size and proportions, then shows you what to fix, moment by moment." />
          {body ? (
            <Card className="flex-row items-center gap-3">
              <Ionicons name="body" size={26} color={COLORS.pitch} />
              <View className="flex-1">
                <Text className="text-sm font-bold text-white">
                  {heightText(body)} · {weightText(body.weightKg, body)} · {BUILD_TEXT[body.build]}
                </Text>
                <Text className="text-xs text-ink-soft">{body.foot === 'both' ? 'Two-footed' : `${body.foot === 'left' ? 'Left' : 'Right'}-footed`}</Text>
              </View>
              <Pressable accessibilityRole="button" onPress={() => setStage({ at: 'body' })} hitSlop={8}>
                <Text className="text-sm font-semibold text-pitch">Change</Text>
              </Pressable>
            </Card>
          ) : (
            <Card className="gap-3 border-pitch/60">
              <Text className="text-base font-bold text-white">First, tell me about your body</Text>
              <Text className="text-sm leading-5 text-slate-200">Height, weight, build and stronger foot. It takes half a minute and makes both the model and the advice fit you.</Text>
              <Button label="Fill it in" icon="body" onPress={() => setStage({ at: 'body', then: 'strike' })} />
            </Card>
          )}
          <Pressable accessibilityRole="button" onPress={() => setStage({ at: 'live' })} className="flex-row items-center gap-3 rounded-2xl border border-pitch bg-pitch/10 p-4 active:opacity-80">
            <Ionicons name="cube" size={30} color={COLORS.pitch} />
            <View className="flex-1">
              <Text className="text-base font-bold text-white">Live 3D</Text>
              <Text className="text-xs leading-4 text-slate-200">Watch your 3D model move with you, from the camera or a video. Record it and replay it slowly from any side.</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.pitch} />
          </Pressable>
          <View className="gap-2">
            <SectionTitle>Pick a movement</SectionTitle>
            {MOVES.map((m) => (
              <MoveCard key={m.id} move={m} body={body} last={mine.find((v) => v.kind === m.id && v.model?.judged)?.model?.score} onStart={(foot) => (body ? begin(m, foot) : setStage({ at: 'body', then: m.id }))} />
            ))}
          </View>
          {mine.length > 0 && (
            <View className="gap-2">
              <SectionTitle>Your recordings</SectionTitle>
              {mine.slice(0, 6).map((v) => (
                <VideoRow key={v.id} v={v} onOpen={() => setStage({ at: 'view', info: v })} />
              ))}
            </View>
          )}
          {!embed && <MyVideosCard />}
          <Text className="text-xs leading-4 text-ink-soft">
            🔒 With your OK, recordings are saved as videos on this device only and kept until you delete them. This is coaching feedback, not medical advice.
          </Text>
        </>
      )}
    </Screen>
  );
}

function MoveCard({ move, body, last, onStart }: { move: Move; body?: BodyProfile; last?: number; onStart: (foot?: 'left' | 'right') => void }) {
  const [open, setOpen] = useState(false);
  const strong = body?.foot === 'left' ? 'left' : 'right';
  const weak = strong === 'left' ? 'right' : 'left';
  const name = (f: 'left' | 'right') => `${f === 'left' ? 'Left' : 'Right'} foot${body && body.foot !== 'both' ? (f === strong ? ' (strong)' : ' (weak)') : ''}`;
  return (
    <View className={`rounded-2xl border bg-ink-card ${open ? 'border-pitch' : 'border-ink-line'}`}>
      <Pressable accessibilityRole="button" aria-expanded={open} onPress={() => setOpen(!open)} className="flex-row items-center gap-3 p-3 active:opacity-80">
        <View className="h-11 w-11 items-center justify-center rounded-xl bg-pitch/15">
          <Ionicons name={move.icon as IconName} size={22} color={COLORS.pitch} />
        </View>
        <View className="flex-1">
          <Text className="text-base font-bold text-white">{move.name}</Text>
          <Text className="text-xs text-ink-soft">{move.summary}</Text>
        </View>
        {last !== undefined && <Pill label={`${last}%`} color={scoreColor(last)} />}
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.soft} />
      </Pressable>
      {open && (
        <View className="gap-3 px-3 pb-3">
          <Line icon="phone-portrait-outline" text={move.film} />
          <Line icon="body-outline" text="Stand tall and still for two seconds first, so it can measure you." />
          <Line icon="footsteps-outline" text={`${move.task} It records for ${move.seconds} seconds.`} />
          {move.oneFoot ? (
            <View className="gap-2">
              {[strong, weak].map((f, i) => (
                <Button key={f} label={name(f as 'left' | 'right')} icon="videocam" variant={i ? 'secondary' : 'primary'} onPress={() => onStart(f as 'left' | 'right')} />
              ))}
            </View>
          ) : (
            <Button label="Record" icon="videocam" onPress={() => onStart()} />
          )}
        </View>
      )}
    </View>
  );
}
