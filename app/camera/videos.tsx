import { Stack, useLocalSearchParams } from 'expo-router';

import { VideoLibrary } from '@/components/video/VideoLibrary';

/** Saved videos and their 3D models. `group` opens what was just filmed. */
export default function VideosPage() {
  const { group } = useLocalSearchParams<{ group?: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'My videos and 3D' }} />
      <VideoLibrary group={group || undefined} />
    </>
  );
}
