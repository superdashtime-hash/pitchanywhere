import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';

import { BodyForm } from '@/components/form/BodyForm';
import { ModelResult, scoreColor } from '@/components/form/ModelResult';
import type { StudioHost } from '@/components/form/studioHost';
import { Ionicons } from '@/components/Icon';
import { Button, Card, formatSeconds, ProgressBar, type IconName } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { useCameraSettings } from '@/hooks/useCameraSettings';
import { FILMS } from '@/lib/form/moves';
import { buildFromVideo, knowLength, type BuildStep } from '@/lib/video/build';
import { bytesText, fileName, PART_MS, partFrom, type VideoInfo } from '@/lib/video/library';
import { deleteVideos, loadModel, readVideo, saveModel, storageProblem, type VideoModel } from '@/lib/video/store';

interface Props {
  info: VideoInfo;
  all: VideoInfo[];
  host: StudioHost;
  /** Built a moment ago, in case it couldn't be saved. */
  made?: VideoModel;
  subtitle?: string;
  onGone: () => void;
}

const when = (at: number) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** Web only. One saved video: watch it, turn it into a 3D model, keep a copy or delete it. */
export function TakeView({ info, all, host, made, subtitle, onGone }: Props) {
  const camera = useCameraSettings();
  const player = useRef<HTMLVideoElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [lost, setLost] = useState(false);
  const [model, setModel] = useState<VideoModel | null | undefined>(made);
  const [busy, setBusy] = useState<{ step: BuildStep; share: number } | null>(null);
  const [problem, setProblem] = useState('');
  const [askBody, setAskBody] = useState(false);
  const [at, setAt] = useState(0);
  const run = useRef(0);

  useEffect(() => {
    let made: string | null = null;
    let gone = false;
    if (info.bytes > 0)
      readVideo(info)
        .catch(() => null)
        .then((file) => {
          if (gone) return;
          if (!file) return setLost(true);
          made = URL.createObjectURL(file);
          setUrl(made);
        });
    loadModel(info.id)
      .catch(() => null)
      .then((m) => !gone && setModel((now) => now ?? m));
    return () => {
      gone = true;
      run.current++;
      if (made) URL.revokeObjectURL(made);
    };
    // The same video keeps its file, also when something about it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info.id]);

  const start = info.standUntil ?? 0;
  const long = info.ms - start > PART_MS + 1500;
  const from = long && at * 1000 > start + 500 ? at * 1000 : undefined;

  const build = async (body = host.body) => {
    const video = player.current;
    if (!video || busy) return;
    if (!body) return setAskBody(true);
    const mine = ++run.current;
    const stopped = () => run.current !== mine;
    const part = partFrom(info, from);
    setProblem('');
    setBusy({ step: 'read', share: 0 });
    try {
      const built = await buildFromVideo(video, info, part, { body, experience: host.experience, ballScan: camera.ballScan }, (step, share) => !stopped() && setBusy({ step, share }), stopped);
      if (stopped()) return;
      if (!built) setProblem('I couldn’t see you well enough in this part. Your head and feet have to be in the picture, in good light.');
      else {
        setModel(built);
        await saveModel(info, built, part).catch((e) => setProblem(storageProblem(e)));
      }
    } catch (e) {
      if (!stopped()) setProblem(`That didn’t work: ${(e as Error).message}. Check your internet connection and try again; the body model is downloaded the first time.`);
    }
    if (!stopped()) setBusy(null);
  };

  const save = () => {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName(info);
    a.click();
  };

  const earlier = all
    .filter((v) => v.kind === info.kind && v.title === info.title && v.at < info.at && v.model?.judged)
    .sort((a, b) => b.at - a.at)
    .map((v) => ({ score: v.model!.score, foot: v.foot }));

  return (
    <>
      <View className="gap-1">
        <Text className="text-2xl font-black text-white">
          {info.title}
          {info.foot ? ` · ${info.foot} foot` : ''}
        </Text>
        <Text className="text-xs text-ink-soft">
          {when(info.at)} · {formatSeconds(info.ms / 1000)}
          {info.bytes > 0 ? ` · ${bytesText(info.bytes)}` : ' · 3D only, made before videos were saved'}
        </Text>
      </View>

      {url && (
        <View className="overflow-hidden rounded-2xl border border-ink-line bg-black">
          <video
            ref={player}
            src={url}
            poster={loaded ? undefined : info.poster}
            controls={!busy}
            playsInline
            muted
            preload="auto"
            aria-label={`Video of ${info.title}`}
            onLoadedMetadata={(e) => void knowLength(e.currentTarget)}
            onLoadedData={() => setLoaded(true)}
            onTimeUpdate={(e) => !busy && setAt(e.currentTarget.currentTime)}
            onSeeked={(e) => !busy && setAt(e.currentTarget.currentTime)}
            onError={() => setLost(true)}
            style={{ width: '100%', maxHeight: 420, display: 'block' }}
          />
        </View>
      )}
      {lost && (
        <Card className="border-amber">
          <Text className="text-sm leading-5 text-white">This video can’t be played here. It may have been damaged when the app was closed while saving.</Text>
        </Card>
      )}

      {askBody ? (
        <Card className="gap-3">
          <Text className="text-base font-bold text-white">First, tell me about your body</Text>
          <Text className="text-sm leading-5 text-slate-200">Your height, weight, build and stronger foot give the model your size and the advice goals that fit you.</Text>
          <BodyForm
            initial={host.body}
            age={host.age}
            saveLabel="Save and build"
            onCancel={() => setAskBody(false)}
            onSave={(b) => {
              host.saveBody(b);
              setAskBody(false);
              void build(b);
            }}
          />
        </Card>
      ) : busy ? (
        <Card className="gap-3">
          <Text className="text-base font-bold text-white">Building your 3D model</Text>
          <ProgressBar value={busy.step === 'read' ? busy.share * 0.35 : 0.35 + busy.share * 0.65} />
          <Text className="text-xs text-ink-soft">
            {busy.step === 'read' ? 'Taking every picture out of your video. Keep this page open.' : busy.share > 0 ? `Studying every picture: ${Math.round(busy.share * 100)}%` : 'Getting the most accurate body model. It’s a 30 MB download the first time.'}
          </Text>
          <Button
            label="Stop"
            variant="secondary"
            onPress={() => {
              run.current++;
              setBusy(null);
            }}
          />
        </Card>
      ) : (
        url &&
        !lost && (
          <Card className="gap-3">
            {!model && <Text className="text-base font-bold text-white">See this in 3D</Text>}
            {long && <Text className="text-sm leading-5 text-slate-200">One model covers up to {PART_MS / 1000} seconds. Move the video to where you want it to start.</Text>}
            <Button label={`${model ? 'Build 3D again' : 'Build my 3D model'}${from ? ` from ${formatSeconds(from / 1000)}` : ''}`} icon="cube" variant={model ? 'secondary' : 'primary'} onPress={() => void build()} />
          </Card>
        )
      )}
      {problem !== '' && (
        <Card className="border-amber">
          <Text className="text-sm leading-5 text-white">{problem}</Text>
        </Card>
      )}

      {model && !busy && (
        <ModelResult
          key={model.clip.n + model.report.score}
          recording={{ id: info.id, kind: info.kind, foot: info.foot, at: info.at, ...model }}
          earlier={earlier}
          subtitle={subtitle ?? (info.model && long ? `From ${formatSeconds(info.model.from / 1000)} to ${formatSeconds(info.model.to / 1000)} of the video` : when(info.at))}
          onDrill={host.toDrill}
        />
      )}

      {url && !host.embed && !busy && <Button label="Save a copy" icon="download-outline" variant="secondary" onPress={save} />}
      <DeleteLine label={info.bytes > 0 ? 'Delete this video and its 3D model' : 'Delete this 3D model'} onDelete={() => void deleteVideos([info.id]).then(onGone)} />
    </>
  );
}

/** Asks once more before it deletes. */
export function DeleteLine({ label, onDelete }: { label: string; onDelete: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <Pressable accessibilityRole="button" onPress={() => (sure ? onDelete() : setSure(true))} className="flex-row items-center justify-center gap-2 py-2">
      <Ionicons name="trash-outline" size={16} color={sure ? COLORS.rose : COLORS.soft} />
      <Text className={`text-sm ${sure ? 'font-bold text-rose' : 'text-ink-soft'}`}>{sure ? 'Tap again to delete for good' : label}</Text>
    </Pressable>
  );
}

/** One line in a list of saved videos. */
export function VideoRow({ v, onOpen }: { v: VideoInfo; onOpen: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onOpen} className="flex-row items-center gap-3 rounded-xl bg-ink/60 p-2 active:opacity-80">
      <View className="h-14 w-20 items-center justify-center overflow-hidden rounded-lg bg-ink-line">
        {v.poster ? <Image source={{ uri: v.poster }} resizeMode="cover" style={{ width: '100%', height: '100%' }} /> : <Ionicons name={FILMS[v.kind].icon as IconName} size={22} color={COLORS.pitch} />}
      </View>
      <View className="flex-1">
        <Text className="text-sm font-bold text-white">
          {v.title}
          {v.foot ? ` · ${v.foot} foot` : ''}
        </Text>
        <Text className="text-xs text-ink-soft">
          {formatSeconds(v.ms / 1000)} · {v.model ? '3D ready' : 'Tap to build 3D'}
        </Text>
      </View>
      {v.model?.judged ? (
        <Text className="text-lg font-black" style={{ color: scoreColor(v.model.score) }}>
          {v.model.score}%
        </Text>
      ) : (
        <Ionicons name={v.model ? 'cube' : 'cube-outline'} size={20} color={COLORS.soft} />
      )}
    </Pressable>
  );
}
