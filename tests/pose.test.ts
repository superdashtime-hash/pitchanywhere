/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createAnalyzer } from '@/lib/pose/analyzers';
import { cameraFit } from '@/lib/pose/geometry';
import type { Landmark, PoseFrame } from '@/lib/pose/geometry';
import { PoseStabilizer } from '@/lib/pose/stabilizer';
import { combineSets, type TrackKind } from '@/lib/pose/workout';

interface P { cx?: number; bend?: number; stance?: number; liftL?: number; liftR?: number; valgusL?: number; valgusR?: number; armSwing?: number; torsoScale?: number; hipTilt?: number }
/** Front-view synthetic pose. bend = knee flexion (deg from straight). */
function pose(o: P): PoseFrame {
  const cx = o.cx ?? 0.5, bend = o.bend ?? 0, st = o.stance ?? 0.09, a = ((bend / 2) * Math.PI) / 180;
  const T = 0.16, S = 0.16; // thigh / shin image length when straight
  const img: Landmark[] = Array.from({ length: 33 }, () => ({ x: cx, y: 0.3, z: 0, visibility: 0.99 }));
  const wld: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.99 }));
  const hipY = 0.5 + (T + S) * (1 - Math.cos(a));
  const torso = 0.2 * (o.torsoScale ?? 1);
  const set = (i: number, x: number, y: number, wx: number, wy: number, wz: number) => { img[i] = { x, y, z: 0, visibility: 0.99 }; wld[i] = { x: wx, y: wy, z: wz, visibility: 0.99 }; };
  set(11, cx - 0.08, hipY - torso, -0.18, -0.5, 0); set(12, cx + 0.08, hipY - torso, 0.18, -0.5, 0);
  const sw = o.armSwing ?? 0;
  set(15, cx - 0.1, hipY - torso + 0.12 + sw, -0.2, -0.2, 0); set(16, cx + 0.1, hipY - torso + 0.12 - sw, 0.2, -0.2, 0);
  const tilt = o.hipTilt ?? 0;
  for (const [side, sgn, lift, valg] of [['l', -1, o.liftL ?? 0, o.valgusL ?? 0], ['r', 1, o.liftR ?? 0, o.valgusR ?? 0]] as const) {
    const hx = cx + sgn * 0.05, ax = cx + sgn * st;
    const hy = hipY + sgn * tilt;
    const kneeY = hy + T * Math.cos(a), ankleY = kneeY + S * Math.cos(a) - lift;
    const kneeX = (hx + ax) / 2 - sgn * valg;
    const [ih, ik, ia] = side === 'l' ? [23, 25, 27] : [24, 26, 28];
    set(ih, hx, hy, sgn * 0.1, 0, 0);
    set(ik, kneeX, kneeY, sgn * 0.1, 0.45 * Math.cos(a), 0.45 * Math.sin(a));
    set(ia, ax, ankleY, sgn * 0.1, 0.9 * Math.cos(a) - lift * 2, 0);
  }
  return { image: img, world: wld };
}
function run(kind: TrackKind, secs: number, f: (t: number) => P) {
  const an = createAnalyzer(kind, 1);
  for (let t = 0; t <= secs * 1000; t += 33) an.update(pose(f(t)), t);
  return an.summary();
}
const s = (x: number) => Math.sin(x);
const ids = (r: { issues: { id: string }[] }) => r.issues.map((i) => i.id);

test('quick feet: counts taps and gives clean form full marks', () => {
  const r = run('quick-feet', 10, (t) => { const ph = (t / 1000) * 1.5 * 2 * Math.PI; return { bend: 30, liftL: Math.max(0, s(ph)) * 0.06, liftR: Math.max(0, -s(ph)) * 0.06, armSwing: 0.05 * s(ph) }; });
  assert.ok(r.reps >= 27 && r.reps <= 32, `reps ${r.reps}`);
  assert.ok(r.score >= 90, `score ${r.score}`);
});

test('quick feet: flags stiff knees, slow tempo and still arms', () => {
  const r = run('quick-feet', 10, (t) => { const ph = (t / 1000) * 0.4 * 2 * Math.PI; return { bend: 0, liftL: Math.max(0, s(ph)) * 0.06, liftR: Math.max(0, -s(ph)) * 0.06 }; });
  for (const id of ['stiff-knees', 'slow-tempo', 'still-arms']) assert.ok(ids(r).includes(id), `missing ${id}: ${ids(r)}`);
  assert.ok(r.score < 70, `score ${r.score}`);
});

const hop = (t: number, bad: boolean): P => {
  const ph = (t / 2000) * 2 * Math.PI;
  const x = 0.5 + 0.12 * Math.sign(s(ph)) * Math.min(1, Math.abs(s(ph)) * 3);
  const left = s(ph) < 0;
  return { cx: x + (bad ? 0.02 * s(t / 40) : 0), bend: bad ? 5 : 35, liftL: left ? 0 : 0.08, liftR: left ? 0.08 : 0, valgusL: bad && left ? 0.06 : 0, valgusR: bad && !left ? 0.06 : 0 };
};

test('skater hops: counts hops with clean landings', () => {
  const r = run('skater-hops', 20, (t) => hop(t, false));
  assert.ok(r.reps >= 17 && r.reps <= 21, `reps ${r.reps}`);
  assert.ok(r.score >= 90, `score ${r.score}`);
});

test('skater hops: flags knee cave and stiff landings', () => {
  const r = run('skater-hops', 20, (t) => hop(t, true));
  assert.ok(ids(r).includes('knee-cave'), ids(r).join());
  assert.ok(ids(r).includes('stiff-landing'), ids(r).join());
  assert.ok(r.score < 50, `score ${r.score}`);
});

test('defensive stance: counts shuffles in a good stance', () => {
  const r = run('defensive-stance', 12, (t) => ({ cx: 0.5 + 0.08 * s((t / 2000) * 2 * Math.PI), bend: 60, stance: 0.12 }));
  assert.ok(r.reps >= 10 && r.reps <= 13, `reps ${r.reps}`);
  assert.ok(r.score >= 90, `score ${r.score}`);
});

test('defensive stance: flags standing tall with narrow feet', () => {
  const r = run('defensive-stance', 12, (t) => ({ cx: 0.5 + 0.08 * s((t / 2000) * 2 * Math.PI), bend: 10, stance: 0.06 }));
  assert.ok(ids(r).includes('too-high'), ids(r).join());
  assert.ok(ids(r).includes('narrow-stance'), ids(r).join());
  assert.ok(r.score < 50, `score ${r.score}`);
});

test('single-leg balance: counts 3-second holds', () => {
  const r = run('single-leg-balance', 12, (t) => ({ bend: 10, liftL: t > 1000 ? 0.12 : 0 }));
  assert.equal(r.reps, 3);
  assert.ok(r.score >= 90, `score ${r.score}`);
});

test('single-leg balance: flags hip drop and sway', () => {
  const r = run('single-leg-balance', 12, (t) => ({ bend: 10, liftL: t > 1000 ? 0.12 : 0, cx: 0.5 + 0.03 * s(t / 150), hipTilt: 0.02 }));
  assert.ok(ids(r).includes('hip-drop'), ids(r).join());
  assert.ok(ids(r).includes('sway'), ids(r).join());
});

test('asks the player to step into frame when nobody is visible', () => {
  const an = createAnalyzer('quick-feet', 1);
  let last;
  for (let t = 0; t < 2000; t += 33) last = an.update(null, t);
  assert.equal(last?.cue?.id, 'out-of-frame');
  assert.equal(an.summary().reps, 0);
});

test('camera fills the screen only when head and feet stay visible', () => {
  assert.equal(cameraFit(3 / 4, 9 / 19.5), 'cover'); // portrait phone: trims the sides a little
  assert.equal(cameraFit(4 / 3, 16 / 9), 'contain'); // laptop: filling would cut off head and feet
  assert.equal(cameraFit(4 / 3, 9 / 19.5), 'contain'); // landscape camera on an upright phone: too much lost
});

/** Camera-like input: 30 fps with jitter, through the stabilizer, with an optional fault per frame. */
function film(kind: TrackKind, secs: number, f: (t: number) => P, fault: (frame: PoseFrame, t: number) => PoseFrame | null = (x) => x) {
  const an = createAnalyzer(kind, 1);
  const st = new PoseStabilizer(1);
  let seed = 1;
  const jitter = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.004;
  let lost = 0;
  for (let t = 0; t <= secs * 1000; t += 33) {
    const raw = pose(f(t));
    raw.image.forEach((l) => { l.x += jitter(); l.y += jitter(); });
    if (!an.update(st.update(fault(raw, t), t), t).tracking) lost++;
  }
  return { ...an.summary(), lost };
}
const taps = (hz: number, crossed = 0) => (t: number): P => {
  const ph = (t / 1000) * hz * 2 * Math.PI;
  return { bend: 30, stance: 0.09 - crossed, liftL: Math.max(0, s(ph)) * 0.06, liftR: Math.max(0, -s(ph)) * 0.06, armSwing: 0.05 * s(ph) };
};
const swapLegs = (fr: PoseFrame): PoseFrame => {
  const sw = (a: Landmark[]) => { const b = [...a]; for (const [l, r] of [[25, 26], [27, 28], [29, 30], [31, 32]]) [b[l], b[r]] = [a[r], a[l]]; return b; };
  return { image: sw(fr.image), world: fr.world && sw(fr.world) };
};
const hide = (fr: PoseFrame, i: number): PoseFrame => ({ ...fr, image: fr.image.map((l, k) => (k === i ? { ...l, x: 0.5, y: 0.5, visibility: 0.1 } : l)) });

test('fast feet: keeps up with 7 taps a second', () => {
  const r = film('quick-feet', 10, taps(3.5));
  assert.ok(r.reps >= 65 && r.reps <= 72, `reps ${r.reps}`);
});

test('standing still is never counted as taps', () => {
  assert.equal(film('quick-feet', 10, () => ({ bend: 20 })).reps, 0);
});

test('crossed legs: left and right mixed up for a few frames changes nothing', () => {
  const clean = film('quick-feet', 10, taps(1.5));
  const mixed = film('quick-feet', 10, taps(1.5), (fr, t) => (t > 1000 && t % 900 < 130 ? swapLegs(fr) : fr));
  assert.ok(Math.abs(mixed.reps - clean.reps) <= 1, `${mixed.reps} vs ${clean.reps}`);
});

test('crossed legs: an ankle hidden behind the other leg does not lose the player', () => {
  const clean = film('quick-feet', 10, taps(1.5));
  const hidden = film('quick-feet', 10, taps(1.5), (fr, t) => (t > 1000 && t % 1000 < 170 ? hide(fr, 27) : fr));
  assert.equal(hidden.lost, 0);
  assert.ok(Math.abs(hidden.reps - clean.reps) <= 4, `${hidden.reps} vs ${clean.reps}`);
});

test('blur: a few lost frames are bridged, but leaving the picture is noticed', () => {
  assert.equal(film('quick-feet', 6, taps(1.5), (fr, t) => (t > 1000 && t % 1000 < 130 ? null : fr)).lost, 0);
  assert.ok(film('quick-feet', 6, taps(1.5), (fr, t) => (t > 3000 ? null : fr)).lost > 70);
});

test('turning round: a lasting left/right change is accepted', () => {
  const st = new PoseStabilizer(1);
  const p = pose({});
  for (let t = 0; t < 1000; t += 33) st.update(p, t);
  let out: PoseFrame | null = null;
  for (let t = 1023; t < 2500; t += 33) out = st.update(swapLegs(p), t);
  assert.ok(Math.abs(out!.image[27].x - p.image[28].x) < 0.01);
});

test('squats: counts full ones and asks for more depth on shallow ones', () => {
  const full = film('squats', 12, (t) => ({ bend: 45 - 45 * Math.cos((t / 2000) * 2 * Math.PI) }));
  assert.ok(full.reps >= 5 && full.reps <= 6, `reps ${full.reps}`);
  const half = film('squats', 12, (t) => ({ bend: 25 - 25 * Math.cos((t / 2000) * 2 * Math.PI) }));
  assert.equal(half.reps, 0);
  assert.ok(ids(half).includes('squat-deeper'));
});

test('plank: times the hold from the side and flags low hips', () => {
  const plank = (hipY: number): PoseFrame => {
    const img: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.6, z: 0, visibility: 0.2 }));
    [[11, 0.25, 0.55], [23, 0.5, hipY], [25, 0.63, 0.59], [27, 0.78, 0.63]].forEach(([i, x, y]) => { img[i] = { x, y, z: 0, visibility: 0.9 }; });
    return { image: img };
  };
  const hold = (hipY: number) => {
    const an = createAnalyzer('plank', 1);
    for (let t = 0; t <= 8000; t += 33) an.update(t < 6000 ? plank(hipY) : pose({}), t);
    return an.summary();
  };
  const good = hold(0.59);
  assert.ok(good.bestHoldMs! > 5800 && good.bestHoldMs! < 6100, `held ${good.bestHoldMs}`);
  assert.deepEqual(good.issues, []);
  assert.ok(ids(hold(0.66)).includes('hips-low'));
});

test('workouts: notices when the player stops, and is happy while they move', () => {
  const moving = film('movement', 12, taps(1));
  assert.ok(moving.score > 98);
  assert.equal(moving.reps, 0);
  const still = film('movement', 12, () => ({ bend: 20 }));
  assert.deepEqual(ids(still), ['keep-moving']);
  assert.ok(still.score < 40, `score ${still.score}`);
});

test('workouts: sets combine by time in view', () => {
  const c = combineSets([
    { reps: 10, score: 90, trackedMs: 30000, issues: [{ id: 'still-arms', count: 1 }] },
    { reps: 5, score: 50, trackedMs: 10000, issues: [{ id: 'still-arms', count: 1 }, { id: 'stiff-knees', count: 3 }] },
  ]);
  assert.deepEqual(c, { reps: 15, score: 80, trackedMs: 40000, issues: [{ id: 'stiff-knees', count: 3 }, { id: 'still-arms', count: 2 }] });
  assert.equal(combineSets([]).score, 0);
});

const raise = (fr: PoseFrame, l: number, r: number): PoseFrame => {
  fr.image[25].y = fr.image[23].y + 0.16 * (1 - l);
  fr.image[26].y = fr.image[24].y + 0.16 * (1 - r);
  return fr;
};
const highKnees = (top: number) => film('high-knees', 10, () => ({}), (fr, t) => { const ph = (t / 1000) * 2 * Math.PI; return raise(fr, Math.max(0, s(ph)) * top, Math.max(0, -s(ph)) * top); });

test('high knees: counts lifts and spots low ones', () => {
  const good = highKnees(0.95);
  assert.ok(good.reps >= 18 && good.reps <= 21, `reps ${good.reps}`);
  assert.ok(good.score >= 90, `score ${good.score}`);
  const low = highKnees(0.5);
  assert.ok(ids(low).includes('low-knees'));
  assert.ok(low.score < 20, `score ${low.score}`);
});

const jumps = (bend: number, valgus: number) => film('jump-landing', 12, (t) => {
  const ph = t % 2000;
  const air = ph < 400 ? Math.sin((ph / 400) * Math.PI) * 0.1 : 0;
  const land = ph >= 400 && ph < 900;
  return { liftL: air, liftR: air, bend: land ? bend : 10, valgusL: land ? valgus : 0, valgusR: land ? valgus : 0 };
});

test('jump and land: rewards soft landings, flags stiff legs and knees falling in', () => {
  const soft = jumps(60, 0);
  assert.ok(soft.reps >= 5 && soft.reps <= 7, `reps ${soft.reps}`);
  assert.ok(soft.score >= 90, `score ${soft.score}`);
  assert.ok(ids(jumps(5, 0)).includes('loud-landing'));
  assert.ok(ids(jumps(60, 0.05)).includes('knees-in'));
});
