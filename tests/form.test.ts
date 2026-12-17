/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { CAMERA_EXERCISES } from '@/data/cameraExercises';
import { DRILLS } from '@/data/drills';
import { BallTracker, metreInPicture } from '@/lib/ball/tracker';
import { ADULT, bodyShape, fitLengths, J, toFeet, typicalLengths, validBody } from '@/lib/form/body';
import { ballPieces } from '@/lib/form/ballPath';
import { buildClip, focalOf, joint, jumpHeights, mergedLegs, untangle, type RawFrame, type Vec } from '@/lib/form/clip';
import { Body, critique, flights } from '@/lib/form/critique';
import { drawBody, makeScene, MeshBuilder, STRIDE } from '@/lib/form/mesh';
import { FILMS, filmKind, FORM_ISSUES } from '@/lib/form/moves';
import { pack, unpack } from '@/lib/form/pack';
import { trackingFor } from '@/lib/pose/workout';
import { L, type Landmark, type PoseFrame } from '@/lib/pose/geometry';
import { setPlayerHeight } from '@/lib/pose/player';
import { PoseStabilizer } from '@/lib/pose/stabilizer';
import type { BodyProfile } from '@/lib/types';

const RAD = Math.PI / 180;
const ASPECT = 0.75;
/** Picture heights per metre. */
const ZOOM = 0.4;

interface Pose {
  /** Knee bend and thigh lift (forwards), degrees, per leg. */
  kneeL?: number;
  kneeR?: number;
  hipL?: number;
  hipR?: number;
  lean?: number;
  /** Feet off the floor, metres. */
  air?: number;
  /** Knees pushed inwards, metres. */
  valgus?: number;
  elbow?: number;
  /** 0 faces the camera, 90 shows the left side of the picture. */
  turn?: number;
  x?: number;
}

/** A person with exact joint angles, as the camera model would report them. */
function person(p: Pose, height = 1.8): { frame: PoseFrame; joints: Record<string, Vec> } {
  const b = typicalLengths(height);
  const turn = (p.turn ?? 0) * RAD;
  // Own directions: l = to their left, u = up, f = forwards.
  const place = (l: number, u: number, f: number): Vec => [l * Math.cos(turn) + f * Math.sin(turn), u, -l * Math.sin(turn) + f * Math.cos(turn)];
  const pts: Record<string, [number, number, number]> = {};
  for (const [s, sgn, hip, knee] of [['l', 1, p.hipL ?? 0, p.kneeL ?? 0], ['r', -1, p.hipR ?? 0, p.kneeR ?? 0]] as const) {
    const h: [number, number, number] = [(sgn * b.hips) / 2, 0, 0];
    const inward = -sgn * (p.valgus ?? 0);
    const drop = Math.sqrt(b.thigh ** 2 - inward ** 2);
    const k: [number, number, number] = [h[0] + inward, -drop * Math.cos(hip * RAD), drop * Math.sin(hip * RAD)];
    const shin = Math.sqrt(b.shin ** 2 - inward ** 2);
    const a: [number, number, number] = [h[0], k[1] - shin * Math.cos((hip - knee) * RAD), k[2] + shin * Math.sin((hip - knee) * RAD)];
    pts[`${s}Hip`] = h;
    pts[`${s}Knee`] = k;
    pts[`${s}Ankle`] = a;
    pts[`${s}Heel`] = [a[0], a[1] - 0.04, a[2] - 0.04];
    pts[`${s}Toe`] = [a[0], a[1] - 0.04, a[2] + Math.sqrt(b.toe ** 2 - 0.0016)];
    const lean = (p.lean ?? 0) * RAD;
    const sh: [number, number, number] = [(sgn * b.shoulders) / 2, b.trunk * Math.cos(lean), b.trunk * Math.sin(lean)];
    pts[`${s}Shoulder`] = sh;
    const e: [number, number, number] = [sh[0] + sgn * 0.05, sh[1] - b.upperArm, sh[2]];
    pts[`${s}Elbow`] = e;
    const eb = (p.elbow ?? 20) * RAD;
    pts[`${s}Wrist`] = [e[0], e[1] - b.forearm * Math.cos(eb), e[2] + b.forearm * Math.sin(eb)];
  }
  const lean = (p.lean ?? 0) * RAD;
  pts.head = [0, (b.trunk + b.neck) * Math.cos(lean), (b.trunk + b.neck) * Math.sin(lean)];
  const low = Math.min(pts.lHeel[1], pts.rHeel[1], pts.lToe[1], pts.rToe[1]);
  const joints = Object.fromEntries(Object.entries(pts).map(([k, v]) => [k, place(...v)]));
  const lift = -low + (p.air ?? 0);
  const image: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.3, z: 0, visibility: 0.99 }));
  const world: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.99 }));
  // The camera model thinks everyone is average-sized.
  const k = 1.65 / height;
  const ids: [string, number[]][] = [
    ['head', [0, 7, 8]], ['lShoulder', [11]], ['rShoulder', [12]], ['lElbow', [13]], ['rElbow', [14]], ['lWrist', [15, 17, 19, 21]], ['rWrist', [16, 18, 20, 22]],
    ['lHip', [23]], ['rHip', [24]], ['lKnee', [25]], ['rKnee', [26]], ['lAnkle', [27]], ['rAnkle', [28]], ['lHeel', [29]], ['rHeel', [30]], ['lToe', [31]], ['rToe', [32]],
  ];
  for (const [name, list] of ids)
    for (const i of list) {
      const v = joints[name];
      image[i] = { x: 0.5 + ((v[0] + (p.x ?? 0)) * ZOOM) / ASPECT, y: 0.92 - (v[1] + lift) * ZOOM, z: 0, visibility: 0.99 };
      world[i] = { x: v[0] * k, y: -v[1] * k, z: -v[2] * k, visibility: 0.99 };
    }
  return { frame: { image, world }, joints };
}

let seed = 7;
const noise = (a: number) => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * a;
const STAND = 1200;

/** Stands tall, then does the movement. 30 pictures a second with shaky joints. */
function film(
  secs: number,
  f: (t: number) => Pose,
  opts: { height?: number; fault?: (fr: RawFrame, t: number) => RawFrame; ball?: (t: number) => Vec | null; turn?: number; closer?: (t: number) => number } = {},
): RawFrame[] {
  const out: RawFrame[] = [];
  // The camera is 1.05 m up, level, and the player normally stands where 1 m is ZOOM picture heights.
  const usual = focalOf(ASPECT) / ZOOM;
  for (let t = 0; t < STAND + secs * 1000; t += 33.3) {
    const m = t - STAND;
    const { frame } = person({ turn: opts.turn, ...(m < 0 ? {} : f(m)) }, opts.height);
    const near = m < 0 ? 0 : (opts.closer?.(m) ?? 0);
    if (near) {
      const k = usual / (usual - near);
      for (const l of frame.image) {
        l.x = 0.5 + (l.x - 0.5) * k;
        l.y = 0.5 + (l.y - 0.5) * k;
      }
    }
    frame.image.forEach((l) => ((l.x += noise(0.003)), (l.y += noise(0.003))));
    frame.world!.forEach((l) => ((l.x += noise(0.012)), (l.y += noise(0.012)), (l.z += noise(0.03))));
    const b = m >= 0 ? opts.ball?.(m) : null;
    const bz = b ? usual / (usual - b[2]) : 1;
    const raw: RawFrame = { t, ...frame, ball: b ? { x: 0.5 * ASPECT + b[0] * ZOOM * bz, y: 0.5 + (0.42 - b[1] * ZOOM) * bz, r: 0.11 * ZOOM * bz } : null };
    out.push(m > 0 && opts.fault ? opts.fault(raw, m) : raw);
  }
  return out;
}
const tall: BodyProfile = { ...ADULT, heightCm: 180, weightKg: 75 };
const build = (raw: RawFrame[], body = tall) => buildClip(raw, { aspect: ASPECT, body, standUntil: STAND })!;
const wave = (t: number, period: number) => (1 - Math.cos((t / period) * 2 * Math.PI)) / 2;
const squats = (deep: number, lean = 25) => (t: number): Pose => {
  const w = wave(t, 2500);
  return { kneeL: deep * w, kneeR: deep * w, hipL: deep * 0.55 * w, hipR: deep * 0.55 * w, lean: lean * w };
};

test('bones: the player’s real height sets the size, the camera sets the proportions', () => {
  const small = fitLengths(Array.from({ length: 20 }, () => person({}, 1.3).frame.world!), 1.3);
  assert.ok(Math.abs(small.lengths.thigh - 0.245 * 1.3) < 0.01, `${small.lengths.thigh}`);
  const long = Array.from({ length: 20 }, () => person({}, 1.8).frame.world!.map((l, i) => (i >= 25 ? { ...l, y: l.y * 1.12 } : l)));
  const fit = fitLengths(long, 1.8).lengths;
  assert.ok(fit.thigh / fit.trunk > 0.245 / 0.288 + 0.02);
  assert.ok(Math.abs(fit.trunk + fit.neck + fit.thigh + fit.shin - 0.897 * 1.8) < 1e-6);
});

test('body shape: weight makes it thicker, and the volume matches the weight', () => {
  const l = typicalLengths(1.8);
  const light = bodyShape({ ...tall, weightKg: 60 }, l);
  const heavy = bodyShape({ ...tall, weightKg: 95 }, l);
  assert.ok(heavy.thigh > light.thigh * 1.2 && heavy.trunk > light.trunk * 1.2);
  assert.ok(light.thigh > 0.05 && heavy.thigh < 0.11, `${light.thigh} ${heavy.thigh}`);
  assert.ok(bodyShape({ ...tall, build: 'athletic' }, l).waist < bodyShape({ ...tall, build: 'broad' }, l).waist);
  assert.deepEqual(toFeet(180), { ft: 5, inch: 11 });
  assert.equal(validBody({ ...tall, heightCm: 18 }), false);
});

test('3D: joints land within a few centimetres and bones keep their length', () => {
  const c = build(film(5, squats(100)));
  const b = new Body(c);
  for (let f = 0; f < c.n; f += 5) {
    const thigh = Math.hypot(...([0, 1, 2].map((k) => joint(c, f, J.lHip)[k] - joint(c, f, J.lKnee)[k]) as Vec));
    assert.ok(Math.abs(thigh - c.lengths.thigh) < 1e-4);
  }
  const deepest = Math.max(...b.range(0, c.n - 1).map((f) => b.kneeBend(f, 'left')));
  assert.ok(Math.abs(deepest - 100) < 12, `knee ${deepest}`);
  const height = joint(c, 0, J.head)[1];
  assert.ok(Math.abs(height - (1.8 * (0.897 + 0.02) + 0.02)) < 0.08, `head at ${height}`);
  assert.ok(Math.min(...Array.from({ length: c.n }, (_, f) => joint(c, f, J.lHeel)[1])) > -0.01);
});

test('3D: a leaning phone is straightened out', () => {
  const tilt = 12 * RAD;
  const raw = film(3, () => ({})).map((f) => ({ ...f, world: f.world!.map((l) => ({ ...l, y: l.y * Math.cos(tilt) - l.z * Math.sin(tilt), z: l.y * Math.sin(tilt) + l.z * Math.cos(tilt) })) }));
  const lean = new Body(build(raw)).lean(30).forward;
  assert.ok(Math.abs(lean) < 4, `lean ${lean}`);
});

test('untangle: legs mixed up for part of the recording are put back', () => {
  const MIX = [25, 26, 27, 28, 29, 30, 31, 32];
  const swap = (ls: Landmark[]) => ls.map((l, i) => (MIX.includes(i) ? ls[i % 2 ? i + 1 : i - 1] : l));
  const run = (t: number): Pose => ({ hipL: 60 * Math.max(0, Math.sin(t / 110)), kneeL: 90 * Math.max(0, Math.sin(t / 110)), hipR: 60 * Math.max(0, -Math.sin(t / 110)), kneeR: 90 * Math.max(0, -Math.sin(t / 110)) });
  const clean = film(4, run);
  const mixed = clean.map((f) => (f.t > STAND + 900 && f.t % 900 < 300 ? { ...f, image: swap(f.image!), world: swap(f.world!) } : f));
  const fixed = untangle(mixed, ASPECT);
  const wrong = fixed.filter((f, i) => Math.abs(f.image![25].x - clean[i].image![25].x) > 1e-9).length;
  assert.ok(wrong <= 2, `${wrong} of ${clean.length} still mixed up`);
});

/** A real kick, where the model flips left and right for single pictures and puts both legs on the standing one as they pass. */
const KICK = JSON.parse(readFileSync(new URL('./data/kick.json', import.meta.url), 'utf8')) as { aspect: number; flipped: number[]; merged: number[]; rows: ({ image: number[]; world: number[] } | null)[] };
const kickFrames = (hold: number, shake = 0) =>
  [...Array(hold).fill(0), ...KICK.rows.keys()].map((r: number, n): RawFrame => {
    const row = KICK.rows[r];
    if (!row) return { t: n * 33.3 };
    const image: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.45, y: 0.6, z: 0, visibility: 1 }));
    const world: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 1 }));
    image[11] = image[12] = { x: 0.45, y: 0.5, z: 0, visibility: 1 };
    [25, 26, 27, 28].forEach((i, k) => {
      image[i] = { x: row.image[k * 3] / 1000 + noise(shake), y: row.image[k * 3 + 1] / 1000 + noise(shake), z: 0, visibility: row.image[k * 3 + 2] / 100 };
      world[i] = { x: row.world[k * 3] / 100 + noise(shake * 4), y: row.world[k * 3 + 1] / 100 + noise(shake * 4), z: row.world[k * 3 + 2] / 100 + noise(shake * 8), visibility: 1 };
    });
    return { t: n * 33.3, image, world };
  });
test('untangle: a real kick stays on one leg', () => {
  for (const hold of [0, 20, 120]) {
    const raw = kickFrames(hold);
    const fixed = untangle(raw, KICK.aspect);
    const wrong = KICK.rows.flatMap((row, r) => {
      if (!row || !r || KICK.merged.includes(r)) return [];
      const swapped = fixed[hold + r].image![27].x !== raw[hold + r].image![27].x;
      return swapped === KICK.flipped.includes(r) ? [] : [r];
    });
    assert.deepEqual(wrong, [], `after standing for ${hold} pictures`);
  }
});

test('untangle: the kick survives small differences in what the model sees', () => {
  let bad = 0;
  for (let round = 0; round < 60; round++) {
    const raw = kickFrames([0, 20, 60][round % 3], 0.008);
    const hold = [0, 20, 60][round % 3];
    const fixed = untangle(raw, KICK.aspect);
    // From the run-up to the top of the follow-through.
    if (KICK.rows.some((row, r) => row && r > 0 && r < 29 && !KICK.merged.includes(r) && (fixed[hold + r].image![27].x !== raw[hold + r].image![27].x) !== KICK.flipped.includes(r))) bad++;
  }
  assert.ok(bad <= 3, `${bad} of 60 went wrong`);
});

test('3D: a leg that is put on the standing one while passing counts as hidden', () => {
  const fixed = untangle(kickFrames(20), KICK.aspect).filter((f) => f.image);
  const [left, right] = mergedLegs(fixed, KICK.aspect);
  for (const r of [8, 9, 11, 12]) assert.ok(right.has(20 + r), `picture ${r}`);
  assert.ok(![...left].some((i) => i < 20 + 25), 'the standing leg stays as it is');
});

test('3D: wild misreads and hidden joints don’t show', () => {
  const faulty = film(5, squats(90), {
    fault: (f, t) => {
      if (t % 700 < 34) return { ...f, image: f.image!.map((l, i) => (i === 27 ? { ...l, x: 0.9, y: 0.1 } : l)), world: f.world!.map((l, i) => (i === 27 ? { ...l, x: 1, y: -1 } : l)) };
      if (t % 1100 < 170) return { ...f, image: f.image!.map((l, i) => (i === 26 ? { ...l, x: 0.5, y: 0.5, visibility: 0.1 } : l)) };
      return f;
    },
  });
  const b = new Body(build(faulty));
  const fastest = Math.max(...b.range(3, b.c.n - 4).map((f) => b.speed(f, J.lAnkle)));
  assert.ok(fastest < 1.5, `ankle jumped at ${fastest} m/s`);
});

test('3D: nothing is made up when the player was hardly seen', () => {
  assert.equal(buildClip(film(3, () => ({})).map((f, i) => (i % 9 ? { t: f.t } : f)), { aspect: ASPECT, body: tall, standUntil: STAND }), null);
});

const ids = (r: { findings: { id: string; kind: string }[] }) => r.findings.filter((f) => f.kind === 'fix').map((f) => f.id);

test('squat: counts, praises good ones and asks shallow ones to go deeper', () => {
  const good = critique(build(film(8, squats(105))), { move: 'squat' });
  assert.equal(good.reps, 3);
  assert.ok(good.score >= 85, `score ${good.score} ${ids(good)}`);
  assert.ok(ids(critique(build(film(8, squats(60))), { move: 'squat' })).includes('f-depth'));
  assert.ok(ids(critique(build(film(8, squats(100, 75))), { move: 'squat' })).includes('f-squat-lean'));
});

test('squat: long thighs are allowed more forward lean', () => {
  const clip = build(film(8, squats(100, 56)));
  const goal = (thigh: number) => critique({ ...clip, lengths: { ...clip.lengths, thigh } }, { move: 'squat' }).findings.find((f) => f.id === 'f-squat-lean')!;
  assert.ok(parseInt(goal(clip.lengths.trunk * 0.95).goal.replace(/\D/g, '')) > parseInt(goal(clip.lengths.trunk * 0.8).goal.replace(/\D/g, '')));
  assert.match(goal(clip.lengths.trunk * 0.95).why!, /thighs are long/);
});

const jumps = (bend: number, valgus: number, high = 0.3) => (t: number): Pose => {
  const p = t % 2500;
  const fly = 2 * Math.sqrt((2 * high) / 9.81) * 1000;
  if (p >= 500 && p < 500 + fly) {
    const s = (p - 500) / 1000;
    return { air: Math.max(0, Math.sqrt(2 * 9.81 * high) * s - (9.81 * s * s) / 2), kneeL: 8, kneeR: 8, hipL: 4, hipR: 4 };
  }
  const land = p - 500 - fly;
  const w = land > 0 && land < 900 ? Math.sin((land / 900) * Math.PI) : p < 500 ? Math.sin((p / 500) * Math.PI) * 0.8 : 0;
  return { kneeL: bend * w, kneeR: bend * w, hipL: bend * 0.5 * w, hipR: bend * 0.5 * w, lean: bend * 0.25 * w, valgus: valgus * w };
};

test('jump: measures height and tells soft landings from stiff ones', () => {
  const soft = build(film(8, jumps(80, 0)));
  const up = flights(new Body(soft));
  assert.equal(up.length, 3);
  assert.ok(Math.abs(Math.max(...up.map((x) => x.height)) - 0.3) < 0.06, `${up.map((x) => x.height)}`);
  const good = critique(soft, { move: 'jump' });
  assert.ok(!ids(good).includes('f-landing') && !ids(good).includes('f-knees-in'), ids(good).join());
  assert.ok(ids(critique(build(film(8, jumps(18, 0))), { move: 'jump' })).includes('f-landing'));
  assert.ok(ids(critique(build(film(8, jumps(70, 0.12))), { move: 'jump' })).includes('f-knees-in'));
});

test('jump: feet that seem to rise while the hips sink are not a jump', () => {
  const rise = Array.from({ length: 30 }, (_, i) => (i > 8 && i < 20 ? 0.2 : 0));
  assert.ok(jumpHeights(rise, rise.map((x) => x * 0.9), 30).some((x) => x > 0.1));
  assert.ok(jumpHeights(rise, rise.map((x) => -x * 2), 30).every((x) => x === 0));
  const low = Array.from({ length: 40 }, (_, i) => (i > 8 && i < 30 ? 0.08 : 0)); // 0.7 s in the air at 8 cm: impossible.
  assert.ok(jumpHeights(low, low, 30).every((x) => x === 0));
  assert.ok(jumpHeights(Array.from({ length: 90 }, (_, i) => (i > 8 && i < 80 ? 0.2 : 0)), rise, 30).every((x) => x === 0));
});

test('holes in a recording are reported, a steady one is not', () => {
  const frames = film(8, squats(100));
  const holes = build(frames.filter((f) => Math.floor(f.t / 500) % 2 === 0));
  assert.ok((holes.missed ?? 0) > 0.3);
  assert.ok(critique(holes, { move: 'squat' }).notes.some((n) => /no usable picture/.test(n)));
  assert.equal(build(frames).missed, 0);
});

test('squat: feet outside the picture are not judged', () => {
  const r = critique(build(film(8, squats(100), { fault: (f) => ({ ...f, image: f.image!.map((l, i) => (i >= 29 ? { ...l, y: l.y + 0.12 } : l)) }) })), { move: 'squat' });
  assert.ok(!r.findings.some((f) => f.id === 'f-heels'));
  assert.ok(r.notes.some((n) => /feet weren’t/.test(n)));
});

test('jump: a child gets a child’s goal', () => {
  const goal = (body: BodyProfile) => critique(build(film(8, jumps(80, 0), { height: body.heightCm / 100 }), body), { move: 'jump' }).findings.find((f) => f.id === 'f-jump')!.goal;
  assert.ok(parseInt(goal({ ...tall, heightCm: 135, weightKg: 32, age: 'u12' }).match(/\d+/)![0]) < 0.7 * parseInt(goal(tall).match(/\d+/)![0]));
});

/** One kick with the right leg, seen from the side. */
const kick = (o: { back?: number; lean?: number; stop?: boolean } = {}) => (t: number): Pose => {
  const p = (t - 1500) / 1000;
  const ease = (a: number, b: number, x: number) => a + (b - a) * (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const back = o.back ?? 95;
  const hip = p < 0.35 ? ease(0, -25, p / 0.35) : ease(-25, o.stop ? 15 : 75, (p - 0.35) / 0.28);
  const knee = p < 0.35 ? ease(5, back, p / 0.35) : ease(back, 8, (p - 0.35) / 0.2);
  const on = p < 1 ? ease(0, 1, p / 0.2) : ease(1, 0, (p - 1) / 0.6);
  return { hipR: on * hip, kneeR: 5 + on * (knee - 5), kneeL: 5 + on * 17, hipL: 2 + on * 9, lean: on * (o.lean ?? 10) };
};

test('strike: finds the kicking foot and the key moments in order', () => {
  const r = critique(build(film(5, kick(), { turn: 90 })), { move: 'strike', foot: 'right', experience: 'casual' });
  assert.equal(r.reps, 1);
  assert.match(r.facts[0].value, /right foot \(stronger\)/);
  const at = Object.fromEntries(r.moments.map((m) => [m.label, m.frame]));
  assert.ok(at.Backswing < at.Contact && at.Contact < at['Follow-through'], JSON.stringify(at));
  assert.ok(!ids(r).includes('f-backswing') && !ids(r).includes('f-lean'), ids(r).join());
});

test('strike: spots leaning back, a small backswing and stopping short', () => {
  const r = critique(build(film(5, kick({ back: 35, lean: -24, stop: true }), { turn: 90 })), { move: 'strike', foot: 'right' });
  for (const id of ['f-lean', 'f-backswing', 'f-follow']) assert.ok(ids(r).includes(id), `missing ${id}: ${ids(r)}`);
});

test('strike: the weaker foot gets an easier goal', () => {
  const c = build(film(5, kick(), { turn: 90 }));
  const speed = (foot: BodyProfile['foot']) => parseInt(critique({ ...c, body: { ...tall, foot } }, { move: 'strike', foot: 'right' }).findings.find((f) => f.id === 'f-speed')!.goal.match(/\d+/)![0]);
  assert.ok(speed('left') < speed('right'));
});

test('running: step rate, knee lift and a lazy leg', () => {
  const run = (left: number) => (t: number): Pose => {
    const s = Math.sin((t / 1000) * 2 * Math.PI * 1.5);
    return { hipL: left * Math.max(0, s), kneeL: 90 * Math.max(0, s), hipR: 75 * Math.max(0, -s), kneeR: 90 * Math.max(0, -s), lean: 5, elbow: 90 };
  };
  const good = critique(build(film(7, run(75), { turn: 60 })), { move: 'run' });
  assert.ok(good.reps >= 19 && good.reps <= 22, `steps ${good.reps}`);
  assert.ok(good.score >= 80, `${good.score} ${ids(good)}`);
  assert.ok(ids(critique(build(film(7, run(38), { turn: 60 })), { move: 'run' })).includes('f-even-knees'));
});

/** A workout video: no standing still first. */
const live = (secs: number, f: (t: number) => Pose, opts: Parameters<typeof film>[2] = {}) => buildClip(film(secs, f, opts).filter((x) => x.t > STAND), { aspect: ASPECT, body: tall })!;

test('workout video: a leaning phone is straightened out from moments of standing up', () => {
  const tilt = 12 * RAD;
  const f = (t: number): Pose => (t % 3000 < 1200 ? {} : squats(100)(t));
  const lean = (c: ReturnType<typeof live>) => Math.abs(new Body(c).lean(8).forward);
  const tilted = film(6, f, { turn: 60 }).filter((x) => x.t > STAND).map((x) => ({ ...x, world: x.world!.map((l) => ({ ...l, y: l.y * Math.cos(tilt) - l.z * Math.sin(tilt), z: l.y * Math.sin(tilt) + l.z * Math.cos(tilt) })) }));
  assert.ok(lean(buildClip(tilted, { aspect: ASPECT, body: tall })!) < 5);
});

test('quick feet: counts taps and spots stiff knees and slow feet', () => {
  const taps = (rate: number, soft: number) => (t: number): Pose => {
    const s = Math.sin((t / 1000) * Math.PI * rate);
    return { hipL: soft / 2 + 18 * Math.max(0, s), kneeL: soft + 30 * Math.max(0, s), hipR: soft / 2 + 18 * Math.max(0, -s), kneeR: soft + 30 * Math.max(0, -s), elbow: 80, lean: 8 };
  };
  const good = critique(live(8, taps(3.4, 28)), { move: 'quick' });
  assert.ok(Math.abs(good.reps - 27) <= 2, `taps ${good.reps}`);
  assert.ok(good.score >= 85, `${good.score} ${ids(good)}`);
  const bad = ids(critique(live(8, taps(1.4, 3)), { move: 'quick' }));
  assert.ok(bad.includes('f-tempo') && bad.includes('f-soft-knees'), bad.join());
});

test('skater hops: counts landings and tells deep ones from stiff ones', () => {
  const hop = (deep: number) => (t: number): Pose => {
    const p = (t % 2400) / 1200; // 0..1 out to the left, 1..2 back to the right
    const q = p % 1;
    const go = q < 0.35 ? (1 - Math.cos((q / 0.35) * Math.PI)) / 2 : 1;
    const x = p < 1 ? -0.4 + 0.8 * go : 0.4 - 0.8 * go;
    const land = q < 0.3 ? 0.3 : q < 0.55 ? (q - 0.3) / 0.25 : q < 0.8 ? 1 : 1 - (q - 0.8) / 0.2;
    const on = deep * Math.max(0.2, land);
    const down = { hip: on / 2, knee: on };
    const up = { hip: on / 2 + 5, knee: on + 50 };
    const l = p < 1 ? down : up;
    const r = p < 1 ? up : down;
    return { x, hipL: l.hip, kneeL: l.knee, hipR: r.hip, kneeR: r.knee, lean: 10 };
  };
  const good = critique(live(12, hop(60)), { move: 'skater' });
  assert.ok(good.reps >= 7 && good.reps <= 10, `hops ${good.reps}`);
  assert.ok(!ids(good).includes('f-hop-land') && !ids(good).includes('f-hop-still'), `${ids(good)} ${good.findings.map((f) => f.value)}`);
  assert.ok(ids(critique(live(12, hop(10)), { move: 'skater' })).includes('f-hop-land'));
});

test('defending stance: low is good, tall is not', () => {
  const low = (k: number) => (t: number): Pose => ({ x: 0.4 * Math.sin(t / 900), kneeL: k, kneeR: k, hipL: k * 0.6, hipR: k * 0.6, lean: 20 });
  assert.ok(!ids(critique(live(8, low(60)), { move: 'stance' })).includes('f-stance-low'));
  const tallOne = ids(critique(live(8, low(22)), { move: 'stance' }));
  assert.ok(tallOne.includes('f-stance-low') && tallOne.includes('f-stance-wide'), tallOne.join()); // Feet only hip-wide here.
});

test('balance: times the hold, names the leg and sees swaying', () => {
  const hold = (sway: number) => (t: number): Pose => ({ kneeL: 70, hipL: 50, kneeR: 8, hipR: 4, lean: sway * Math.sin(t / 300) });
  const still = critique(live(8, hold(0)), { move: 'balance' });
  assert.match(still.facts[0].value, /on your right leg/);
  assert.ok(parseFloat(still.facts[0].value) > 7, still.facts[0].value);
  assert.ok(!ids(still).includes('f-sway'), `${still.findings.map((f) => f.value)}`);
  assert.ok(ids(critique(live(8, hold(22)), { move: 'balance' })).includes('f-sway'));
});

test('plank: a straight line is good, sagging is not', () => {
  // Someone standing side-on, tipped over until they are nearly level.
  const tip = (bend: number) => {
    const a = 78 * RAD;
    const raw = film(6, () => ({ hipL: bend, hipR: bend, lean: 0 }), { turn: 90 }).filter((x) => x.t > STAND);
    return buildClip(raw.map((f) => {
      const ankle = f.image![27];
      const turn = (x: number, y: number) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
      return {
        ...f,
        image: f.image!.map((l) => { const [x, y] = turn((l.x - ankle.x) * ASPECT, l.y - ankle.y); return { ...l, x: 0.2 + x / ASPECT, y: 0.85 + y }; }),
        world: f.world!.map((l) => { const [x, y] = turn(l.x, l.y); return { ...l, x, y }; }),
      };
    }), { aspect: ASPECT, body: tall })!;
  };
  const good = critique(tip(0), { move: 'plank' });
  assert.ok(good.findings.length > 0 && !ids(good).includes('f-body-line'), `${good.notes} ${good.findings.map((f) => f.value)}`);
  const one = critique(tip(35), { move: 'plank' }).findings.find((f) => f.id === 'f-body-line')!;
  const two = critique(tip(-35), { move: 'plank' }).findings.find((f) => f.id === 'f-body-line')!;
  assert.deepEqual([one.kind, two.kind], ['fix', 'fix']);
  assert.notEqual(one.title, two.title);
});

test('any other drill: says how you carry yourself', () => {
  const walk = (k: number, lean: number) => (t: number): Pose => {
    const s = Math.sin(t / 160);
    return { hipL: k / 2 + 25 * Math.max(0, s), kneeL: k + 40 * Math.max(0, s), hipR: k / 2 + 25 * Math.max(0, -s), kneeR: k + 40 * Math.max(0, -s), lean };
  };
  assert.deepEqual(ids(critique(live(8, walk(25, 10)), { move: 'free' })), []);
  assert.ok(ids(critique(live(8, walk(25, 65), { turn: 60 }), { move: 'free' })).includes('f-posture'));
});

test('every camera exercise and drill has a 3D critique and a name for each fix', () => {
  for (const e of CAMERA_EXERCISES) assert.ok(FILMS[filmKind(e.id)], e.id);
  for (const d of DRILLS) assert.ok(FILMS[filmKind(trackingFor(d.id).kind, d.id)], d.id);
  assert.equal(filmKind('squats', 'split-lunges'), 'free');
  for (const file of ['critique', 'drills']) {
    const source = readFileSync(new URL(`../lib/form/${file}.ts`, import.meta.url), 'utf8');
    for (const [, id] of source.matchAll(/id: '(f-[a-z-]+)'/g)) assert.ok(FORM_ISSUES[id], id);
    for (const [, id] of source.matchAll(/drillId: '([a-z-]+)'/g)) assert.ok(DRILLS.some((d) => d.id === id), id);
  }
});

test('no movement gives advice on filming, not a score', () => {
  for (const move of ['strike', 'jump', 'squat', 'run', 'juggle', 'quick', 'skater', 'stance', 'balance', 'plank', 'free'] as const) {
    const r = critique(build(film(4, () => ({}))), { move });
    assert.equal(r.findings.length, 0, move);
    assert.equal(r.notes.length, 1);
  }
});

test('saving a recording keeps it to the millimetre', () => {
  const back = unpack(pack(new Float32Array([1.2345, -0.5, NaN, 40])));
  assert.ok(Math.abs(back[0] - 1.234) < 0.0015 && Math.abs(back[1] + 0.5) < 1e-6 && Number.isNaN(back[2]) && back[3] < 33);
});

test('drawing: the body is solid, upright and grows with weight', () => {
  const c = build(film(2, () => ({})));
  const span = (kg: number) => {
    const m = new MeshBuilder();
    drawBody(m, makeScene({ ...c, body: { ...tall, weightKg: kg } }), 10.5, [J.lKnee], [J.rAnkle]);
    let lo = Infinity;
    let hi = -Infinity;
    let deep = 0;
    for (let i = 0; i < m.length; i += STRIDE) {
      for (let k = 0; k < STRIDE; k++) assert.ok(Number.isFinite(m.data[i + k]));
      lo = Math.min(lo, m.data[i + 1]);
      hi = Math.max(hi, m.data[i + 1]);
      deep = Math.max(deep, m.data[i + 2]);
    }
    return { lo, hi, deep };
  };
  const a = span(60);
  assert.ok(a.lo > -0.06 && a.hi > 1.7 && a.hi < 1.9, JSON.stringify(a));
  assert.ok(span(110).deep > a.deep);
});

// Live tracking

test('tracking: someone walking past doesn’t take over', () => {
  const st = new PoseStabilizer(ASPECT);
  let out: PoseFrame | null = null;
  for (let t = 0; t < 1000; t += 33) out = st.update(person({}).frame, t);
  const x = out!.image[L.lHip].x;
  for (let t = 1000; t < 1300; t += 33) out = st.update(person({ x: 0.9 }).frame, t);
  assert.ok(Math.abs(out!.image[L.lHip].x - x) < 0.01);
  assert.ok(st.focus && st.focus.x < x && st.focus.x + st.focus.w > x);
  for (let t = 1300; t < 2000; t += 33) out = st.update(person({}).frame, t);
  assert.equal(st.focus, null);
  for (let t = 2000; t < 4500; t += 33) out = st.update(person({ x: 0.9 }).frame, t);
  assert.ok(out!.image[L.lHip].x > x + 0.3, 'a lasting change is followed');
});

test('tracking: both legs put on one leg for a moment is not believed', () => {
  const st = new PoseStabilizer(ASPECT);
  const f = () => person({}).frame;
  let out: PoseFrame | null = null;
  for (let t = 0; t < 1000; t += 33) out = st.update(f(), t);
  const gap = out!.image[L.lAnkle].x - out!.image[L.rAnkle].x;
  for (let t = 1000; t < 1200; t += 33) {
    const bad = f();
    for (const [l, r] of [[25, 26], [27, 28]]) bad.image[l] = { ...bad.image[r] };
    out = st.update(bad, t);
  }
  assert.ok(out!.image[L.lAnkle].x - out!.image[L.rAnkle].x > 0.7 * gap);
});

test('tracking: a limb longer than the player’s own is not believed', () => {
  const st = new PoseStabilizer(ASPECT);
  let out: PoseFrame | null = null;
  for (let t = 0; t < 1000; t += 33) out = st.update(person({}).frame, t);
  const y = out!.image[L.lWrist].y;
  for (let t = 1000; t < 1200; t += 33) {
    const bad = person({}).frame;
    bad.image[L.lWrist] = { ...bad.image[L.lWrist], y: 0.9 };
    out = st.update(bad, t);
  }
  assert.ok(Math.abs(out!.image[L.lWrist].y - y) < 0.03);
});

test('3D: walking towards the camera and back shows as depth', () => {
  const closer = (t: number) => 1.5 * Math.sin((t / 4000) * Math.PI);
  const c = build(film(4, () => ({}), { closer }));
  const hip = (f: number) => (joint(c, f, J.lHip)[2] + joint(c, f, J.rHip)[2]) / 2;
  const zs = Array.from({ length: c.n }, (_, f) => hip(f));
  const came = Math.max(...zs) - (zs[0] + zs[zs.length - 1]) / 2;
  assert.ok(Math.abs(came - 1.5) < 0.25, `came ${came.toFixed(2)} m closer`);
  // Still on the floor, and still the same size.
  assert.ok(Math.min(...Array.from({ length: c.n }, (_, f) => joint(c, f, J.lHeel)[1])) > -0.03);
  const half = Math.round(c.n / 2);
  assert.ok(Math.abs(joint(c, half, J.head)[1] - joint(c, 0, J.head)[1]) < 0.12);
});

/** Kick-ups off the right foot, which is forwards, towards the camera. */
const kickUps = (): Pose => ({ hipR: 35, kneeR: 20 });
const flight = 0.7;
const kicked = person({ hipR: 35, kneeR: 20 }).joints;
/** Joints are from the hips; the floor is under the lowest heel or toe. */
const low = Math.min(kicked.lHeel[1], kicked.rHeel[1], kicked.lToe[1], kicked.rToe[1]);
/** The ball is kicked off the instep, between ankle and toes. */
const toe = [0, 1, 2].map((k) => kicked.rAnkle[k] + 0.6 * (kicked.rToe[k] - kicked.rAnkle[k]) - (k === 1 ? low : 0)) as Vec;
const ballAt = (t: number): Vec => {
  const u = (t % (flight * 1000)) / 1000;
  return [toe[0], toe[1] + 0.11 + (9.81 * flight * u) / 2 - (9.81 * u * u) / 2, toe[2]];
};

test('ball: flights are filled in where it was hidden, misreads are dropped, and it meets the foot in depth', () => {
  let n = 0;
  const raw = film(4.2, kickUps, {
    ball: (t) => {
      n++;
      const u = t % (flight * 1000);
      // Hidden near every touch, and for a long moment in one flight; a misread now and then.
      if (u < 90 || u > flight * 1000 - 90 || (t > 1500 && t < 1800) || n % 4 === 0) return null;
      return n % 23 === 0 ? [1.2, 1.6, 0] : ballAt(t);
    },
  });
  const c = build(raw);
  assert.ok(c.ball);
  // The 3D clip starts with the first picture after standing still.
  const start = raw.find((f) => f.t > STAND)!.t - STAND;
  let shown = 0;
  let worst = 0;
  let deep = 0;
  for (let f = 0; f < c.n; f++) {
    const t = (f * 1000) / c.fps + start;
    const b = [0, 1, 2].map((k) => c.ball![f * 3 + k]) as Vec;
    if (t < 150 || t > 4000 || Number.isNaN(b[0])) continue;
    shown++;
    const want = ballAt(t);
    worst = Math.max(worst, Math.hypot(b[0] - want[0], b[1] - want[1]));
    deep = Math.max(deep, Math.abs(b[2] - want[2]));
  }
  const due = Array.from({ length: c.n }, (_, f) => (f * 1000) / c.fps + start).filter((t) => t >= 150 && t <= 4000).length;
  assert.ok(shown > 0.95 * due, `shown ${shown} of ${due}`);
  assert.ok(worst < 0.06, `off by ${worst.toFixed(2)} m`);
  assert.ok(deep < 0.15, `off by ${deep.toFixed(2)} m in depth`);
  // At a touch the ball is as far forward as the foot.
  const f = Math.round(((3 * flight * 1000 - start) * c.fps) / 1000);
  const gap = c.ball![f * 3 + 2] - joint(c, f, J.rToe)[2];
  assert.ok(Math.abs(gap) < 0.15, `ball ${gap.toFixed(2)} m from the foot in depth`);
});

test('ball: rolling, flying and a misread make separate pieces', () => {
  const s = [];
  for (let t = 0; t < 600; t += 33) s.push({ t, x: 0.2 + 2 * (t / 1000), y: 0.11 });
  for (let t = 660; t < 1300; t += 33) {
    const u = (t - 660) / 1000;
    s.push({ t, x: 1.5, y: 0.11 + 3 * u - 4.905 * u * u });
  }
  s.splice(25, 0, { t: 900, x: -1, y: 2 });
  const pieces = ballPieces(s, 0.11);
  assert.deepEqual(pieces.map((p) => p.kind), ['floor', 'air']);
  assert.ok(Math.abs(pieces[1].pull - 1) < 0.15);
});

test('ball: distances follow the player’s real height', () => {
  const child = person({}, 1.2).frame;
  setPlayerHeight(undefined);
  const guess = metreInPicture(child, ASPECT)!;
  setPlayerHeight(1.2);
  const real = metreInPicture(child, ASPECT)!;
  setPlayerHeight(undefined);
  assert.ok(Math.abs(real - ZOOM) < 0.01, `${real}`);
  assert.ok(guess < 0.8 * ZOOM);
});

test('ball: one that lands while hidden is expected to bounce, not to sink into the floor', () => {
  const tr = new BallTracker();
  for (let i = 0; i < 6; i++) tr.update([{ x: 0.4, y: 0.4 + i * 0.05, r: 0.04, score: 0.9 }], i * 33, 0.4);
  assert.ok(tr.predict(400, 0.4, 0.8)!.y <= 0.8);
  assert.ok(tr.predict(400, 0.4)!.y > 0.9);
});
