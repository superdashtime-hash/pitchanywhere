/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BallColor, type Pixels } from '@/lib/ball/color';
import { Patch } from '@/lib/ball/patch';
import { Scene } from '@/lib/ball/scene';
import { addStats, areaCounts, placeText, TouchDetector } from '@/lib/ball/touches';
import { BallTracker, GRAVITY, metreInPicture, tapToPicture, type BallCandidate, type BallFix } from '@/lib/ball/tracker';
import { createAnalyzer } from '@/lib/pose/analyzers';
import { L, type Landmark, type PoseFrame } from '@/lib/pose/geometry';
import { combineSets } from '@/lib/pose/workout';

const ASPECT = 4 / 3;
const METRE = 0.4;
const FLOOR = 2.2;
const R = 0.11;

/** A standing player, in metres (x right, y down, floor at 2.2). Parts can be moved. */
function player(moved: Partial<Record<keyof typeof L, [number, number]>> = {}): PoseFrame {
  const m: Record<keyof typeof L, [number, number]> = {
    nose: [1.6, 0.65], lShoulder: [1.8, 0.85], rShoulder: [1.4, 0.85], lElbow: [1.95, 1.1], rElbow: [1.25, 1.1], lWrist: [2.1, 1.3], rWrist: [1.1, 1.3],
    lHip: [1.72, 1.35], rHip: [1.48, 1.35], lKnee: [1.74, 1.75], rKnee: [1.46, 1.75], lAnkle: [1.75, 2.12], rAnkle: [1.45, 2.12],
    lHeel: [1.75, 2.17], rHeel: [1.45, 2.17], lFoot: [1.78, 2.17], rFoot: [1.42, 2.17], ...moved,
  };
  const image: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  const world = image.map((l) => ({ ...l }));
  for (const k of Object.keys(m) as (keyof typeof L)[]) {
    const [x, y] = m[k];
    image[L[k]] = { x: (x * METRE) / ASPECT, y: y * METRE, z: 0, visibility: 1 };
    world[L[k]] = { x: x - 1.6, y: y - 1.35, z: 0, visibility: 1 };
  }
  return { image, world };
}

/** Repeatable noise. */
function noise(seed = 7) {
  let s = seed;
  return (size: number) => {
    s = (s * 16807) % 2147483647;
    return (s / 2147483647 - 0.5) * 2 * size;
  };
}

type Hit = { at: [number, number]; v: [number, number]; pose?: PoseFrame; roll?: boolean };

/** Plays a list of hits: the ball starts at each `at` and flies (or rolls) with speed `v` until `until`. */
function play(hits: (Hit & { secs: number })[], o: { fps?: number; jitter?: number; drop?: (t: number) => boolean } = {}) {
  const det = new TouchDetector(ASPECT);
  const n = noise();
  const fps = o.fps ?? 30;
  let start = 0;
  const found = [];
  const total = hits.reduce((a, h) => a + h.secs, 0);
  let i = 0;
  for (let f = 0; f <= (total + 0.6) * fps; f++) {
    const t = f / fps;
    while (i < hits.length - 1 && t - start >= hits[i].secs) start += hits[i++].secs;
    const h = hits[i];
    const dt = Math.min(t - start, h.secs);
    // The kicking leg is only up around the moment of contact.
    const next = hits[i + 1];
    const pose = dt < 0.12 && h.pose ? h.pose : next?.pose && h.secs - dt < 0.12 ? next.pose : player();
    const x = h.at[0] + h.v[0] * dt + n(o.jitter ?? 0.006);
    const y = h.at[1] + h.v[1] * dt + (h.roll ? 0 : (GRAVITY * dt * dt) / 2) + n(o.jitter ?? 0.006);
    const fix: BallFix | null = t > total || o.drop?.(t) ? null : { t: t * 1000, x: x * METRE, y: y * METRE, r: R * METRE, metre: METRE };
    found.push(...det.update(fix, pose, t * 1000));
  }
  return { found, stats: det.stats, streak: det.streak };
}

const rightUp = player({ rKnee: [1.46, 1.7], rAnkle: [1.46, 1.95], rHeel: [1.46, 2.0], rFoot: [1.5, 1.93] });
const leftUp = player({ lKnee: [1.74, 1.7], lAnkle: [1.74, 1.95], lHeel: [1.74, 2.0], lFoot: [1.7, 1.93] });
const onRight: [number, number] = [1.5, 1.93 - R - 0.04];
const onLeft: [number, number] = [1.7, 1.93 - R - 0.04];
/** Up and back down to the same height. */
const air = (v: number) => (2 * v) / GRAVITY;


test('counts every juggle, with the right foot and an unbroken streak', () => {
  const hits = Array.from({ length: 10 }, (_, i) => {
    const right = i % 2 === 0;
    return { at: right ? onRight : onLeft, v: [((right ? 0.2 : -0.2) / air(3.5)) as number, -3.5] as [number, number], pose: right ? rightUp : leftUp, secs: air(3.5) };
  });
  const drop = { at: [1.5, 1.2] as [number, number], v: [0, 0] as [number, number], secs: Math.sqrt((2 * (onRight[1] - 1.2)) / GRAVITY) };
  for (const fps of [30, 60, 24]) {
    const { stats } = play([drop, ...hits], { fps });
    assert.equal(stats.touches, 10, `${fps} fps`);
    assert.equal(stats.bestStreak, 10, `${fps} fps`);
    assert.deepEqual([stats.left, stats.right], [5, 5], `${fps} fps`);
    assert.deepEqual(areaCounts(stats), { 'right foot': 5, 'left foot': 5 });
    assert.equal(stats.aerial, 10);
    assert.equal(stats.bestOneFoot, 1);
    assert.ok(stats.peak > 0.7 && stats.peak < 1.3, `peak ${stats.peak}`);
  }
});

test('still counts when the ball is blurred away around some touches', () => {
  const t = air(3);
  const hits = Array.from({ length: 8 }, () => ({ at: onRight, v: [0, -3] as [number, number], pose: rightUp, secs: t }));
  const { stats } = play([{ at: onRight, v: [0, -3], secs: t }, ...hits], { jitter: 0.012, drop: (s) => Math.abs((s % (2 * t)) - t) < 0.04 });
  assert.equal(stats.touches, 8);
  assert.deepEqual(areaCounts(stats), { 'right foot': 8 });
  assert.equal(stats.bestOneFoot, 8);
});

test('tells thigh, chest and head apart', () => {
  const thighUp = player({ rKnee: [1.42, 1.4], rAnkle: [1.45, 1.75], rHeel: [1.45, 1.8], rFoot: [1.45, 1.85] });
  const from = (at: [number, number], pose: PoseFrame) => ({ at, v: [0, -3] as [number, number], pose, secs: air(3) });
  const up = (at: [number, number]) => ({ at, v: [0, -3] as [number, number], secs: air(3) });
  const thigh: [number, number] = [1.44, 1.38 - R - 0.08];
  const head: [number, number] = [1.6, 0.53 - R - 0.1];
  assert.deepEqual(Object.keys(play([up(thigh), from(thigh, thighUp), from(thigh, thighUp)]).stats.places), ['right thigh']);
  assert.deepEqual(play([up(head), from(head, player()), from(head, player())]).stats.places, { head: 2 });
  // Chest: the ball comes in from the side and drops down dead.
  const chest = play([{ at: [0.4, 0.85], v: [4, -0.8], secs: 0.29 }, { at: [1.58, 1.02], v: [0.1, -0.8], secs: 0.3 }]);
  assert.deepEqual(chest.stats.places, { chest: 1 });
});

test('a bounce ends the streak and is not a touch, and neither is a catch', () => {
  const t = air(3);
  const kick = { at: onRight, v: [0, -3] as [number, number], pose: rightUp, secs: t };
  // Third kick goes wide, lands on the floor away from the feet and bounces.
  const wide = { ...kick, v: [1, -3] as [number, number], secs: 0.72 };
  const landX = onRight[0] + 0.72;
  const bounce = { at: [2.22, FLOOR - R] as [number, number], v: [1, -2.4] as [number, number], secs: air(2.4) };
  assert.ok(landX > 2);
  const missed = play([{ ...kick, pose: undefined }, kick, wide, bounce]);
  assert.equal(missed.stats.touches, 2);
  assert.equal(missed.streak, 0);

  const hands = player({ rWrist: [1.45, 1.36], lWrist: [1.6, 1.36] });
  const caught = play([{ ...kick, pose: undefined }, { ...kick, secs: 0.3 }, { at: [1.5, 1.32], v: [0, 0], pose: hands, roll: true, secs: 1 }]);
  assert.equal(caught.stats.touches, 1);
  assert.equal(caught.streak, 0);
});

test('a ball in free flight or lying still has no touches', () => {
  assert.equal(play([{ at: [0.4, 1.8], v: [1.5, -4.5], secs: 0.95 }], { jitter: 0.012 }).stats.touches, 0);
  assert.equal(play([{ at: [1.5, FLOOR - R], v: [0, 0], roll: true, secs: 3 }], { jitter: 0.012 }).stats.touches, 0);
});

test('passes along the floor: inside and outside of the foot, not aerial', () => {
  const y = FLOOR - R;
  // Right foot stands at x 1.42. The midline is to its right in the picture.
  const tick = play([
    { at: [1.6, y], v: [0, 0], roll: true, secs: 0.5 },
    { at: [1.6, y], v: [0, 0], roll: true, secs: 0.01 },
    { at: [1.58, y], v: [1.8, 0], roll: true, secs: 0.6 },
  ]);
  assert.equal(tick.stats.touches, 1);
  assert.equal(tick.stats.aerial, 0);
  const out = play([
    { at: [1.28, y], v: [0, 0], roll: true, secs: 0.5 },
    { at: [1.26, y], v: [-2, 0], roll: true, secs: 0.5 },
  ]);
  assert.deepEqual(out.stats.places, { 'right foot outside': 1 });
});

test('tracker needs two agreeing looks, follows a fast ball and lets go when it is gone', () => {
  const tr = new BallTracker();
  const c = (x: number, y: number, score = 0.6): BallCandidate => ({ x, y, r: 0.044, score });
  assert.equal(tr.update([c(0.5, 0.5)], 0, METRE), null);
  assert.ok(tr.update([c(0.52, 0.5)], 33, METRE));
  // 8 m/s is about 0.11 picture heights per frame. A decoy with a better score sits elsewhere.
  for (let i = 2; i < 6; i++) {
    const fix = tr.update([c(0.52 + 0.107 * (i - 1), 0.5, 0.5), c(0.1, 0.1, 0.95)], i * 33, METRE);
    assert.ok(fix && Math.abs(fix.x - (0.52 + 0.107 * (i - 1))) < 1e-6, `frame ${i}`);
  }
  assert.equal(tr.update([], 300, METRE), null);
  assert.ok(tr.locked);
  tr.update([], 800, METRE);
  assert.ok(!tr.locked);
  // Far too big to be a ball, however sure the detector is.
  assert.equal(tr.update([{ x: 0.5, y: 0.5, r: 0.3, score: 1 }], 900, METRE), null);
  tr.update([{ x: 0.5, y: 0.5, r: 0.3, score: 1 }], 930, METRE);
  assert.ok(!tr.locked);
});

function picture(w: number, h: number, paint: (x: number, y: number) => [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...paint(x, y), 255], (y * w + x) * 4);
  return { data, width: w, height: h };
}

test('finds the ball by colour after it moved, and knows when colour cannot help', () => {
  const scene = (bx: number, by: number, ball: [number, number, number]) =>
    picture(160, 120, (x, y) => (Math.hypot(x - bx, y - by) <= 8 ? ball : (x * 7 + y * 13) % 5 < 2 ? [90, 100, 95] : [150, 150, 140]));
  const color = new BallColor();
  color.learn(scene(40, 60, [230, 120, 30]), 40, 60, 8, 1);
  assert.ok(color.usable);
  const hit = color.find(scene(101, 33, [230, 120, 30]), 8, { x: 90, y: 40, reach: 40 });
  assert.ok(hit && Math.hypot(hit.x - 101, hit.y - 33) < 1, JSON.stringify(hit));
  assert.equal(color.find(picture(160, 120, () => [150, 150, 140]), 8), null);

  // A patch with exactly the ball's colours that was there before is background; the ball is the one that moved.
  const decoy = (bx: number, by: number) => picture(160, 120, (x, y) => (Math.hypot(x - bx, y - by) <= 8 || Math.hypot(x - 60, y - 60) <= 8 ? [230, 120, 30] : [150, 150, 140]));
  const scenery = new Scene();
  for (let i = 0; i < 6; i++) scenery.update(decoy(30, 100), i * 33);
  const now = decoy(110, 60);
  scenery.update(now, 200);
  const moved = color.find(now, 8, { x: 82, y: 60, reach: 50 }, scenery.moved);
  assert.ok(moved && Math.abs(moved.x - 110) < 1, JSON.stringify(moved));

  const taught = new BallColor();
  const r = taught.teach(scene(80, 60, [40, 60, 200]), 79, 61, 4);
  assert.ok(Math.abs(r - 8) <= 2, `radius ${r}`);

  const same = new BallColor();
  same.learn(scene(40, 60, [150, 150, 140]), 40, 60, 8, 1);
  assert.ok(!same.usable);
});

test('the scene corrects changing light, also in front of a white wall, and starts over when the camera turns', () => {
  const textured = (k: number) => picture(160, 120, (x, y) => ((x * 7 + y * 13) % 5 < 2 ? [90 * k, 100 * k, 95 * k] : [150 * k, 150 * k, 140 * k]));
  const a = new Scene();
  for (let i = 0; i < 5; i++) a.update(textured(1), i * 33);
  const dim = textured(0.7);
  a.update(dim, 165);
  assert.ok(Math.abs(dim.data[0] - 90) < 4 && a.moved!.every((v) => v === 0), `corrected to ${dim.data[0]}`);
  a.update(picture(160, 120, (x) => (x % 20 < 10 ? [240, 30, 30] : [20, 20, 240])), 300);
  assert.equal(a.moved, null);

  // A player changing shade in front of pure white: the light is the same, so the colours must stay as they are.
  const wall = (shade: number) => picture(160, 120, (x) => (x < 40 ? [shade, shade, shade] : [255, 255, 255]));
  const b = new Scene();
  for (let i = 0; i < 5; i++) b.update(wall(60), i * 33);
  const same = wall(120);
  b.update(same, 165);
  assert.equal(same.data[0], 120);
});

test('the remembered look finds a ball in the colours of its background, and notices it has gone', () => {
  const noise = (x: number, y: number) => 100 + ((x * 31 + y * 17) % 7) * 6;
  const view = (bx: number) =>
    picture(160, 120, (x, y) => {
      const v = Math.hypot(x - bx, y - 60) <= 8 ? ((Math.floor((x - bx + 20) / 4) + Math.floor((y - 40) / 4)) % 2 ? 60 : 180) : noise(x, y);
      return [v, v, v];
    });
  const patch = new Patch();
  patch.remember(view(60), 60, 60, 8);
  const hit = patch.find(view(67), { x: 62, y: 60, reach: 12 });
  assert.ok(hit && Math.hypot(hit.x - 67, hit.y - 60) < 0.6, JSON.stringify(hit));
  assert.ok(!patch.changed(view(61), 60, 60));
  assert.ok(patch.changed(view(120), 60, 60));
  assert.equal(patch.find(view(120), { x: 60, y: 60, reach: 12 }), null);
});

test('tracker waits for a ball that went over the top, and picks it up again on its way down', () => {
  const tr = new BallTracker(ASPECT);
  const v0 = -5.5;
  const at = (t: number): BallCandidate => ({ x: 0.6, y: 0.5 + (v0 * t + (GRAVITY * t * t) / 2) * METRE, r: 0.044, score: 0.6 });
  let gone = 0;
  let back = 0;
  for (let f = 0; f < 34; f++) {
    const c = at(f / 30);
    const seen = c.y > 0.02;
    const fix = tr.update(seen ? [c] : [], (f * 1000) / 30, METRE, 0.9);
    if (!seen) gone++;
    else if (gone && fix && Math.abs(fix.y - c.y) < 0.02) back++;
    if (!seen) assert.ok(tr.locked, `let go after ${gone} frames`);
  }
  assert.ok(gone > 8 && back > 4, `gone ${gone}, back ${back}`);
});

/** Juggling on one foot, seen with mistakes: `see` gets the seconds to the nearest contact. */
function juggle(fps: number, see: (near: number, f: number) => boolean, stray?: (f: number) => number) {
  const det = new TouchDetector(ASPECT);
  const t0 = air(3);
  for (let f = 0; f < fps * t0 * 6.5; f++) {
    const t = f / fps;
    const dt = t % t0;
    const near = Math.min(dt, t0 - dt);
    const off = stray?.(f) ?? 0;
    const y = onRight[1] - 3 * dt + (GRAVITY * dt * dt) / 2;
    const fix = { t: t * 1000, x: (onRight[0] + off) * METRE, y: (y - off) * METRE, r: R * METRE, metre: METRE };
    det.update(see(near, f) ? fix : null, near < 0.12 ? rightUp : player(), t * 1000);
  }
  return det.stats;
}

test('counts touches the camera never saw: hidden by the leg, few pictures a second, or one wrong position', () => {
  const wanted = { 'right foot top': 6 };
  const total = (s: { places: Record<string, number> }) => Object.entries(s.places).filter(([k]) => k.startsWith('right foot')).reduce((a, [, n]) => a + n, 0);
  for (const [name, s] of Object.entries({
    hidden: juggle(30, (near) => near > 0.11),
    slow: juggle(15, () => true),
    holes: juggle(30, (_, f) => f % 4 !== 1),
    stray: juggle(30, () => true, (f) => (f % 23 === 11 ? 0.3 : 0)),
  })) {
    assert.deepEqual([name, s.touches, s.bestStreak, total(s)], [name, wanted['right foot top'], 6, 6]);
  }
});

test('scale, taps and totals', () => {
  assert.ok(Math.abs(metreInPicture(player(), ASPECT)! - METRE) < 0.01);
  // Mirrored: a tap on the left of the screen is the right of the picture. Bars above and below are outside.
  assert.deepEqual(tapToPicture({ x: 0, y: 400 }, { w: 400, h: 800 }, ASPECT, 'contain'), { x: 1, y: 0.5 });
  assert.equal(tapToPicture({ x: 200, y: 20 }, { w: 400, h: 800 }, ASPECT, 'contain'), null);
  const a = { touches: 3, aerial: 2, left: 1, right: 2, bestStreak: 2, bestOneFoot: 1, peak: 1.2, seenMs: 100, places: { 'left foot top': 1, 'right foot inside': 2 } };
  const sum = addStats([a, undefined, { ...a, bestStreak: 5 }]);
  assert.deepEqual([sum.touches, sum.bestStreak, sum.places['right foot inside']], [6, 5, 4]);
  assert.deepEqual(areaCounts(sum), { 'left foot': 2, 'right foot': 4 });
  assert.equal(placeText('left foot inside'), 'Left foot, inside');
});

test('the juggling analyzer reports streaks and places, and sets add up', () => {
  const a = createAnalyzer('juggling', ASPECT);
  const t0 = air(3);
  const fps = 30;
  for (let f = 0; f < fps * t0 * 5.5; f++) {
    const t = f / fps;
    const dt = t % t0;
    const pose = dt < 0.12 || t0 - dt < 0.12 ? rightUp : player();
    const fix = { t: t * 1000, x: onRight[0] * METRE, y: (onRight[1] - 3 * dt + (GRAVITY * dt * dt) / 2) * METRE, r: R * METRE, metre: METRE };
    a.update(pose, t * 1000, { t: t * 1000, fix });
  }
  const s = a.summary();
  assert.equal(s.reps, 5);
  assert.equal(s.ball?.bestOneFoot, 5);
  const two = combineSets([s, s]);
  assert.deepEqual([two.reps, two.ball?.touches, two.ball?.bestStreak], [10, 10, 5]);
  assert.equal(combineSets([{ reps: 1, score: 1, trackedMs: 1, issues: [] }]).ball, undefined);
});
