/** The player's real height in metres, for everything that measures from the camera picture. Set when their settings load. */
let height: number | undefined;

export const playerHeight = () => height;

export function setPlayerHeight(metres: number | undefined) {
  height = metres && metres > 0.8 && metres < 2.4 ? metres : undefined;
}
