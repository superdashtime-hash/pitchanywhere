import type { CameraLink } from '@/lib/cast/camera';

/** The TV page is opened in a browser, so the app itself has no picture to show (see TvPicture.web.tsx). */
export function TvPicture(_: { link: CameraLink; fit: 'cover' | 'contain'; onAspect: (aspect: number | null) => void }) {
  return null;
}
