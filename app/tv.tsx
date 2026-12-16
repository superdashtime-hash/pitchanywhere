import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';

import { Ionicons } from '@/components/Icon';
import { PitchDiagram } from '@/components/PitchDiagram';
import { formatSeconds } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { getDrill } from '@/data/drills';
import { useFullscreen } from '@/hooks/useFullscreen';
import { watchCode } from '@/lib/cast/cloud';
import { isCode, newCode, prettyCode } from '@/lib/cast/code';
import { listen } from '@/lib/cast/screens';
import { clockAt, LOST_MS, type CastMessage, type CastTone, type CastView } from '@/lib/cast/view';
import { isFirebaseConfigured } from '@/lib/firebase';
import { canFullscreen, enterFullscreen } from '@/lib/fullscreen';
import { KEYS, loadJSON, saveJSON } from '@/lib/storage';

const WAKE_TAG = 'pitchanywhere-tv';
const TONE: Record<CastTone, string> = { go: COLORS.pitch, rest: COLORS.sky, wait: COLORS.amber };

/** The big-screen side of casting: open this page on a TV, or let the phone open it there. */
export default function Tv() {
  const [mode, setMode] = useState<'screen' | 'window' | 'code' | null>(null);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState(false);
  const [got, setGot] = useState<{ view: CastView; since: number; at: number } | null>(null);
  const [now, setNow] = useState(0);
  const first = useRef(true);

  // Everything about this device is read after mounting, so the static page matches.
  useEffect(() => {
    const link = Platform.OS === 'web' ? new URLSearchParams(window.location.search).get('link') : null;
    setMode(link === 'screen' || link === 'window' ? link : 'code');
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 200);
    const awake = activateKeepAwakeAsync(WAKE_TAG).then(
      () => true,
      () => false,
    );
    return () => {
      clearInterval(id);
      awake.then((ok) => (ok ? deactivateKeepAwake(WAKE_TAG) : undefined)).catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (mode !== 'code') return;
    void loadJSON<unknown>(KEYS.tvScreen, '').then((saved) => {
      const c = typeof saved === 'string' && isCode(saved) ? saved : newCode();
      setCode(c);
      void saveJSON(KEYS.tvScreen, c);
    });
  }, [mode]);

  useEffect(() => {
    const take = (m: CastMessage | null) => {
      const t = Date.now();
      // Only a message that was already waiting can be old. The two clocks may differ, so later ones count as fresh.
      const age = first.current && m ? Math.max(0, t - m.at) : 0;
      first.current = false;
      setProblem(false);
      setNow(t);
      setGot(m && age < LOST_MS ? { view: m.view, since: t - age, at: t } : null);
    };
    if (mode === 'screen' || mode === 'window') return listen(mode, take);
    if (mode !== 'code' || !code || !isFirebaseConfigured) return;
    first.current = true;
    return watchCode(code, take, () => setProblem(true));
  }, [mode, code]);

  const lost = got !== null && now - got.at > LOST_MS;
  return (
    <View className="flex-1 bg-ink">
      <Stack.Screen options={{ title: 'PitchAnywhere TV', headerShown: false }} />
      {/* Sizes depend on the screen, and the prebuilt page doesn't know it: draw nothing until mounted. */}
      {mode === null ? null : got && !lost ? (
        <Show view={got.view} since={Math.max(0, now - got.since)} />
      ) : (
        <Waiting
          mode={mode}
          code={code}
          lost={lost}
          problem={problem}
          onNewCode={() => {
            const c = newCode();
            setGot(null);
            setCode(c);
            void saveJSON(KEYS.tvScreen, c);
          }}
        />
      )}
    </View>
  );
}

/** Sizes are for a 1280×720 screen and scale with it. */
function useUnit() {
  const { width, height } = useWindowDimensions();
  const wide = width > height;
  return { u: wide ? Math.min(width / 1280, height / 720) : Math.min(width / 720, height / 1100), wide };
}

function Waiting({ mode, code, lost, problem, onNewCode }: { mode: string | null; code: string; lost: boolean; problem: boolean; onNewCode: () => void }) {
  const { u } = useUnit();
  const full = useFullscreen();
  const line = { fontSize: 28 * u, lineHeight: 40 * u };
  return (
    <View className="flex-1 items-center justify-center" style={{ padding: 40 * u, gap: 20 * u }}>
      <Text className="font-black text-pitch" style={{ fontSize: 34 * u, lineHeight: 44 * u }}>
        ⚽ PitchAnywhere
      </Text>
      {lost && (
        <Text className="text-center font-bold text-amber" style={line}>
          Lost touch with your phone. Open the app on it and this screen carries on.
        </Text>
      )}
      {mode === 'code' && isFirebaseConfigured ? (
        <>
          <Text className="text-center text-slate-200" style={line}>
            On your phone, tap the TV button in PitchAnywhere and enter this code
          </Text>
          <Text className="font-black text-white" style={{ fontSize: 150 * u, lineHeight: 180 * u, letterSpacing: 12 * u }}>
            {code ? prettyCode(code) : ' '}
          </Text>
          {problem && (
            <Text className="text-center font-bold text-amber" style={{ fontSize: 22 * u, lineHeight: 30 * u }}>
              This TV can’t connect right now. Check its internet, then reload the page.
            </Text>
          )}
          <View className="flex-row" style={{ gap: 16 * u }}>
            <TvButton label="New code" onPress={onNewCode} />
            {canFullscreen() && !full && <TvButton label="Full screen" onPress={enterFullscreen} />}
          </View>
        </>
      ) : mode === 'code' ? (
        <Text className="text-center text-slate-200" style={line}>
          TV codes aren’t set up for this copy of the app.
        </Text>
      ) : (
        <Text className="text-center text-slate-200" style={line}>
          Waiting for your workout…
        </Text>
      )}
    </View>
  );
}

function TvButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { u } = useUnit();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="rounded-xl bg-ink-line active:opacity-80" style={{ paddingHorizontal: 28 * u, paddingVertical: 14 * u }}>
      <Text className="font-bold text-white" style={{ fontSize: 22 * u, lineHeight: 30 * u }}>
        {label}
      </Text>
    </Pressable>
  );
}

function Show({ view, since }: { view: CastView; since: number }) {
  const { u, wide } = useUnit();
  const drill = view.drillId ? getDrill(view.drillId) : undefined;
  const ms = view.clock ? clockAt(view.clock, since) : 0;
  const secs = view.clock?.up ? Math.floor(ms / 1000) : Math.ceil(ms / 1000);
  const color = TONE[view.tone ?? 'go'];
  const paused = view.clock && !view.clock.running;
  const ending = view.clock?.running && !view.clock.up && secs <= 3;

  if (view.kind === 'idle') {
    return (
      <View className="flex-1 items-center justify-center" style={{ padding: 40 * u, gap: 16 * u }}>
        <Ionicons name="checkmark-circle" size={110 * u} color={COLORS.pitch} />
        <Text className="font-black text-white" style={{ fontSize: 60 * u, lineHeight: 72 * u }}>
          Connected
        </Text>
        <Text className="text-center text-slate-200" style={{ fontSize: 28 * u, lineHeight: 40 * u }}>
          Open a drill or start a workout on your phone and it shows up here.
        </Text>
      </View>
    );
  }

  if (view.kind === 'done') {
    return (
      <View className="flex-1 items-center justify-center" style={{ padding: 40 * u, gap: 32 * u }}>
        <Text className="text-center font-black text-white" style={{ fontSize: 72 * u, lineHeight: 88 * u }}>
          {view.title}
        </Text>
        {view.stats && view.stats.length > 0 && (
          <View className="flex-row flex-wrap justify-center" style={{ gap: 24 * u }}>
            {view.stats.map((s) => (
              <View key={s.label} className="items-center rounded-3xl bg-ink-card" style={{ minWidth: 240 * u, paddingHorizontal: 32 * u, paddingVertical: 20 * u }}>
                <Text className="font-black text-pitch" style={{ fontSize: 88 * u, lineHeight: 104 * u, fontVariant: ['tabular-nums'] }}>
                  {s.value}
                </Text>
                <Text className="font-bold uppercase text-ink-soft" style={{ fontSize: 24 * u, lineHeight: 32 * u }}>
                  {s.label}
                </Text>
              </View>
            ))}
          </View>
        )}
        {view.lines && view.lines.length > 0 && (
          <Text className="text-center text-slate-200" style={{ fontSize: 28 * u, lineHeight: 42 * u }}>
            {view.lines.join('   ')}
          </Text>
        )}
      </View>
    );
  }

  return (
    <View className="flex-1" style={{ paddingHorizontal: 48 * u, paddingVertical: 32 * u, gap: 18 * u }}>
      <View style={{ gap: 2 * u }}>
        {view.eyebrow && (
          <Text className="font-bold uppercase text-pitch" style={{ fontSize: 22 * u, lineHeight: 30 * u, letterSpacing: 2 * u }}>
            {view.eyebrow}
          </Text>
        )}
        <Text numberOfLines={2} className="font-black text-white" style={{ fontSize: 48 * u, lineHeight: 56 * u }}>
          {view.title}
        </Text>
      </View>

      <View className={`flex-1 items-center justify-center ${wide ? 'flex-row' : ''}`} style={{ gap: 48 * u }}>
        {view.clock && (
          <View className="items-center" style={{ minWidth: 420 * u }}>
            <Text className="font-black" style={{ fontSize: 36 * u, lineHeight: 46 * u, letterSpacing: 6 * u, color: paused ? COLORS.amber : color }}>
              {paused && view.phase !== 'READY' ? 'PAUSED' : view.phase}
            </Text>
            <Text className="font-black" style={{ fontSize: 180 * u, lineHeight: 200 * u, fontVariant: ['tabular-nums'], color: ending ? COLORS.amber : COLORS.white }}>
              {formatSeconds(secs)}
            </Text>
            {view.clock.total ? (
              <View className="overflow-hidden rounded-full bg-ink-line" style={{ width: 400 * u, height: 14 * u }}>
                <View style={{ height: '100%', width: `${Math.min(100, (100 * ms) / view.clock.total)}%`, backgroundColor: color }} />
              </View>
            ) : null}
          </View>
        )}
        {view.big && (
          <View className="items-center" style={{ minWidth: 300 * u }}>
            <Text className="font-black text-pitch" style={{ fontSize: 220 * u, lineHeight: 240 * u, fontVariant: ['tabular-nums'] }}>
              {view.big.value}
            </Text>
            <Text className="text-center font-bold uppercase text-ink-soft" style={{ fontSize: 28 * u, lineHeight: 36 * u }}>
              {view.big.label}
            </Text>
          </View>
        )}
        {drill && (
          <View style={{ width: (view.clock ? 540 : 600) * u }}>
            <PitchDiagram key={drill.id} diagram={drill.diagram} compact autoPlay />
          </View>
        )}
        {view.lines && view.lines.length > 0 && (
          <View style={{ gap: 12 * u, width: 520 * u }}>
            {view.lines.map((l, i) => (
              <Text key={i} className="text-slate-200" style={{ fontSize: 24 * u, lineHeight: 32 * u }}>
                {l}
              </Text>
            ))}
          </View>
        )}
      </View>

      {view.stats && view.stats.length > 0 && (
        <View className="flex-row justify-center" style={{ gap: 20 * u }}>
          {view.stats.map((s) => (
            <View key={s.label} className="items-center rounded-2xl bg-ink-card" style={{ paddingHorizontal: 28 * u, paddingVertical: 10 * u }}>
              <Text className="font-black text-white" style={{ fontSize: 34 * u, lineHeight: 42 * u }}>
                {s.value}
              </Text>
              <Text className="font-bold uppercase text-ink-soft" style={{ fontSize: 18 * u, lineHeight: 24 * u }}>
                {s.label}
              </Text>
            </View>
          ))}
        </View>
      )}
      {view.cue && (
        <View className="flex-row items-center rounded-2xl border-2 bg-ink-card" style={{ borderColor: view.cue.fix ? COLORS.amber : COLORS.pitch, padding: 18 * u, gap: 18 * u }}>
          <Ionicons name={view.cue.fix ? 'alert-circle' : 'bulb'} size={44 * u} color={view.cue.fix ? COLORS.amber : COLORS.pitch} />
          <Text className="flex-1 font-bold text-white" style={{ fontSize: 30 * u, lineHeight: 40 * u }}>
            {view.cue.text}
          </Text>
        </View>
      )}
    </View>
  );
}
