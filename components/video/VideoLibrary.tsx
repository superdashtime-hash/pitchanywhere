import { StudioPage } from '@/components/form/StudioPage';

/** Native: videos are saved by the website's pages inside the app, so the list is one of those pages too. */
export function VideoLibrary({ group }: { group?: string }) {
  return <StudioPage path={group ? `/camera/videos?group=${encodeURIComponent(group)}` : '/camera/videos'} />;
}
