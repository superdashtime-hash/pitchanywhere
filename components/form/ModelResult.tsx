import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FadeIn } from '@/components/anim';
import { Ionicons } from '@/components/Icon';
import { Card, SectionTitle, type IconName } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { DRILL_MAP } from '@/data/drills';
import { J } from '@/lib/form/body';
import type { Finding, Report } from '@/lib/form/critique';
import { FILMS, type FilmKind } from '@/lib/form/moves';
import type { Recording } from '@/lib/form/store';

import { FormViewer } from './FormViewer';
import type { Look } from './FormViewer';

export const scoreColor = (s: number) => (s >= 75 ? COLORS.pitch : s >= 50 ? COLORS.amber : COLORS.rose);
/** Checks that are seen best from the front; the rest from the side. */
const FROM_FRONT = ['f-knees-in', 'f-even-legs', 'f-arm', 'f-side-lean', 'f-weak-share', 'f-drift', 'f-stand-knee', 'f-hop-still', 'f-hop-width', 'f-stance-wide', 'f-hips-level', 'f-sway'];
const FEET = [J.lAnkle, J.rAnkle];
const TRAILS: Record<FilmKind, number[]> = {
  strike: [], juggle: [J.lToe, J.rToe], jump: [J.head], squat: [], run: FEET, quick: FEET, skater: [J.head], stance: [], balance: [J.head], plank: [], free: FEET,
};

interface Props {
  recording: Recording;
  /** Judged earlier recordings of the same movement, newest first. */
  earlier: { score: number; foot?: 'left' | 'right' }[];
  /** Under the score. */
  subtitle: string;
  onDrill: (id: string) => void;
}

/** Web only. The 3D model with everything that was measured on it. */
export function ModelResult({ recording: r, earlier, subtitle, onDrill }: Props) {
  const { report, clip } = r;
  const fixes = report.findings.filter((f) => f.kind === 'fix');
  const good = report.findings.filter((f) => f.kind === 'good');
  const [look, setLook] = useState<Look | null>(null);
  const kicked = r.kind === 'strike' ? (/^left/.test(report.facts[0]?.value ?? '') ? 'left' : 'right') : undefined;
  const trail = useMemo(() => (r.kind === 'strike' ? [kicked === 'left' ? J.lAnkle : J.rAnkle] : TRAILS[r.kind]), [r.kind, kicked]);
  const show = (f: Finding) => {
    setLook({ frame: f.frame, joints: f.joints, good: f.kind === 'good', from: FROM_FRONT.includes(f.id) ? 'front' : 'side', key: Date.now() });
    if (typeof window !== 'undefined') document.getElementById('form-view')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const sameFoot = earlier.find((e) => e.foot === r.foot);
  const otherFoot = r.foot ? earlier.find((e) => e.foot && e.foot !== r.foot) : undefined;
  const { repLabel, oneRep } = FILMS[r.kind];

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
            {report.reps} {report.reps === 1 ? oneRep : repLabel}
            {sameFoot ? ` · ${report.score >= sameFoot.score ? '▲' : '▼'} ${Math.abs(report.score - sameFoot.score)} since last time` : ''}
          </Text>
          <Text className="text-xs text-ink-soft">{subtitle}</Text>
          {otherFoot && (
            <Text className="text-xs text-ink-soft">
              Your {otherFoot.foot} foot scored {otherFoot.score}%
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

export function Line({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View className="flex-row items-start gap-2">
      <Ionicons name={icon} size={16} color={COLORS.pitch} />
      <Text className="flex-1 text-sm leading-5 text-slate-200">{text}</Text>
    </View>
  );
}
