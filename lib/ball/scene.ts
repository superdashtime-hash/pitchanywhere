/**
 * Remembers what the place looks like without the ball. That gives two things:
 *  - light: when the sun goes in or the camera adjusts itself, the picture is corrected back, so learned colours still fit;
 *  - motion: what really moved, also when it's only a blur with no colour of its own.
 */
import type { Pixels } from '@/lib/ball/color';

/** Compared with the picture this long ago: long enough for a slow ball to have moved, short enough for a fast one. */
const BACK_MS = 100;
const KEEP_MS = 300;

export class Scene {
  private mean: Float32Array | null = null;
  private width = 0;
  private history: { t: number; data: Uint8ClampedArray }[] = [];
  private gain = [1, 1, 1];
  /** How much a still pixel usually differs from one picture to the next. */
  private flicker = 0;
  /** 1 where something moved, per pixel. Null until there is something to compare with, and while the camera itself moves. */
  moved: Uint8Array | null = null;
  /** 1 where something is that isn't part of the place, moving or not. */
  covered: Uint8Array | null = null;
  /** Average brightness of the picture as the camera gave it, 0..255. */
  brightness = 128;

  /** Corrects the picture in place and works out what moved. */
  update(img: Pixels, t: number) {
    const { data, width, height } = img;
    const n = width * height;
    if (!this.mean || this.width !== width || this.mean.length !== n * 3) {
      this.mean = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) this.mean[i * 3 + c] = data[i * 4 + c];
      this.width = width;
      this.history = [];
      this.gain = [1, 1, 1];
    }
    const { mean } = this;

    // The middle ratio over the whole picture: the player and the ball are too small to change it.
    const step = Math.max(1, Math.floor(n / 1200));
    const lut: Uint8ClampedArray[] = [];
    let bright = 0;
    let looked = 0;
    for (let c = 0; c < 3; c++) {
      const ratios: number[] = [];
      for (let i = c; i < n; i += step) {
        const now = data[i * 4 + c];
        const before = mean[i * 3 + c];
        bright += now;
        looked++;
        // Pure white that stays pure white says nothing changed. Leaving it out would let a moving player decide.
        if (now >= 245 && before >= 240) ratios.push(1);
        else if (now > 12 && now < 245 && before > 12 && before < 245) ratios.push(before / now);
      }
      if (ratios.length > 60) {
        ratios.sort((a, b) => a - b);
        this.gain[c] = Math.max(0.3, Math.min(3.5, ratios[ratios.length >> 1]));
      }
      const g = Math.abs(this.gain[c] - 1) < 0.03 ? 1 : this.gain[c];
      lut.push(Uint8ClampedArray.from({ length: 256 }, (_, v) => v * g));
    }
    this.brightness = bright / Math.max(1, looked);
    for (let i = 0; i < n * 4; i += 4) {
      data[i] = lut[0][data[i]];
      data[i + 1] = lut[1][data[i + 1]];
      data[i + 2] = lut[2][data[i + 2]];
    }

    while (this.history.length && t - this.history[0].t > KEEP_MS) this.history.shift();
    let earlier: Uint8ClampedArray | null = null;
    for (const h of this.history) if (t - h.t >= BACK_MS) earlier = h.data;
    this.history.push({ t, data });

    // How much a still pixel flickers: more in a dim room.
    const flicker: number[] = [];
    for (let i = 0; i < n; i += step) flicker.push(this.off(data, i));
    flicker.sort((a, b) => a - b);
    const dim = Math.max(0.45, Math.min(1, this.brightness / 110));
    const typical = flicker[flicker.length >> 1] ?? 0;
    // Suddenly different nearly everywhere: not flicker, but another view.
    const turned = earlier !== null && typical > this.flicker * 3 + 20;
    this.flicker += (typical - this.flicker) * 0.1;
    const limit = Math.max(36 * dim, 8 + 3.2 * typical);

    const moved = new Uint8Array(n);
    const covered = new Uint8Array(n);
    let count = 0;
    for (let i = 0; i < n; i++) {
      const j = i * 4;
      const k = i * 3;
      const far = this.off(data, i) > limit;
      if (far) covered[i] = 1;
      if (far && earlier) {
        const change = Math.abs(data[j] - earlier[j]) + Math.abs(data[j + 1] - earlier[j + 1]) + Math.abs(data[j + 2] - earlier[j + 2]);
        if (change > limit) {
          moved[i] = 1;
          count++;
        }
      }
      // Things that stop become part of the background after a few seconds.
      const rate = far ? 0.012 : 0.05;
      mean[k] += (data[j] - mean[k]) * rate;
      mean[k + 1] += (data[j + 1] - mean[k + 1]) * rate;
      mean[k + 2] += (data[j + 2] - mean[k + 2]) * rate;
    }
    this.covered = covered;
    if (turned || count > n * 0.35) {
      // The camera was picked up or turned: start over with what it sees now.
      this.mean = null;
      this.flicker = 0;
      this.moved = null;
      this.covered = null;
    } else this.moved = earlier ? moved : null;
  }

  /** 0..1: how much of a round spot (in pixels) is marked in one of the maps above. */
  share(map: Uint8Array | null, cx: number, cy: number, r: number): number {
    if (!map) return 0;
    const height = map.length / this.width;
    let n = 0;
    let on = 0;
    for (let y = Math.max(0, Math.ceil(cy - r)); y <= Math.min(height - 1, cy + r); y++) {
      for (let x = Math.max(0, Math.ceil(cx - r)); x <= Math.min(this.width - 1, cx + r); x++) {
        if (Math.hypot(x - cx, y - cy) > r) continue;
        n++;
        on += map[y * this.width + x];
      }
    }
    return n ? on / n : 0;
  }

  private off(data: Uint8ClampedArray, i: number) {
    const m = this.mean!;
    return Math.abs(data[i * 4] - m[i * 3]) + Math.abs(data[i * 4 + 1] - m[i * 3 + 1]) + Math.abs(data[i * 4 + 2] - m[i * 3 + 2]);
  }
}
