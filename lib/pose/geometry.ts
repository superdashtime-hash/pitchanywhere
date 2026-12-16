/** A MediaPipe pose landmark: image coords are normalized 0..1 (y down); world coords are metres. */
export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface PoseFrame {
  /** 33 normalized image landmarks. */
  image: Landmark[];
  /** 33 world landmarks (metres, hip-centred). Used for view-independent joint angles. */
  world?: Landmark[];
}

/** MediaPipe Pose landmark indices. */
export const L = {
  nose: 0,
  lShoulder: 11,
  rShoulder: 12,
  lElbow: 13,
  rElbow: 14,
  lWrist: 15,
  rWrist: 16,
  lHip: 23,
  rHip: 24,
  lKnee: 25,
  rKnee: 26,
  lAnkle: 27,
  rAnkle: 28,
  lHeel: 29,
  rHeel: 30,
  lFoot: 31,
  rFoot: 32,
} as const;

/** Skeleton edges for drawing. */
export const SKELETON: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 29], [29, 31], [27, 31],
  [24, 26], [26, 28], [28, 30], [30, 32], [28, 32],
];

export const visible = (l: Landmark | undefined, min = 0.5) => !!l && (l.visibility ?? 1) >= min;

/** Shoulders, hips, knees and ankles must all be visible to judge a movement. */
const REQUIRED = [L.lShoulder, L.rShoulder, L.lHip, L.rHip, L.lKnee, L.rKnee, L.lAnkle, L.rAnkle];

export const bodyVisible = (image: Landmark[] | undefined) => !!image && REQUIRED.every((i) => visible(image[i]));

/** Side-on exercises only show one side of the body. Returns the clearer one: shoulder, hip, knee, ankle. */
export function visibleSide(image: Landmark[] | undefined): number[] | null {
  if (!image) return null;
  const sides = [REQUIRED.filter((_, i) => i % 2 === 0), REQUIRED.filter((_, i) => i % 2 === 1)];
  const sure = (ids: number[]) => Math.min(...ids.map((i) => image[i].visibility ?? 1));
  const best = sure(sides[0]) >= sure(sides[1]) ? sides[0] : sides[1];
  return best.every((i) => visible(image[i])) ? best : null;
}

export function dist2(a: Landmark, b: Landmark, aspect = 1) {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

export function mid(a: Landmark, b: Landmark): Landmark {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1) };
}

/** Angle ABC in degrees, in 3D. */
export function angle3(a: Landmark, b: Landmark, c: Landmark): number {
  const v1 = [a.x - b.x, a.y - b.y, a.z - b.z];
  const v2 = [c.x - b.x, c.y - b.y, c.z - b.z];
  const dot = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
  const n = Math.hypot(...v1) * Math.hypot(...v2);
  if (n === 0) return 180;
  return (Math.acos(Math.max(-1, Math.min(1, dot / n))) * 180) / Math.PI;
}

/** Rolling window of timestamped numbers. */
export class Window {
  private items: { t: number; v: number }[] = [];
  constructor(private spanMs: number) {}
  push(t: number, v: number) {
    this.items.push({ t, v });
    while (this.items.length && t - this.items[0].t > this.spanMs) this.items.shift();
  }
  get values() {
    return this.items.map((i) => i.v);
  }
  get size() {
    return this.items.length;
  }
  max() {
    return this.items.reduce((m, i) => Math.max(m, i.v), -Infinity);
  }
  min() {
    return this.items.reduce((m, i) => Math.min(m, i.v), Infinity);
  }
  std() {
    const n = this.items.length;
    if (n < 2) return 0;
    const mean = this.items.reduce((s, i) => s + i.v, 0) / n;
    return Math.sqrt(this.items.reduce((s, i) => s + (i.v - mean) ** 2, 0) / n);
  }
  clear() {
    this.items = [];
  }
}

/**
 * How to fit the camera picture on screen. Filling it is nicer, but only when that trims
 * a bit off the sides: head and feet must stay visible, so otherwise show the whole picture.
 */
export function cameraFit(videoAspect: number, screenAspect: number): 'cover' | 'contain' {
  const sideCrop = 1 - screenAspect / videoAspect;
  return sideCrop >= 0 && sideCrop <= 0.45 ? 'cover' : 'contain';
}
