/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { AnalyzerKind } from '@/data/cameraExercises';
import { createAnalyzer } from '@/lib/pose/analyzers';
import { cameraFit } from '@/lib/pose/geometry';
import type { Landmark, PoseFrame } from '@/lib/pose/geometry';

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
function run(kind: AnalyzerKind, secs: number, f: (t: number) => P) {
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
