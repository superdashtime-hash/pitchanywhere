/**
 * Remembers exactly how the ball looked a moment ago and finds that same look nearby. From one picture to the next
 * even a spinning ball hardly changes, so this holds on where its colours are no different from what's behind it.
 */
import type { Near, Pixels, Spot } from '@/lib/ball/color';

export class Patch {
  private values: number[] = [];
  private r = 0;
  /** How rich the look is. A plain white patch matches a white wall everywhere. */
  private detail = 0;

  /** As different as the same ball can look a moment later. */
  private get limit() {
    return 22 + this.detail * 0.32;
  }

  forget() {
    this.r = 0;
  }

  remember(img: Pixels, cx: number, cy: number, r: number) {
    const size = Math.max(2, Math.round(r * 0.85));
    const values: number[] = [];
    const x0 = Math.round(cx);
    const y0 = Math.round(cy);
    if (x0 - size < 0 || y0 - size < 0 || x0 + size >= img.width || y0 + size >= img.height) return;
    const sum = [0, 0, 0];
    for (let y = -size; y <= size; y++) {
      for (let x = -size; x <= size; x++) {
        if (x * x + y * y > size * size) continue;
        const i = ((y0 + y) * img.width + x0 + x) * 4;
        for (let c = 0; c < 3; c++) {
          values.push(img.data[i + c]);
          sum[c] += img.data[i + c];
        }
      }
    }
    const n = values.length / 3;
    this.detail = values.reduce((m, v, i) => m + Math.abs(v - sum[i % 3] / n), 0) / n;
    this.values = values;
    this.r = size;
  }

  /** Whether what is here now looks nothing like the ball did. */
  changed(img: Pixels, cx: number, cy: number): boolean {
    const x = Math.round(cx);
    const y = Math.round(cy);
    const { r } = this;
    if (!r || x - r < 2 || y - r < 2 || x + r >= img.width - 2 || y + r >= img.height - 2) return false;
    // The last place may be a little off, and half a pixel of movement already changes a lot on a ball with a pattern.
    const most = this.limit * 1.5;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (this.off(img, x + dx, y + dy, most) <= most) return false;
    return true;
  }

  /** Average difference per pixel with the ball placed here. Stops counting once it is above `stop`. */
  private off(img: Pixels, cx: number, cy: number, stop: number): number {
    const { r: size, values } = this;
    let total = 0;
    let k = 0;
    const enough = (stop * values.length) / 3;
    for (let y = -size; y <= size; y++) {
      for (let x = -size; x <= size; x++) {
        if (x * x + y * y > size * size) continue;
        const i = ((cy + y) * img.width + cx + x) * 4;
        total += Math.abs(img.data[i] - values[k]) + Math.abs(img.data[i + 1] - values[k + 1]) + Math.abs(img.data[i + 2] - values[k + 2]);
        k += 3;
      }
      if (total > enough) return Infinity;
    }
    return (total * 3) / values.length;
  }

  /** The best match within reach, if it is a good one and clearly better than just beside it. */
  find(img: Pixels, near: Near): Spot | null {
    if (!this.r) return null;
    const { r: size } = this;
    const limit = this.limit;
    const off = (x: number, y: number, stop: number) => this.off(img, x, y, stop);
    const fits = (x: number, y: number) => x - size >= 0 && y - size >= 0 && x + size < img.width && y + size < img.height;
    let best: { x: number; y: number; off: number } | null = null;
    const reach = Math.min(near.reach, 14);
    for (let y = Math.ceil(near.y - reach); y <= near.y + reach; y++) {
      for (let x = Math.ceil(near.x - reach); x <= near.x + reach; x++) {
        if (Math.hypot(x - near.x, y - near.y) > reach || !fits(x, y)) continue;
        const o = off(x, y, best?.off ?? limit);
        if (o < (best?.off ?? limit)) best = { x, y, off: o };
      }
    }
    if (!best) return null;
    const { x, y } = best;
    const beside = [[size, 0], [-size, 0], [0, size], [0, -size]].filter(([a, b]) => fits(x + a, y + b)).map(([a, b]) => off(x + a, y + b, Infinity));
    // Plain surfaces match just as well a little further along.
    if (beside.length < 2 || Math.min(...beside) < best.off * 1.5 + 8) return null;
    /** Between two pixels: the bottom of the curve through the three nearest. */
    const part = (a: number, b: number) => (Number.isFinite(a) && Number.isFinite(b) && a + b - 2 * best.off > 0.01 ? Math.max(-0.5, Math.min(0.5, (a - b) / (2 * (a + b - 2 * best.off)))) : 0);
    const at = (a: number, b: number) => (fits(x + a, y + b) ? off(x + a, y + b, Infinity) : Infinity);
    return { x: x + part(at(-1, 0), at(1, 0)), y: y + part(at(0, -1), at(0, 1)), score: Math.max(0.3, 0.8 - best.off / (limit * 2)) };
  }
}
