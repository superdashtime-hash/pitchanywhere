import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { CameraSettingsButton } from '@/components/camera/CameraSettings';
import { Ionicons } from '@/components/Icon';
import { Button, type IconName } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { setCameraSettings, useCameraSettings, useCameraZoom } from '@/hooks/useCameraSettings';
import { useNight } from '@/hooks/useLook';
import { cue } from '@/lib/feedback';
import { ADULT, JOINT_COUNT } from '@/lib/form/body';
import { MotionFilter } from '@/lib/motion/MotionFilter';
import { MAX_MS, MotionRecorder, SPEEDS, type Speed } from '@/lib/motion/MotionRecorder';
import { drawSample, LEVEL_COLOR, PoseTracker, PROBLEM_TEXT, type PoseModel, type TrackerProblem, type TrackerState } from '@/lib/motion/PoseTracker';
import { Rig } from '@/lib/motion/rig';
import { facing, OrbitCamera, Scene3DRenderer } from '@/lib/motion/Scene3DRenderer';
import { inView, JOINT_NAMES, levelOf, MotionFrame, type InView } from '@/lib/motion/skeleton';
import { localDate } from '@/lib/progress';
import type { BodyProfile } from '@/lib/types';
import { say } from '@/lib/voice';

interface Props {
  body?: BodyProfile;
  /** Inside the Android app, where a page can't hand over files. */
  inApp: boolean;
  onClose: () => void;
}

type Source = 'camera' | 'file';
/** Time to walk back into the picture after tapping Record. */
const WALK_BACK_MS = 5000;
const SPEED_LABEL: Record<Speed, string> = { 0.25: '¼×', 0.5: '½×', 1: '1×' };
const VIEWS = [['Front', 0], ['Side', Math.PI / 2], ['Back', Math.PI], ['Top', 0]] as const;
const HINT: Record<Exclude<InView, 'ok'>, string> = {
  nobody: 'Step into the picture',
  head: 'Your head is out of the picture',
  feet: 'Step back until your feet are in view',
  side: 'Move to the middle of the picture',
};
const JOINT_LABEL = JOINT_NAMES.slice(0, JOINT_COUNT).map((n) => (n === 'head' ? 'head' : `${n[0] === 'l' ? 'L' : 'R'} ${n.slice(1).toLowerCase()}`));

interface Readout {
  fps: number;
  model: number;
  latency: number;
  measured: number;
  sure: number[];
  hint: InView;
  /** Of the recording when replaying, else of the open video. Milliseconds. */
  at: number;
  length: number;
  recorded: number;
  count: number;
}
const BLANK: Readout = { fps: 0, model: 0, latency: 0, measured: 0, sure: [], hint: 'ok', at: 0, length: 0, recorded: 0, count: 0 };

const clock = (ms: number) => `${Math.floor(ms / 60000)}:${((ms / 1000) % 60).toFixed(1).padStart(4, '0')}`;

/** Everything that lives outside React: one of each stage, joined together here and nowhere else. */
interface Stages {
  tracker: PoseTracker;
  filter: MotionFilter;
  recorder: MotionRecorder;
  scene: Scene3DRenderer | null;
  live: MotionFrame;
}

/** Live 3D: your movement as a 3D model while you move, from the camera or a video, to record and look at from any side. */
export function MotionLab({ body, inApp, onClose }: Props) {
  useNight();
  const { width, height } = useWindowDimensions();
  const wide = width > height * 1.1;
  const options = useCameraSettings();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlay = useRef<HTMLCanvasElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const stages = useRef<Stages>(null);
  const player = body ?? ADULT;
  const playerRef = useRef(player);
  playerRef.current = player;

  const [source, setSource] = useState<Source>('camera');
  const [replay, setReplay] = useState(false);
  const [state, setState] = useState<TrackerState>('idle');
  const [problem, setProblem] = useState<TrackerProblem | null>(null);
  const [note, setNote] = useState('');
  const [noScene, setNoScene] = useState('');
  const [model, setModel] = useState<PoseModel>('full');
  const [raw, setRaw] = useState(false);
  const [debug, setDebug] = useState(false);
  const [recording, setRecording] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [again, setAgain] = useState(0);
  const [out, setOut] = useState(BLANK);
  useCameraZoom(stream, options.zoom);

  // What the loop and the tracker need to know, without starting them again.
  const look = useRef({ raw, debug, replay, options, source, model });
  look.current = { raw, debug, replay, options, source, model };
  const goAt = useRef(0);

  const openReplay = useCallback(() => {
    const s = stages.current;
    if (!s) return;
    s.recorder.stop();
    goAt.current = 0;
    setCountdown(0);
    setRecording(false);
    if (s.recorder.seen < 2) {
      s.recorder.clear();
      return setNote('Nothing was recorded: I couldn’t see anybody.');
    }
    // The camera has done its job. A video stays open, to go back to.
    if (look.current.source === 'camera') s.tracker.release();
    else s.tracker.pause();
    cue('done');
    setNote('');
    setReplay(true);
    s.recorder.speed = 1;
    setSpeed(1);
    s.recorder.play();
    setPlaying(true);
  }, []);

  useEffect(() => {
    const video = videoRef.current!;
    const live = new MotionFrame();
    const shown = new MotionFrame();
    const filter = new MotionFilter(playerRef.current.heightCm / 100);
    const recorder = new MotionRecorder(playerRef.current.heightCm);
    let hint: InView = 'ok';
    let hintSince = 0;
    let painted = false;

    const tracker = new PoseTracker(video, {
      onSample: (s) => {
        filter.update(s, live);
        recorder.push(live);
        // Shown only when it lasts, so a blink doesn't flash a message.
        const now = performance.now();
        const missing = inView(s);
        if (missing !== hint) {
          hint = missing;
          hintSince = now;
        }
        // Drawn with the very picture it was found in.
        if (look.current.debug || painted) drawSample(overlay.current!, video, look.current.debug ? s : null);
        painted = look.current.debug;
      },
      onState: (next, why) => {
        setState(next);
        setProblem(why ?? null);
        setStream(tracker.camera);
        if (next === 'ended' && recorder.recording) openReplay();
      },
    });
    let scene: Scene3DRenderer | null = null;
    const camera = new OrbitCamera();
    try {
      scene = new Scene3DRenderer(canvas.current!, new Rig(playerRef.current, { ...filter.lengths }), camera);
    } catch (e) {
      setNoScene(`${(e as Error).message} Update your browser, or try another one.`);
    }
    let fitted = { ...filter.lengths };
    let fittedAt = 0;
    stages.current = { tracker, filter, recorder, scene, live };

    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    let settled = false;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      const l = look.current;
      const rec = stages.current!.recorder;
      if (goAt.current && now >= goAt.current) {
        goAt.current = 0;
        rec.start();
        setRecording(true);
        setCountdown(0);
        cue('go');
        say('Go!');
      }
      if (rec.recording && rec.full) openReplay();
      let frame = live;
      if (l.replay) {
        rec.tick(dt * 1000);
        rec.at(rec.position, shown);
        frame = shown;
      }
      if (scene) {
        // Bones stretch to the measured length by themselves; a new body is only needed when that would show.
        if (!l.replay && now - fittedAt > 1500 && Object.entries(filter.lengths).some(([k, v]) => Math.abs(v - fitted[k as keyof typeof fitted]) > 0.012)) {
          fittedAt = now;
          fitted = { ...filter.lengths };
          scene.setRig(new Rig(playerRef.current, fitted));
        }
        scene.debug = l.debug;
        camera.mirror = !l.replay && l.source === 'camera' && l.options.mirror;
        scene.setFrame(frame, l.raw);
        scene.follow(settled && frame.tracked ? dt : 0, playerRef.current.heightCm / 100);
        settled = frame.tracked;
        scene.draw(dt);
      }
      if (now - lastUi < 120) return;
      lastUi = now;
      if (goAt.current) setCountdown(Math.ceil((goAt.current - now) / 1000));
      setOut({
        fps: tracker.stats.fps,
        model: tracker.stats.modelMs,
        latency: tracker.stats.latencyMs,
        measured: filter.calibrated,
        sure: l.debug ? Array.from(frame.sure.subarray(0, JOINT_COUNT)) : [],
        hint: now - hintSince > 700 ? hint : 'ok',
        at: l.replay ? rec.position : video.currentTime * 1000,
        length: l.replay ? rec.duration : Number.isFinite(video.duration) ? video.duration * 1000 : 0,
        recorded: rec.recording ? rec.duration : 0,
        count: rec.frames,
      });
    };
    raf = requestAnimationFrame(loop);

    const awake = activateKeepAwakeAsync('pitchanywhere-live-3d').then(
      () => true,
      () => false,
    );
    return () => {
      cancelAnimationFrame(raf);
      tracker.dispose();
      scene?.dispose();
      stages.current = null;
      awake.then((ok) => (ok ? deactivateKeepAwake('pitchanywhere-live-3d') : undefined)).catch(() => {});
    };
  }, [openReplay]);

  // Another camera or picture size means opening it again.
  useEffect(() => {
    const s = stages.current;
    if (source !== 'camera' || replay || !s) return;
    s.filter.reset(true);
    s.live.tracked = false;
    s.tracker.ball = options.ball ? { scan: options.ballScan } : null;
    void s.tracker.openCamera(look.current.options, look.current.model);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, replay, again, options.deviceId, options.facing, options.quality]);

  useEffect(() => {
    if (stages.current) stages.current.tracker.ball = options.ball ? { scan: options.ballScan } : null;
  }, [options.ball, options.ballScan]);

  // Turning debug off or on in a paused video has to show too.
  useEffect(() => {
    const s = stages.current;
    if (s && overlay.current && videoRef.current) drawSample(overlay.current, videoRef.current, debug ? s.tracker.sample : null);
  }, [debug]);

  const pick = (accept: string, use: (f: File) => void) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => input.files?.[0] && use(input.files[0]);
    input.click();
  };
  const openVideo = () =>
    pick('video/*', (f) => {
      const s = stages.current;
      if (!s) return;
      goAt.current = 0;
      s.recorder.clear();
      s.filter.reset(true);
      s.live.tracked = false;
      setCountdown(0);
      setRecording(false);
      setReplay(false);
      setNote('');
      setSource('file');
      s.tracker.ball = options.ball ? { scan: options.ballScan } : null;
      void s.tracker.openFile(f, model);
    });
  const openRecording = () =>
    pick('.json,application/json', async (f) => {
      const s = stages.current;
      if (!s) return;
      try {
        if (f.size > 100e6) throw new Error('That file is too big to be a motion recording.');
        let read: unknown = null;
        try {
          read = JSON.parse(await f.text());
        } catch {
          // Reported below, in the player's words.
        }
        s.recorder = MotionRecorder.fromJSON(read);
        s.tracker.release();
        goAt.current = 0;
        setCountdown(0);
        setRecording(false);
        setSource('camera');
        setNote('');
        setReplay(true);
        s.recorder.play();
        setPlaying(true);
        setSpeed(1);
      } catch (e) {
        setNote((e as Error).message);
      }
    });
  const toCamera = () => {
    const s = stages.current;
    if (!s) return;
    s.recorder.clear();
    setReplay(false);
    setPlaying(false);
    setNote('');
    setSource('camera');
    setAgain((n) => n + 1);
  };
  const backToSource = () => {
    if (source === 'camera') return toCamera();
    stages.current?.recorder.clear();
    setReplay(false);
    setPlaying(false);
  };

  const record = () => {
    const s = stages.current;
    if (!s) return;
    setNote('');
    if (recording) return openReplay();
    if (goAt.current) {
      goAt.current = 0;
      return setCountdown(0);
    }
    if (source === 'camera') {
      s.recorder.clear();
      goAt.current = performance.now() + WALK_BACK_MS;
      setCountdown(WALK_BACK_MS / 1000);
      return;
    }
    // A video is gone through from start to end, as slowly as the model needs.
    s.tracker.pause();
    s.recorder.start();
    setRecording(true);
    s.tracker.seek(0);
    void s.tracker.play();
  };

  const save = () => {
    const rec = stages.current?.recorder;
    if (!rec) return;
    const file = new File([JSON.stringify(rec.toJSON())], `pitchanywhere-motion-${localDate()}.json`, { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const turnTo = (label: string, yaw: number) => {
    const s = stages.current;
    if (!s?.scene) return;
    const f = new MotionFrame();
    if (!replay || !s.recorder.at(s.recorder.position, f)) f.copy(s.live);
    s.scene.camera.lookFrom(facing(f.joints) + yaw, label === 'Top' ? 1.35 : 0.1);
  };
  const chooseModel = (next: PoseModel) => {
    setModel(next);
    void stages.current?.tracker.useModel(next).then((ok) => ok || setNote('The other model couldn’t be loaded, so this one goes on.'));
  };
  const seek = (ms: number) => {
    const s = stages.current;
    if (!s) return;
    if (!replay) return s.tracker.seek(ms / 1000);
    s.recorder.pause();
    s.recorder.seek(ms);
    setPlaying(false);
  };
  const step = (by: 1 | -1) => {
    const s = stages.current;
    if (!s) return;
    if (!replay) return s.tracker.step(by);
    s.recorder.step(by);
    setPlaying(false);
  };
  const toggle = () => {
    const s = stages.current;
    if (!s) return;
    if (!replay) return state === 'running' ? s.tracker.pause() : void s.tracker.play();
    if (playing) s.recorder.pause();
    else s.recorder.play();
    setPlaying(!playing);
  };

  const ready = state === 'running' || state === 'paused' || state === 'ended';
  const moving = replay ? playing : state === 'running';
  const mirrored = source === 'camera' && options.mirror;
  const picture = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', transform: mirrored ? 'scaleX(-1)' : undefined } as const;

  return (
    <View className="flex-1 bg-ink">
      <View className="flex-row items-center gap-2 px-3 py-2">
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} hitSlop={8} className="h-10 w-10 items-center justify-center rounded-full bg-ink-card active:opacity-80">
          <Ionicons name="chevron-back" size={22} color={COLORS.white} />
        </Pressable>
        <Text className="flex-1 text-lg font-black text-white" numberOfLines={1}>
          {replay ? 'Replay' : 'Live 3D'}
        </Text>
        <Switch label={raw ? 'Raw' : 'Filtered'} hint="Shows the 3D model as the camera model gave it, or cleaned up" on={!raw} onPress={() => setRaw(!raw)} />
        <Switch label="Debug" hint="Shows speed, delay and how sure each joint is" on={debug} onPress={() => setDebug(!debug)} />
      </View>

      <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column', minHeight: 0 }}>
        <View style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
          <canvas ref={canvas} role="img" aria-label="3D model of your movement. Drag to turn it." style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', touchAction: 'none', cursor: 'grab' }} />
          {noScene !== '' && <Text className="m-3 rounded-2xl border border-amber bg-ink p-4 text-sm text-white">{noScene}</Text>}
          <View pointerEvents="box-none" className="absolute inset-x-2 top-2 flex-row justify-end gap-1.5">
            {VIEWS.map(([label, yaw]) => (
              <Pressable key={label} accessibilityRole="button" accessibilityLabel={`${label} view`} onPress={() => turnTo(label, yaw)} className="rounded-lg bg-ink/80 px-3 py-2 active:opacity-70">
                <Text className="text-xs font-bold text-white">{label}</Text>
              </Pressable>
            ))}
          </View>
          {debug && <DebugPanel out={out} live={!replay} raw={raw} />}
          <Text pointerEvents="none" className="absolute bottom-1.5 left-2 text-[10px] text-ink-soft">
            Drag to turn · pinch to zoom · two fingers to move · <Text style={{ color: '#3399ff' }}>left boot</Text> <Text style={{ color: '#fa8c1f' }}>right boot</Text>
          </Text>
          {recording && (
            <View pointerEvents="none" className="absolute left-2 top-2 flex-row items-center gap-2 rounded-xl bg-ink/80 px-3 py-2">
              <View className="h-3 w-3 rounded-full bg-rose" />
              <Text className="text-base font-black text-white" style={{ fontVariant: ['tabular-nums'] }}>
                {clock(out.recorded)}
              </Text>
            </View>
          )}
        </View>

        {/* Stays mounted while replaying: the tracker belongs to this video. */}
        <View style={replay ? { display: 'none' } : wide ? { flex: 0.8, minWidth: 0 } : { flex: 0.75, minHeight: 0 }} className="overflow-hidden bg-black">
          <video ref={videoRef} playsInline muted aria-label={source === 'camera' ? 'Your camera' : 'Your video'} style={picture} />
          <canvas ref={overlay} style={{ ...picture, pointerEvents: 'none' }} />
          {(state === 'camera' || state === 'model') && (
            <View className="absolute inset-0 items-center justify-center gap-2 bg-ink/80 px-6">
              <Ionicons name="hourglass-outline" size={26} color={COLORS.pitch} />
              <Text className="text-center text-base text-white">{state === 'camera' ? 'Starting the camera…' : 'Getting the body model…'}</Text>
              <Text className="text-center text-xs text-ink-soft">🔒 Studied on this device. No video is saved or sent.{state === 'model' ? ` The first time it downloads about ${model === 'heavy' ? 30 : 10} MB.` : ''}</Text>
            </View>
          )}
          {state === 'error' && problem && (
            <View className="absolute inset-0 justify-center gap-3 bg-ink p-4">
              <Text className="text-center text-sm leading-5 text-white">{PROBLEM_TEXT[problem]}</Text>
              <View className="flex-row justify-center gap-2">
                <Button label={problem === 'file' ? 'Use the camera' : 'Try again'} icon="refresh" onPress={toCamera} />
                <Button label="Open a video" icon="film" variant="secondary" onPress={openVideo} />
              </View>
            </View>
          )}
          {ready && out.hint !== 'ok' && countdown === 0 && (
            <View pointerEvents="none" className="absolute inset-x-3 top-3 items-center">
              <Text accessibilityRole="alert" className="rounded-xl bg-ink/80 px-4 py-2 text-center text-lg font-black text-amber">
                {source === 'file' && out.hint === 'nobody' ? 'Nobody found in this picture' : HINT[out.hint]}
              </Text>
            </View>
          )}
          {countdown > 0 && (
            <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
              <Text className="text-8xl font-black text-white">{countdown}</Text>
            </View>
          )}
          {source === 'camera' && ready && !recording && countdown === 0 && <CameraSettingsButton onOpen={() => {}} onClose={() => {}} />}
        </View>
      </View>

      <View className="gap-2 p-3">
        {note !== '' && <Text className="text-center text-sm text-amber">{note}</Text>}
        {(replay || source === 'file') && out.length > 0 && (
          <>
            <View className="flex-row items-center gap-3">
              <input
                type="range"
                aria-label="Moment"
                min={0}
                max={Math.round(out.length)}
                step={1}
                value={Math.round(out.at)}
                disabled={recording}
                onChange={(e) => seek(Number(e.currentTarget.value))}
                style={{ flex: 1, accentColor: COLORS.pitch, height: 24, margin: 0, minWidth: 0 }}
              />
              <Text className="text-xs text-ink-soft" style={{ fontVariant: ['tabular-nums'] }}>
                {clock(out.at)} / {clock(out.length)}
              </Text>
            </View>
            <View className="flex-row items-center justify-center gap-2">
              <Square icon="play-skip-back" label="One picture back" disabled={recording} onPress={() => step(-1)} />
              <Square icon={moving ? 'pause' : 'play'} label={moving ? 'Pause' : 'Play'} strong disabled={recording} onPress={toggle} />
              <Square icon="play-skip-forward" label="One picture forward" disabled={recording} onPress={() => step(1)} />
              {replay &&
                SPEEDS.map((v) => (
                  <Pressable
                    key={v}
                    accessibilityRole="button"
                    aria-pressed={speed === v}
                    accessibilityLabel={`Speed ${v}`}
                    onPress={() => {
                      setSpeed(v);
                      if (stages.current) stages.current.recorder.speed = v;
                    }}
                    className={`h-12 w-11 items-center justify-center rounded-xl ${speed === v ? 'bg-pitch' : 'bg-ink-line'}`}
                  >
                    <Text className={`text-sm font-black ${speed === v ? 'text-ink' : 'text-white'}`}>{SPEED_LABEL[v]}</Text>
                  </Pressable>
                ))}
            </View>
          </>
        )}
        {replay ? (
          <View className="flex-row flex-wrap justify-center gap-2">
            <Button label={source === 'camera' ? 'Record again' : 'Back to the video'} icon={source === 'camera' ? 'videocam' : 'film'} onPress={backToSource} />
            {!inApp && <Button label="Save as file" icon="download-outline" variant="secondary" onPress={save} />}
          </View>
        ) : (
          <>
            <Button
              label={recording ? 'Stop and replay' : countdown ? 'Cancel' : source === 'camera' ? 'Record' : 'Turn the whole video into 3D'}
              icon={recording ? 'stop' : countdown ? 'close' : 'radio-button-on'}
              variant={recording || countdown ? 'danger' : 'primary'}
              disabled={!ready}
              onPress={record}
            />
            <View className="flex-row flex-wrap items-center justify-center gap-1.5">
              {source === 'camera' ? (
                <Small icon="camera-reverse" label="Flip camera" disabled={recording || !!countdown} onPress={() => setCameraSettings({ facing: options.facing === 'user' ? 'environment' : 'user', deviceId: '', mirror: options.facing !== 'user' })} />
              ) : (
                <Small icon="videocam" label="Use camera" disabled={recording} onPress={toCamera} />
              )}
              <Small icon="film" label="Open a video" disabled={recording || !!countdown} onPress={openVideo} />
              {!inApp && <Small icon="folder-open" label="Open a recording" disabled={recording || !!countdown} onPress={openRecording} />}
              <Small icon="body" label={model === 'full' ? 'Model: fast' : 'Model: accurate'} disabled={recording || !ready} onPress={() => chooseModel(model === 'full' ? 'heavy' : 'full')} />
            </View>
            <Text className="text-center text-[11px] text-ink-soft">Records your joints, not a video, for up to {MAX_MS / 60000} minutes. It’s gone when you leave{inApp ? '' : ', unless you save it'}.</Text>
          </>
        )}
      </View>
    </View>
  );
}

function DebugPanel({ out, live, raw }: { out: Readout; live: boolean; raw: boolean }) {
  return (
    <View className="absolute bottom-6 left-2 top-14 w-40 rounded-xl bg-ink/80 p-2">
      <ScrollView>
        {live ? (
          <>
            <Text className="text-xs font-bold text-white">{out.fps.toFixed(0)} pictures/s</Text>
            <Text className="text-xs text-white">Delay {out.latency.toFixed(0)} ms</Text>
            <Text className="text-xs text-white">Model {out.model.toFixed(0)} ms</Text>
            <Text className="mb-1 text-xs text-white">Measured {Math.round(out.measured * 100)}%</Text>
          </>
        ) : (
          <Text className="mb-1 text-xs text-white">{out.count} moments</Text>
        )}
        <Text className="mb-1 text-xs text-ink-soft">{raw ? 'Raw joints' : 'Filtered joints'}</Text>
        {out.sure.map((c, j) => (
          <View key={JOINT_LABEL[j]} className="flex-row items-center gap-1.5">
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: LEVEL_COLOR[levelOf(c)] }} />
            <Text className="flex-1 text-[11px] text-white">{JOINT_LABEL[j]}</Text>
            <Text className="text-[11px] text-ink-soft" style={{ fontVariant: ['tabular-nums'] }}>
              {Math.round(c * 100)}%
            </Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function Switch({ label, hint, on, onPress }: { label: string; hint: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" aria-pressed={on} accessibilityHint={hint} onPress={onPress} className={`rounded-full border px-3 py-2 active:opacity-80 ${on ? 'border-pitch bg-pitch/20' : 'border-ink-line'}`}>
      <Text className="text-xs font-bold text-white">{label}</Text>
    </Pressable>
  );
}

function Square({ icon, label, strong, disabled, onPress }: { icon: IconName; label: string; strong?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} className={`h-12 items-center justify-center rounded-xl ${strong ? 'w-16 bg-pitch' : 'w-12 bg-ink-line'} ${disabled ? 'opacity-40' : 'active:opacity-80'}`}>
      <Ionicons name={icon} size={strong ? 22 : 18} color={strong ? COLORS.ink : COLORS.white} />
    </Pressable>
  );
}

function Small({ icon, label, disabled, onPress }: { icon: IconName; label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} className={`flex-row items-center gap-1.5 rounded-full bg-ink-line px-3 py-2 ${disabled ? 'opacity-40' : 'active:opacity-80'}`}>
      <Ionicons name={icon} size={14} color={COLORS.white} />
      <Text className="text-xs font-semibold text-white">{label}</Text>
    </Pressable>
  );
}
