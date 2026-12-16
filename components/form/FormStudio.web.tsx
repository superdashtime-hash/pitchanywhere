import { router, Stack } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FadeIn } from '@/components/anim';
import { Ionicons } from '@/components/Icon';
import { Button, Card, Header, Pill, Screen, SectionTitle, type IconName } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { DRILL_MAP } from '@/data/drills';
import { useAppState } from '@/hooks/useAppState';
import { applyCameraSettings } from '@/hooks/useCameraSettings';
import { J, heightText, weightText } from '@/lib/form/body';
import type { Finding, Report } from '@/lib/form/critique';
import { formCheckId, MOVE_MAP, MOVES, type Move, type MoveId } from '@/lib/form/moves';
import { KEEP, loadRecordings, saveRecordings, type Recording } from '@/lib/form/store';
import { enterFullscreen, exitFullscreen } from '@/lib/fullscreen';
import { readCameraSettings } from '@/lib/pose/cameraOptions';
import { formCheckXp, localDate } from '@/lib/progress';
import type { AgeGroup, BodyProfile, Experience, FormCheckLog } from '@/lib/types';

import { BodyForm } from './BodyForm';
import { FormRecorder } from './FormRecorder';
import { FormViewer } from './FormViewer';
import type { Look } from './FormViewer';
import type { StudioGiven, StudioMessage } from './studioMessages';

const scoreColor = (s: number) => (s >= 75 ? COLORS.pitch : s >= 50 ? COLORS.amber : COLORS.rose);
const BUILD_TEXT: Record<BodyProfile['build'], string> = { slim: 'slim', average: 'average build', athletic: 'muscular', broad: 'stocky' };
/** Checks that are seen best from the front; the rest from the side. */
const FROM_FRONT = ['f-knees-in', 'f-even-legs', 'f-arm', 'f-side-lean', 'f-weak-share', 'f-drift', 'f-stand-knee'];
const TRAILS: Record<MoveId, number[]> = { strike: [], juggle: [J.lToe, J.rToe], jump: [J.head], squat: [], run: [J.lAnkle, J.rAnkle] };

const inApp = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('embed') === '1';
function post(msg: StudioMessage) {
  (window as unknown as { ReactNativeWebView?: { postMessage: (s: string) => void } }).ReactNativeWebView?.postMessage(JSON.stringify(msg));
}

type Stage = { at: 'pick' } | { at: 'body'; then?: MoveId } | { at: 'record'; move: Move; foot?: 'left' | 'right'; n: number } | { at: 'view'; id: string; fresh: boolean };

/** Record a movement, turn it into a 3D model of yourself and get it critiqued. */
export function FormStudio() {
  const { settings, setSettings, trainer, logFormCheck, ready } = useAppState();
  const [embed, setEmbed] = useState(false);
  const [given, setGiven] = useState<{ experience?: Experience; age?: AgeGroup }>({});
  const [all, setAll] = useState<Recording[] | null>(null);
  const [stage, setStage] = useState<Stage>({ at: 'pick' });
  const body = settings.body;
  const assessments = trainer.profile?.assessments;
  const answers = assessments?.[assessments.length - 1];
  const experience = given.experience ?? answers?.experience;

  useEffect(() => {
    void loadRecordings().then(setAll);
    if (!inApp()) return;
    // Inside the Android app: it knows the player, this page only does the 3D work.
    setEmbed(true);
    (window as unknown as { __pitchForm?: (g: StudioGiven) => void }).__pitchForm = (g) => {
      if (g.camera) applyCameraSettings(readCameraSettings(g.camera));
      setSettings({ ...(g.body ? { body: g.body } : {}), sound: g.sound ?? true, voice: g.voice ?? false });
      setGiven({ experience: g.experience, age: g.age });
    };
    post({ type: 'pitchanywhere-form', event: 'mounted' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const keep = (next: Recording[]) => {
    setAll(next.slice(0, KEEP));
    void saveRecordings(next);
  };
  const begin = (move: Move, foot?: 'left' | 'right') => {
    enterFullscreen();
    setStage((s) => ({ at: 'record', move, foot, n: s.at === 'record' ? s.n + 1 : 0 }));
  };
  const back = () => {
    if (stage.at !== 'pick') return setStage({ at: 'pick' });
    if (embed) post({ type: 'pitchanywhere-form', event: 'close' });
    else if (router.canGoBack()) router.back();
    else router.replace('/coach');
  };
  const toDrill = (id: string) => (embed ? post({ type: 'pitchanywhere-form', event: 'drill', id }) : router.push({ pathname: '/drill/[id]', params: { id } }));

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
          onDone={(r, seconds) => {
            exitFullscreen();
            keep([r, ...(all ?? [])]);
            if (r.report.findings.length) {
              const log: FormCheckLog = {
                id: r.id,
                exerciseId: formCheckId(r.move),
                date: localDate(),
                finishedAt: r.at,
                seconds,
                reps: r.report.reps,
                score: r.report.score,
                issues: r.report.findings.filter((f) => f.kind === 'fix').map((f) => ({ id: f.id, count: 1 })),
              };
              if (embed) post({ type: 'pitchanywhere-form', event: 'log', log });
              else logFormCheck(log);
            }
            setStage({ at: 'view', id: r.id, fresh: true });
          }}
        />
      </SafeAreaView>
    );

  const shown = stage.at === 'view' ? all?.find((r) => r.id === stage.id) : undefined;
  return (
    <Screen>
      <Stack.Screen
        options={{
          title: shown ? MOVE_MAP[shown.move].name : '3D form coach',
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
      {!ready || all === null ? null : stage.at === 'body' ? (
        <>
          <Header eyebrow="3D form coach" title="About your body" subtitle="A tall player and a short one shouldn’t move the same way. This sets the size of your 3D model and the goals you’re judged by." />
          <BodyForm
            initial={body}
            age={given.age ?? answers?.age}
            saveLabel={stage.then ? 'Save and continue' : 'Save'}
            onCancel={() => setStage({ at: 'pick' })}
            onSave={(b) => {
              setSettings({ body: b });
              if (embed) post({ type: 'pitchanywhere-form', event: 'body', body: b });
              setStage({ at: 'pick' });
            }}
          />
        </>
      ) : shown ? (
        <Result
          key={shown.id}
          recording={shown}
          fresh={stage.at === 'view' && stage.fresh}
          earlier={all.filter((r) => r.move === shown.move && r.at < shown.at && r.report.findings.length > 0)}
          onAgain={() => begin(MOVE_MAP[shown.move], shown.foot)}
          onDrill={toDrill}
          onDelete={() => {
            keep(all.filter((r) => r.id !== shown.id));
            setStage({ at: 'pick' });
          }}
        />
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
          <View className="gap-2">
            <SectionTitle>Pick a movement</SectionTitle>
            {MOVES.map((m) => (
              <MoveCard key={m.id} move={m} body={body} last={all.find((r) => r.move === m.id && r.report.findings.length > 0)?.report.score} onStart={(foot) => (body ? begin(m, foot) : setStage({ at: 'body', then: m.id }))} />
            ))}
          </View>
          {all.length > 0 && (
            <View className="gap-2">
              <SectionTitle right={<Text className="text-xs text-ink-soft">Latest {KEEP} are kept</Text>}>Your recordings</SectionTitle>
              {all.map((r) => (
                <Pressable
                  key={r.id}
                  accessibilityRole="button"
                  onPress={() => setStage({ at: 'view', id: r.id, fresh: false })}
                  className="flex-row items-center gap-3 rounded-2xl border border-ink-line bg-ink-card p-3 active:opacity-80"
                >
                  <Ionicons name={MOVE_MAP[r.move].icon as IconName} size={22} color={COLORS.pitch} />
                  <View className="flex-1">
                    <Text className="text-sm font-bold text-white">
                      {MOVE_MAP[r.move].name}
                      {r.foot ? ` · ${r.foot} foot` : ''}
                    </Text>
                    <Text className="text-xs text-ink-soft">{new Date(r.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</Text>
                  </View>
                  <Text className="text-lg font-black" style={{ color: r.report.findings.length ? scoreColor(r.report.score) : COLORS.soft }}>
                    {r.report.findings.length ? `${r.report.score}%` : '–'}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
          <Text className="text-xs leading-4 text-ink-soft">
            🔒 Pictures stay in this device’s memory and are thrown away when the model is built. Only the movement is kept, on this device. This is coaching feedback, not medical advice.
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

function Line({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View className="flex-row items-start gap-2">
      <Ionicons name={icon} size={16} color={COLORS.pitch} />
      <Text className="flex-1 text-sm leading-5 text-slate-200">{text}</Text>
    </View>
  );
}

function Result({ recording: r, fresh, earlier, onAgain, onDrill, onDelete }: { recording: Recording; fresh: boolean; earlier: Recording[]; onAgain: () => void; onDrill: (id: string) => void; onDelete: () => void }) {
  const { report, clip } = r;
  const fixes = report.findings.filter((f) => f.kind === 'fix');
  const good = report.findings.filter((f) => f.kind === 'good');
  const [look, setLook] = useState<Look | null>(null);
  const [sure, setSure] = useState(false);
  const kicked = r.move === 'strike' ? (/^left/.test(report.facts[0]?.value ?? '') ? 'left' : 'right') : undefined;
  const trail = useMemo(() => (r.move === 'strike' ? [kicked === 'left' ? J.lAnkle : J.rAnkle] : TRAILS[r.move]), [r.move, kicked]);
  const show = (f: Finding) => {
    setLook({ frame: f.frame, joints: f.joints, good: f.kind === 'good', from: FROM_FRONT.includes(f.id) ? 'front' : 'side', key: Date.now() });
    if (typeof window !== 'undefined') document.getElementById('form-view')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const sameFoot = earlier.find((e) => e.foot === r.foot);
  const otherFoot = r.foot ? earlier.find((e) => e.foot && e.foot !== r.foot) : undefined;

  if (!report.findings.length)
    return (
      <>
        <FormViewer clip={clip} look={null} trail={trail} moments={[]} />
        <Card className="gap-2 border-amber">
          <Text className="text-base font-bold text-white">Nothing to judge yet</Text>
          {report.notes.map((n) => (
            <Text key={n} className="text-sm leading-5 text-slate-200">
              {n}
            </Text>
          ))}
        </Card>
        <Button label="Record again" icon="videocam" onPress={onAgain} />
        <Remove sure={sure} setSure={setSure} onDelete={onDelete} />
      </>
    );

  return (
    <>
      <View className="flex-row items-center gap-4">
        <Text className="text-5xl font-black" style={{ color: scoreColor(report.score) }}>
          {report.score}%
        </Text>
        <View className="flex-1">
          <Text className="text-sm font-bold text-white">
            {report.reps} {report.reps === 1 ? MOVE_MAP[r.move].oneRep : MOVE_MAP[r.move].repLabel}
            {sameFoot ? ` · ${report.score >= sameFoot.report.score ? '▲' : '▼'} ${Math.abs(report.score - sameFoot.report.score)} since last time` : ''}
          </Text>
          <Text className="text-xs text-ink-soft">{fresh ? `+${formCheckXp(report.score)} XP · saved to Progress` : new Date(r.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</Text>
          {otherFoot && (
            <Text className="text-xs text-ink-soft">
              Your {otherFoot.foot} foot scored {otherFoot.report.score}%
            </Text>
          )}
        </View>
      </View>

      <View nativeID="form-view">
        <FormViewer clip={clip} look={look} trail={trail} moments={report.moments} />
      </View>

      {fixes.length > 0 && (
        <View className="gap-2">
          <SectionTitle right={<Text className="text-xs text-ink-soft">Biggest gain first</Text>}>Work on this</SectionTitle>
          {fixes.map((f, i) => (
            <FadeIn key={f.id} delay={i * 70}>
              <FindingCard f={f} onShow={() => show(f)} onDrill={onDrill} />
            </FadeIn>
          ))}
        </View>
      )}
      {good.length > 0 && (
        <View className="gap-2">
          <SectionTitle>{fixes.length ? 'What you do well' : 'Everything looks good'}</SectionTitle>
          {good.map((f) => (
            <FindingCard key={f.id} f={f} onShow={() => show(f)} onDrill={onDrill} />
          ))}
        </View>
      )}
      <Facts facts={report.facts} />
      {report.notes.length > 0 && (
        <Card className="gap-2">
          {report.notes.map((n) => (
            <Line key={n} icon="information-circle-outline" text={n} />
          ))}
        </Card>
      )}
      <Text className="text-xs leading-4 text-ink-soft">
        Measured with one camera at {clip.seenFps} pictures a second, so angles can be off by 5 to 10 degrees, more for parts that point at the camera. Compare your own recordings rather than single numbers. Coaching feedback, not medical advice.
      </Text>
      <Button label="Record again" icon="videocam" onPress={onAgain} />
      <Remove sure={sure} setSure={setSure} onDelete={onDelete} />
    </>
  );
}

function FindingCard({ f, onShow, onDrill }: { f: Finding; onShow: () => void; onDrill: (id: string) => void }) {
  const fix = f.kind === 'fix';
  const drill = f.drillId ? DRILL_MAP[f.drillId] : undefined;
  return (
    <View className="gap-1.5 rounded-2xl border border-ink-line bg-ink-card p-3">
      <View className="flex-row items-center gap-2">
        <Ionicons name={fix ? 'alert-circle' : 'checkmark-circle'} size={18} color={fix ? COLORS.amber : COLORS.pitch} />
        <Text className="flex-1 text-base font-bold text-white">{f.title}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`Show me: ${f.title}`} onPress={onShow} className="flex-row items-center gap-1 rounded-lg bg-ink-line px-2.5 py-1.5 active:opacity-80">
          <Ionicons name="cube-outline" size={14} color={COLORS.white} />
          <Text className="text-xs font-bold text-white">Show me</Text>
        </Pressable>
      </View>
      <Text className="text-xs text-ink-soft">
        You: <Text className="font-bold text-white">{f.value}</Text> · Your goal: {f.goal}
      </Text>
      {f.tip ? <Text className="text-sm leading-5 text-slate-200">{f.tip}</Text> : null}
      {f.why ? <Text className="text-xs leading-4 text-sky">{f.why}</Text> : null}
      {drill && (
        <Pressable accessibilityRole="link" onPress={() => onDrill(drill.id)}>
          <Text className="text-xs font-semibold text-pitch">Practise with: {drill.name} →</Text>
        </Pressable>
      )}
    </View>
  );
}

function Facts({ facts }: { facts: Report['facts'] }) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {facts.map((x) => (
        <View key={x.label} className="min-w-[45%] flex-1 rounded-2xl border border-ink-line bg-ink-card p-3">
          <Text className="text-base font-black text-white">{x.value}</Text>
          <Text className="text-xs text-ink-soft">{x.label}</Text>
        </View>
      ))}
    </View>
  );
}

function Remove({ sure, setSure, onDelete }: { sure: boolean; setSure: (v: boolean) => void; onDelete: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={() => (sure ? onDelete() : setSure(true))} className="items-center py-2">
      <Text className={`text-xs ${sure ? 'font-bold text-rose' : 'text-ink-soft'}`}>{sure ? 'Tap again to delete this recording' : 'Delete this recording'}</Text>
    </Pressable>
  );
}
