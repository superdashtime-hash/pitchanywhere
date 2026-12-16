/** Coordinates as short text, for storage. */

/** Millimetres in two bytes: plus or minus 32 m. The lowest value stands for "not seen". */
const NONE = -32768;

export function pack(v: Float32Array): string {
  let out = '';
  for (const x of v) {
    const n = Number.isNaN(x) ? NONE : Math.max(-32767, Math.min(32767, Math.round(x * 1000)));
    out += String.fromCharCode(n & 255, (n >> 8) & 255);
  }
  return btoa(out);
}

export function unpack(s: string): Float32Array {
  const raw = atob(s);
  const out = new Float32Array(raw.length / 2);
  for (let i = 0; i < out.length; i++) {
    const n = ((raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8)) << 16) >> 16;
    out[i] = n === NONE ? NaN : n / 1000;
  }
  return out;
}
