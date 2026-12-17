import { Stack } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';

import { useStudioHost } from '@/components/form/studioHost';
import { Ionicons } from '@/components/Icon';
import { Button, Card, Header, Screen } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { setVideoConsent, useVideoConsent } from '@/hooks/useVideoConsent';
import { knownProfiles } from '@/lib/profiles';
import { bytesText, groupVideos, isLeftOver, type VideoInfo } from '@/lib/video/library';
import { deleteVideos, listVideos, storageProblem, storageSpace, watchVideos, type Space } from '@/lib/video/store';

import { useSaveQuestion } from './SaveQuestion';
import { DeleteLine, TakeView, VideoRow } from './TakeView';

/** Everything that was saved, until the player deletes it. */
export function VideoLibrary({ group }: { group?: string }) {
  const host = useStudioHost();
  const consent = useVideoConsent();
  const { ask, sheet } = useSaveQuestion(host.age);
  const [all, setAll] = useState<VideoInfo[] | null>(null);
  const [problem, setProblem] = useState('');
  const [space, setSpace] = useState<Space | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [only, setOnly] = useState(group);
  const [sure, setSure] = useState(false);
  const first = useRef(true);
  const saving = consent?.answer === 'yes';

  const load = useCallback(async () => {
    try {
      const videos = await listVideos();
      setAll(videos);
      setSpace(await storageSpace());
      if (!first.current) return;
      first.current = false;
      // Straight from a result page with one video: open it.
      const just = videos.filter((v) => v.group === group);
      if (just.length === 1) setOpen(just[0].id);
    } catch (e) {
      setAll([]);
      setProblem(storageProblem(e));
    }
  }, [group]);
  useEffect(() => {
    void load();
    return watchVideos(() => void load());
  }, [load]);

  const shown = all?.find((v) => v.id === open);
  const groups = groupVideos(all ?? []).filter((g) => !only || g.id === only);
  const bytes = (all ?? []).reduce((n, v) => n + v.bytes, 0);
  const leaveGone = () => {
    setOpen(null);
    setOnly(undefined);
  };
  const back = () => {
    if (shown && !(only && groups[0]?.videos.length === 1)) setOpen(null);
    else host.close();
  };

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: 'My videos and 3D',
          headerShown: !host.embed,
          headerLeft: () => (
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} className="pr-3">
              <Ionicons name="chevron-back" size={24} color={COLORS.white} />
            </Pressable>
          ),
        }}
      />
      {host.embed && (
        <Pressable accessibilityRole="button" onPress={back} hitSlop={8} className="flex-row items-center gap-1 self-start">
          <Ionicons name="chevron-back" size={18} color={COLORS.pitch} />
          <Text className="text-sm font-semibold text-pitch">Back</Text>
        </Pressable>
      )}
      {sheet}
      {all === null || !host.ready ? (
        <Text className="text-sm text-ink-soft">Looking for your videos…</Text>
      ) : shown ? (
        <TakeView key={shown.id} info={shown} all={all} host={host} onGone={leaveGone} />
      ) : (
        <>
          <Header eyebrow="On this device only" title={only && groups[0] ? groups[0].title : 'My videos and 3D'} subtitle={only ? 'Pick a video to see it in 3D.' : 'Everything you filmed stays here until you delete it. Pick one to turn it into a 3D model of you.'} />
          {problem !== '' && (
            <Card className="border-amber">
              <Text className="text-sm leading-5 text-white">{problem}</Text>
            </Card>
          )}
          {groups.length === 0 && problem === '' && (
            <Card className="gap-2">
              <Text className="text-base font-bold text-white">{only ? 'Nothing was saved this time' : 'No videos yet'}</Text>
              <Text className="text-sm leading-5 text-slate-200">
                {only ? 'It was too short, or saving didn’t work on this device.' : saving ? 'Your next camera workout, check or test shows up here.' : 'Turn on saving below. Your next camera workout, check or test then shows up here.'}
              </Text>
            </Card>
          )}
          {groups.map((g) => (
            <Card key={g.id} className="gap-3">
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-1">
                  <Text className="text-base font-bold text-white">{g.title}</Text>
                  <Text className="text-xs text-ink-soft">
                    {new Date(g.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                    {g.bytes > 0 ? ` · ${bytesText(g.bytes)}` : ''}
                  </Text>
                  {isLeftOver(g.videos[0], knownProfiles()) && <Text className="text-xs text-amber">Of a player who was deleted from this device</Text>}
                </View>
              </View>
              {g.videos.map((v) => (
                <VideoRow key={v.id} v={v} onOpen={() => setOpen(v.id)} />
              ))}
              {g.videos.length > 1 && <DeleteLine label={`Delete these ${g.videos.length} videos`} onDelete={() => void deleteVideos(g.videos.map((v) => v.id)).then(leaveGone)} />}
            </Card>
          ))}
          {only && all.length > (groups[0]?.videos.length ?? 0) && <Button label="Show all my videos" variant="secondary" onPress={() => setOnly(undefined)} />}

          {!only && (
            <Card className="gap-3">
              <View className="flex-row items-center justify-between gap-3">
                <View className="flex-1">
                  <Text className="text-sm font-bold text-white">Save videos for 3D</Text>
                  <Text className="text-xs leading-4 text-ink-soft">{saving ? 'On. Turning it off keeps the videos you have.' : 'Off. The camera still counts and coaches, but nothing is saved and there’s no 3D.'}</Text>
                </View>
                <Switch accessibilityLabel="Save videos for 3D" value={saving} onValueChange={(on) => (on ? ask(() => {}, true) : setVideoConsent('no'))} trackColor={{ true: COLORS.pitch, false: COLORS.line }} thumbColor={COLORS.white} />
              </View>
              <Text className="text-xs leading-4 text-ink-soft">
                {all.length} {all.length === 1 ? 'video uses' : 'videos use'} {bytesText(bytes)}
                {space?.free != null ? `. There’s room for about ${bytesText(space.free)} more` : ''}. They are never uploaded or synced, so they’re only on this device. Clearing this site’s data or removing the app deletes them too.
              </Text>
              {space && !space.safe && bytes > 0 && (
                <Text className="text-xs leading-4 text-amber">
                  {host.embed ? 'If this device runs almost out of space, Android may clear them.' : 'If this device runs almost out of space, your browser may clear them by itself. Installing the app makes that less likely; for videos you really want to keep, use Save a copy.'}
                </Text>
              )}
              {all.length > 0 &&
                (sure ? (
                  <View className="gap-2">
                    <Text className="text-sm font-bold text-white">Delete all {all.length} videos and their 3D models? This can’t be undone.</Text>
                    <View className="flex-row gap-2">
                      <Button className="flex-1" label="Keep them" variant="secondary" onPress={() => setSure(false)} />
                      <Button
                        className="flex-1"
                        label="Delete all"
                        variant="danger"
                        onPress={() => {
                          setSure(false);
                          void deleteVideos(all.map((v) => v.id));
                        }}
                      />
                    </View>
                  </View>
                ) : (
                  <Button label="Delete all videos" icon="trash-outline" variant="ghost" onPress={() => setSure(true)} />
                ))}
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}
