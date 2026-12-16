/** Browser full screen (hides the address bar). Does nothing on native or where unsupported, e.g. iPhone Safari. */
const doc = () => (typeof document === 'undefined' ? undefined : document);

export const canFullscreen = () => Boolean(doc()?.fullscreenEnabled);
export const isFullscreen = () => Boolean(doc()?.fullscreenElement);

/** Must be called from a tap or click. */
export function enterFullscreen() {
  if (canFullscreen() && !isFullscreen()) doc()?.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
}

export function exitFullscreen() {
  if (isFullscreen()) doc()?.exitFullscreen().catch(() => {});
}
