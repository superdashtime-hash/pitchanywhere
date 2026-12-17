import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';

import { Ionicons } from '@/components/Icon';
import { TvLive, useUnit, type TvLayout } from '@/components/cast/TvLive';
import { TvPicture } from '@/components/cast/TvPicture';
import { COLORS } from '@/constants/options';
import { useFullscreen } from '@/hooks/useFullscreen';
import { useNight } from '@/hooks/useLook';
import type { CameraLink, CameraTrouble } from '@/lib/cast/camera';
import { cameraByCode, watchCode } from '@/lib/cast/cloud';
import { isCode, newCode, prettyCode } from '@/lib/cast/code';
import { listen } from '@/lib/cast/screens';
import { LOST_MS, type CastMessage, type CastView } from '@/lib/cast/view';
import { isFirebaseConfigured } from '@/lib/firebase';
import { canFullscreen, enterFullscreen } from '@/lib/fullscreen';
import { cameraFit } from '@/lib/pose/geometry';
import { KEYS, loadJSON, saveJSON } from '@/lib/storage';

const WAKE_TAG = 'pitchanywhere-tv';

const TROUBLE: Record<CameraTrouble, string> = {
  unsupported: 'This TV’s browser can’t show the camera picture. A laptop or another device with a newer browser can.',
  hidden: 'The camera picture can’t get through because a browser is hiding its address. Tap “Send it” on your phone to use the internet instead. No question there? Tap the gear on the camera picture.',
  unreachable: 'The camera picture can’t reach this TV directly. Tap “Send it” on your phone to use the internet instead. No question there? Tap the gear on the camera picture.',
};

/** The big-screen side of casting: open this page on a TV, or let the phone open it there. */
export default function Tv() {
  useNight();
  const [mode, setMode] = useState<'screen' | 'window' | 'code' | null>(null);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState(false);
  const [got, setGot] = useState<{ view: CastView; since: number; at: number } | null>(null);
  const [now, setNow] = useState(0);
  const [camera, setCamera] = useState<CameraLink | null>(null);
  /** Width by height of the camera picture, when there is one. */
  const [aspect, setAspect] = useState<number | null>(null);
  const [trouble, setTrouble] = useState<CameraTrouble | null>(null);
  const { u } = useUnit();
  const { width, height } = useWindowDimensions();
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
    if (mode === 'screen' || mode === 'window') {
      const link = listen(mode, take);
      setCamera(link.camera);
      return link.stop;
    }
    if (mode !== 'code' || !code || !isFirebaseConfigured) return;
    first.current = true;
    setCamera(cameraByCode(code, 'tv'));
    return watchCode(code, take, () => setProblem(true));
  }, [mode, code]);

  const lost = got !== null && now - got.at > LOST_MS;
  const live = got !== null && !lost && got.view.kind === 'live';
  const wide = width > height;
  // A wide picture fills the screen. A tall one (a phone propped upright) goes to one side, or on top on a tall screen.
  const layout: TvLayout = !live || !aspect ? 'plain' : aspect > 1.2 && wide ? 'over' : 'side';
  const along = layout !== 'side' || !aspect ? 0 : wide ? Math.min(width * 0.55, height * aspect) : Math.min(height * 0.55, width / aspect);
  return (
    <View className="flex-1 bg-ink">
      <Stack.Screen options={{ title: 'PitchAnywhere TV', headerShown: false }} />
      {/* Sizes depend on the screen, and the prebuilt page doesn't know it: draw nothing until mounted. */}
      {camera && got && !lost && (
        <View
          className="absolute overflow-hidden bg-black"
          style={!along ? { top: 0, bottom: 0, left: 0, right: 0, opacity: aspect && live ? 1 : 0 } : wide ? { top: 0, bottom: 0, left: 0, width: along } : { top: 0, left: 0, right: 0, height: along }}
        >
          <TvPicture link={camera} fit={layout === 'over' && cameraFit(aspect ?? 1, width / height) === 'cover' ? 'cover' : 'contain'} onAspect={setAspect} onTrouble={setTrouble} />
        </View>
      )}
      {mode === null ? null : got && !lost ? (
        <View className="flex-1" style={wide ? { marginLeft: along } : { marginTop: along }}>
          <Show view={got.view} since={Math.max(0, now - got.since)} layout={layout} />
          {live && trouble && !aspect && (
            <Text className="text-center font-bold text-amber" style={{ fontSize: 22 * u, lineHeight: 30 * u, paddingHorizontal: 48 * u, paddingBottom: 20 * u }}>
              {TROUBLE[trouble]}
            </Text>
          )}
        </View>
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
          <Text className="font-black text-white" style={{ fontSize: 130 * u, lineHeight: 160 * u, letterSpacing: 8 * u }}>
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

function Show({ view, since, layout }: { view: CastView; since: number; layout: TvLayout }) {
  const { u } = useUnit();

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

  return <TvLive view={view} since={since} layout={layout} />;
}
