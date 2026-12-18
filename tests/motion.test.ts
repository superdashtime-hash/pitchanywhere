/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { J, typicalLengths } from '@/lib/form/body';
import { boneDepth, euroAlpha, MotionFilter, OneEuro } from '@/lib/motion/MotionFilter';
import { MotionRecorder } from '@/lib/motion/MotionRecorder';
import { BONE, BONES, buildMesh, CORNER, cornerAt, Rig, rotate } from '@/lib/motion/rig';
import { OrbitCamera } from '@/lib/motion/Scene3DRenderer';
import { HELD, JOINT_NAMES, JOINTS, LIMBS, LOST, MotionFrame, PoseSample, ROOT, SEEN, toScene } from '@/lib/motion/skeleton';
import type { RawFrame, Vec } from '@/lib/form/clip';
import { L } from '@/lib/pose/geometry';

import { ASPECT, film, person, STAND, tall, type Pose } from './filmed';

/** Every frame through the filter, as happens live. `see` is called with the time since the movement began. */
function live(raw: RawFrame[], see: (t: number, f: MotionFrame, filter: MotionFilter) => void, filter = new MotionFilter(1.8)) {
  const s = new PoseSample();
  const out = new MotionFrame();
  for (const r of raw) {
    filter.update(s.read(r.t, ASPECT, r.image, r.world), out);
    see(r.t - STAND, out, filter);
  }
  return filter;
}
const at = (p: Float32Array, j: number): Vec => [p[j * 3], p[j * 3 + 1], p[j * 3 + 2]];
const apart = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const kick = (t: number): Pose => {
  const w = Math.sin((t / 1000) * 2 * Math.PI);
  return { hipR: 10 + 45 * w, kneeR: 25 - 20 * w, elbow: 40 };
};
/** The real model sees depth as less than it is. */
const squash = (raw: RawFrame[], k: number) => raw.map((f) => ({ ...f, world: f.world?.map((l) => ({ ...l, z: l.z * k })) }));

test('axes: up is up, towards the camera is towards the viewer, and left stays left', () => {
  const out = new Float32Array(3);
  toScene([0.2, 0.5, -0.3], 0, out, 0);
  assert.deepEqual([...out].map((v) => Math.round(v * 10) / 10), [0.2, -0.5, 0.3]);
  // x × y = z before and after: turned round, not mirrored.
  const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v) => {
    const o = new Float32Array(3);
    toScene(v, 0, o, 0);
    return o;
  });
  const turned = x[0] * (y[1] * z[2] - y[2] * z[1]) - x[1] * (y[0] * z[2] - y[2] * z[0]) + x[2] * (y[0] * z[1] - y[1] * z[0]);
  assert.equal(turned, 1);
  live(film(1, () => ({})), (t, f) => {
    if (t < 500) return;
    assert.ok(f.joints[J.head * 3 + 1] > 1.5 && f.joints[J.lToe * 3 + 1] < 0.1, 'upright');
    assert.ok(f.joints[J.lHip * 3] > f.joints[J.rHip * 3], 'their left is on the right of the picture');
    assert.ok(f.joints[J.lToe * 3 + 2] > f.joints[J.lHeel * 3 + 2], 'toes point at the camera');
  });
  assert.equal(JOINT_NAMES.length, JOINTS);
});

test('One Euro: calm at rest, quick in a swing, and never faster than a person', () => {
  assert.ok(euroAlpha(1, 1 / 30) < euroAlpha(10, 1 / 30));
  const f = new OneEuro(1);
  let seed = 3;
  const shake = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.04;
  let before = 0;
  let after = 0;
  for (let i = 0; i < 300; i++) {
    const v = [shake(), shake(), shake()];
    f.follow(0, v, 0, 1 / 30, 1.6, 5, 3);
    if (i < 30) continue;
    before += Math.hypot(...v) ** 2;
    after += Math.hypot(...f.p) ** 2;
  }
  assert.ok(after < before * 0.35, `jitter left: ${Math.sqrt(after / before).toFixed(2)}`);
  // A foot accelerating to 12 m/s.
  f.clear();
  let x = 0;
  for (let i = 0; i < 12; i++) {
    x += Math.min(12, i * 1.5) / 30;
    f.follow(0, [x, 0, 0], 0, 1 / 30, 1.6, 5, 3);
  }
  assert.ok(x - f.p[0] < 0.05, `behind by ${(x - f.p[0]).toFixed(3)} m`);
  f.follow(0, [x + 50, 0, 0], 0, 0.1, 1.6, 5, 3, 25);
  assert.ok(f.p[0] < x + 2.6);
});

test('bone depth: a short-looking bone points in or out, in the direction the model says', () => {
  assert.ok(Math.abs(boneDepth(0.2, 0.45, 0.15, 0) - Math.sqrt(0.45 ** 2 - 0.2 ** 2)) < 0.01);
  assert.ok(boneDepth(0.2, 0.45, -0.15, 0) < -0.35);
  // The model can't decide, but it pointed forwards a moment ago.
  assert.ok(boneDepth(0.2, 0.45, -0.01, 0.4) > 0.3);
  // Seen at full length there is nothing to add.
  assert.ok(Math.abs(boneDepth(0.449, 0.45, 0.02, 0)) < 0.03);
});

test('a kick at the camera keeps its depth even when the model squashes it', () => {
  for (const [k, most] of [[1, 0.045], [0.6, 0.06], [0.35, 0.075]]) {
    let off = 0;
    let raw = 0;
    let n = 0;
    let reach = 0;
    live(squash(film(5, kick), k), (t, f) => {
      if (t < 500) return;
      const want = person(kick(t)).joints.rAnkle;
      const from = (p: Float32Array): Vec => [0, 1, 2].map((c) => p[J.rAnkle * 3 + c] - p[ROOT * 3 + c]) as Vec;
      off += apart(from(f.joints), want);
      raw += apart(from(f.raw), want);
      reach = Math.max(reach, from(f.joints)[2]);
      n++;
    });
    assert.ok(off / n < most, `depth × ${k}: off by ${(off / n).toFixed(3)} m`);
    if (k < 0.5) assert.ok(raw / n > 3 * (off / n), `the model alone is ${(raw / n).toFixed(2)} m off`);
    assert.ok(reach > 0.62, `swings ${reach.toFixed(2)} m forwards`);
  }
});

test('bones keep their length, close by and far away', () => {
  const lengths: number[][] = [];
  const usual: number[] = [];
  const f = live(film(6, (t) => ({ ...kick(t), x: 0 }), { closer: (t) => Math.min(1.5, t / 3000) }), (t, fr, filter) => {
    if (t < 3000) return;
    for (const [j, p, key] of LIMBS) assert.ok(Math.abs(apart(at(fr.joints, j), at(fr.joints, p)) - filter.lengths[key]) < 1e-4, `${key} ${JOINT_NAMES[j]} ${t} state ${fr.state[j]} ${apart(at(fr.joints, j), at(fr.joints, p))}`);
    lengths.push(LIMBS.map(([j, p]) => apart(at(fr.joints, j), at(fr.joints, p))));
    usual.push(fr.joints[ROOT * 3 + 2]);
  });
  assert.ok(f.calibrated > 0.6);
  lengths[0].forEach((l, i) => assert.ok(lengths.every((x) => Math.abs(x[i] - l) < 2e-3), `bone ${i}`));
  assert.ok(usual[usual.length - 1] > 1.2, `came ${usual[usual.length - 1].toFixed(2)} of 1.5 m closer`);
  assert.ok(Math.abs(f.lengths.thigh - typicalLengths(1.8).thigh) < 0.02);
});

test('a hidden leg is carried along and flagged, not thrown across the picture', () => {
  const hide = (r: RawFrame, t: number): RawFrame => {
    if (t < 1500 || t > 2100) return r;
    const wild = (l: { x: number; y: number; z: number }, i: number) => ([L.rKnee, L.rAnkle, L.rHeel, L.rFoot].includes(i as 26) ? { ...l, x: l.x + 0.3, y: l.y - 0.2, visibility: 0.1 } : l);
    return { ...r, image: r.image!.map(wild), world: r.world!.map(wild) };
  };
  let last: Vec | null = null;
  let held = 0;
  live(film(4, () => ({}), { fault: hide }), (t, f) => {
    const a = at(f.joints, J.rAnkle);
    if (last && t > 500) assert.ok(apart(a, last) < 0.06, `jumped ${apart(a, last).toFixed(2)} m at ${t.toFixed(0)}`);
    last = a;
    if (t > 1550 && t < 2050) {
      held++;
      assert.equal(f.state[J.rAnkle], HELD);
      assert.ok(f.sure[J.rAnkle] < 0.4);
      assert.equal(f.state[J.lAnkle], SEEN);
    }
    if (t > 2300) assert.equal(f.state[J.rAnkle], SEEN);
  });
  assert.ok(held > 10);
});

test('hidden for long is called lost', () => {
  const hide = (r: RawFrame, t: number): RawFrame => (t < 500 ? r : { ...r, image: r.image!.map((l, i) => (i === L.lWrist ? { ...l, visibility: 0.05 } : l)) });
  live(film(3, () => ({}), { fault: hide }), (t, f) => t > 2000 && assert.equal(f.state[J.lWrist], LOST));
});

test('legs with left and right mixed up, and single wild frames, don’t show', () => {
  const M = (i: number) => (i >= 25 ? (i % 2 ? i + 1 : i - 1) : i);
  const fault = (r: RawFrame, t: number): RawFrame => {
    const n = Math.round(t / 33.3);
    if (t > 1000 && n % 25 < 4) return { ...r, image: r.image!.map((_, i) => r.image![M(i)]), world: r.world!.map((_, i) => r.world![M(i)]) };
    if (t > 1000 && n % 25 === 14) return { ...r, world: r.world!.map((l, i) => (i === L.lWrist ? { ...l, x: l.x + 1.5 } : l)), image: r.image!.map((l, i) => (i === L.lWrist ? { ...l, x: l.x + 0.8 } : l)) };
    return r;
  };
  const steady = () => ({ hipR: 50, kneeR: 60 });
  const want = person(steady()).joints;
  live(film(4, steady, { fault }), (t, f) => {
    if (t < 1200) return;
    for (const [j, w] of [[J.rKnee, want.rKnee], [J.lKnee, want.lKnee], [J.lWrist, want.lWrist]] as const)
      assert.ok(apart([0, 1, 2].map((k) => f.joints[j * 3 + k] - f.joints[ROOT * 3 + k]) as Vec, w) < 0.15, `joint ${j} at ${t.toFixed(0)}`);
  });
});

test('feet stand on the pitch, and only a real jump leaves it', () => {
  const low = (f: MotionFrame) => Math.min(...[J.lHeel, J.rHeel, J.lToe, J.rToe].map((j) => f.joints[j * 3 + 1]));
  live(film(5, (t) => ({ hipL: 40 * Math.sin(t / 300) ** 2, kneeL: 70 * Math.sin(t / 300) ** 2, hipR: 20, kneeR: 40 }), { closer: (t) => t / 5000 }), (t, f) => {
    if (t > 200) assert.ok(Math.abs(low(f) - 0.02) < 0.015, `foot at ${low(f).toFixed(3)} m`);
  });
  // Up 35 cm for 0.53 s, every 1.5 s.
  const air = (t: number) => {
    const s = (t % 1500) / 1000 - 0.5;
    return s > 0 && s < 0.534 ? 9.81 * 0.5 * s * (0.534 - s) : 0;
  };
  let top = 0;
  live(film(4.5, (t) => ({ air: air(t) })), (t, f) => {
    top = Math.max(top, low(f));
    if (t > 0 && t % 1500 < 450) assert.ok(low(f) < 0.05, `still up ${low(f).toFixed(2)} at ${t.toFixed(0)}`);
  });
  assert.ok(top > 0.24 && top < 0.42, `jumped ${top.toFixed(2)} of 0.35 m`);
});

test('a leaning phone is straightened out', () => {
  const tilt = (12 * Math.PI) / 180;
  const raw = film(4, () => ({})).map((f) => ({ ...f, world: f.world!.map((l) => ({ ...l, y: l.y * Math.cos(tilt) - l.z * Math.sin(tilt), z: l.y * Math.sin(tilt) + l.z * Math.cos(tilt) })) }));
  live(raw, (t, f) => {
    if (t < 3200) return;
    const [s, a] = [at(f.joints, J.lShoulder), at(f.joints, J.lAnkle)];
    assert.ok(Math.abs(Math.atan2(s[2] - a[2], s[1] - a[1])) < 0.07, `leans ${(s[2] - a[2]).toFixed(2)} m`);
  });
});

test('nobody in the picture: the body waits a moment, then goes', () => {
  const s = new PoseSample();
  const out = new MotionFrame();
  const filter = new MotionFilter(1.8);
  for (let t = 0; t < 1000; t += 33) filter.update(s.read(t, ASPECT, person({}).frame.image, person({}).frame.world), out);
  assert.ok(out.tracked);
  assert.ok(filter.update(s.read(1200, ASPECT, undefined, undefined), out).tracked);
  assert.equal(filter.update(s.read(1800, ASPECT, undefined, undefined), out).tracked, false);
  assert.ok(filter.update(s.read(1900, ASPECT, person({}).frame.image, person({}).frame.world), out).tracked);
  // Turning the phone starts over instead of mixing two pictures.
  filter.update(s.read(1933, 1 / ASPECT, person({}).frame.image, person({}).frame.world), out);
  assert.ok(out.tracked && [...out.joints].every(Number.isFinite));
});

test('the ball is placed at the foot that plays it', () => {
  const s = new PoseSample();
  const out = new MotionFrame();
  const filter = new MotionFilter(1.8);
  film(2, () => ({ hipR: 40, kneeR: 10 }), { ball: (t) => (t < 0 ? null : [-0.11, 0.35, 0.6]) }).forEach((r) => {
    s.read(r.t, ASPECT, r.image, r.world);
    if (r.ball) s.ball.set([r.ball.x, r.ball.y, r.ball.r]);
    filter.update(s, out);
  });
  const ball = [...out.ball] as Vec;
  assert.ok(apart(ball, at(out.joints, J.rToe)) < 0.3, JSON.stringify(ball));
});

test('recording: plays at every speed, goes to any moment and survives JSON', () => {
  const rec = new MotionRecorder(180);
  rec.start();
  live(film(3, kick), (_, f) => rec.push(f));
  const n = rec.frames;
  rec.push(new MotionFrame()); // Time can't run backwards.
  rec.stop();
  assert.equal(rec.frames, n);
  assert.equal(rec.seen, n);
  const empty = new MotionRecorder();
  empty.start();
  empty.push(new MotionFrame());
  assert.deepEqual([empty.frames, empty.seen], [1, 0], 'nobody was there');
  assert.ok(n > 120 && Math.abs(rec.duration - 4170) < 60, `${rec.duration}`);

  for (const speed of [0.25, 0.5, 1] as const) {
    rec.speed = speed;
    rec.seek(0);
    rec.play();
    for (let i = 0; i < 50; i++) rec.tick(20);
    assert.ok(Math.abs(rec.position - 1000 * speed) < 1);
    rec.pause();
    rec.tick(100);
    assert.ok(Math.abs(rec.position - 1000 * speed) < 1);
  }
  rec.seek(1e9);
  assert.equal(rec.position, rec.duration);
  rec.step(-1);
  assert.ok(rec.duration - rec.position > 20 && rec.duration - rec.position < 45);
  rec.play();
  rec.tick(60);
  assert.ok(rec.position < 100, 'starts over at the end');

  const [a, b, c] = [new MotionFrame(), new MotionFrame(), new MotionFrame()];
  rec.at(1998, a);
  rec.at(2031.3, b);
  rec.at(2014.65, c);
  for (const k of [J.rAnkle * 3, J.rAnkle * 3 + 2]) assert.ok(Math.abs(c.joints[k] - (a.joints[k] + b.joints[k]) / 2) < 2e-3, 'in between');

  const back = MotionRecorder.fromJSON(JSON.parse(JSON.stringify(rec.toJSON())));
  assert.equal(back.frames, n);
  assert.equal(back.heightCm, 180);
  back.at(1998, b);
  a.joints.forEach((v, i) => assert.ok(Math.abs(v - b.joints[i]) < 0.0011));
  a.sure.forEach((v, i) => assert.ok(Math.abs(v - b.sure[i]) < 0.006));
  for (const bad of [null, {}, [], { format: 'x' }, { ...rec.toJSON(), frames: [{ t: 0, on: 1, p: [1], r: [], c: [], s: [], b: null }] }]) assert.throws(() => MotionRecorder.fromJSON(bad), /isn’t a PitchAnywhere/);
  assert.ok(rec.topFootSpeed() > 2 && rec.topFootSpeed() < 8, `${rec.topFootSpeed()}`);
});

test('replay: a slow phone’s recording shows the body all the way through', () => {
  const rec = new MotionRecorder(180);
  rec.start();
  let n = 0;
  live(film(4, kick).filter((_, i) => i % 15 === 0), (_, f) => {
    rec.push(f);
    n++;
  });
  rec.stop();
  assert.ok(n < 14, 'about two pictures a second');
  const f = new MotionFrame();
  for (let t = -5; t <= rec.duration; t += 20) {
    rec.at(t, f);
    assert.ok(f.tracked, `gone at ${t}`);
    assert.ok(f.joints.every(Number.isFinite));
  }
});

test('the view recovers from a bad position', () => {
  const c = new OrbitCamera();
  c.follow(NaN, 0.9, 0, 0);
  c.follow(1, 0.9, 2, 0);
  c.update(-0.001, 1);
  c.update(0.016, 1);
  assert.deepEqual([...c.target].map((v) => Math.round(v * 10) / 10), [1, 0.9, 2]);
  assert.ok(c.view.every(Number.isFinite));
});

const pointAlong = (rig: Rig, b: number) => {
  const v = new Float32Array(3);
  rotate(rig.rot, b * 4, 0, 1, 0, v);
  return v;
};

test('rig: every bone points at its joint with a clean quaternion, whatever the pose', () => {
  const rig = new Rig(tall, typicalLengths(1.8));
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  const ends: [number, number, number][] = [[BONE.lUpperArm, J.lShoulder, J.lElbow], [BONE.rForearm, J.rElbow, J.rWrist], [BONE.lThigh, J.lHip, J.lKnee], [BONE.rShin, J.rKnee, J.rAnkle], [BONE.lFoot, J.lHeel, J.lToe], [BONE.chest, -1, -1]];
  for (let n = 0; n < 500; n++) {
    const p = new Float32Array(JOINTS * 3).map(() => rnd() * 2);
    rig.solve(p);
    for (let b = 0; b < BONES - 1; b++) assert.ok(Math.abs(Math.hypot(...rig.rot.subarray(b * 4, b * 4 + 4)) - 1) < 1e-4);
    for (const [b, i, j] of ends) {
      if (i < 0) continue;
      const [a, c] = [at(p, i), at(p, j)];
      const l = apart(a, c);
      const v = pointAlong(rig, b);
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(v[k] - (c[k] - a[k]) / l) < 1e-3, `bone ${b}`);
    }
  }
});

test('rig: limbs don’t spin when a leg or arm goes all the way round', () => {
  const rig = new Rig(tall, typicalLengths(1.8));
  const names = Object.keys(J) as (keyof typeof J)[];
  const pose = (p: Pose, arm: number) => {
    const { joints } = person(p);
    const out = new Float32Array(JOINTS * 3);
    names.forEach((k) => out.set(joints[k], J[k] * 3));
    // The left arm swings up in front and overhead.
    const s = joints.lShoulder;
    for (const [j, l] of [[J.lElbow, 0.33], [J.lWrist, 0.6]]) out.set([s[0] + 0.05, s[1] - Math.cos(arm) * l, s[2] + Math.sin(arm) * l], j * 3);
    return out;
  };
  const before = new Float32Array(BONES * 4);
  for (let i = 0; i <= 120; i++) {
    const u = i / 120;
    rig.solve(pose({ hipR: -50 + 160 * u, kneeR: 100 * u, turn: 0 }, u * Math.PI));
    if (i)
      for (let b = 0; b < BONES - 1; b++) {
        let dot = 0;
        for (let k = 0; k < 4; k++) dot += rig.rot[b * 4 + k] * before[b * 4 + k];
        const turned = (2 * Math.acos(Math.min(1, Math.abs(dot))) * 180) / Math.PI;
        assert.ok(turned < 6, `bone ${b} turned ${turned.toFixed(0)}° in one step`);
      }
    before.set(rig.rot);
  }
});

test('mesh: solid, on the pitch, facing the right way, and thicker with weight', () => {
  const l = typicalLengths(1.8);
  const { joints } = person({});
  const p = new Float32Array(JOINTS * 3);
  const low = Math.min(joints.lHeel[1], joints.lToe[1]) - 0.02;
  (Object.keys(J) as (keyof typeof J)[]).forEach((k) => p.set([joints[k][0], joints[k][1] - low, joints[k][2]], J[k] * 3));
  const measure = (kg: number) => {
    const rig = new Rig({ ...tall, weightKg: kg }, l);
    const m = buildMesh(rig);
    rig.solve(p);
    rig.ballAt(0, 0.11, 1);
    assert.equal(m.data.length, (m.body + m.ball) * CORNER);
    assert.equal(m.body % 3, 0);
    const v = new Float32Array(3);
    const size = { lo: Infinity, hi: -Infinity, wide: 0, nose: 0, blueLeft: 0 };
    for (let i = 0; i < m.body; i++) {
      cornerAt(rig, m, i, v);
      assert.ok(v.every(Number.isFinite));
      size.lo = Math.min(size.lo, v[1]);
      size.hi = Math.max(size.hi, v[1]);
      if (v[1] > 1 && v[1] < 1.2 && Math.abs(v[0]) < 0.1) size.wide = Math.max(size.wide, v[2]);
      if (v[1] > 1.6) size.nose = Math.max(size.nose, v[2]);
      if (m.data[i * CORNER + 8] === 1) size.blueLeft = Math.max(size.blueLeft, v[0]);
    }
    return size;
  };
  const a = measure(60);
  assert.ok(a.lo > -0.05 && a.hi > 1.72 && a.hi < 1.92, JSON.stringify(a));
  assert.ok(a.nose > 0.08, 'the nose points at the camera');
  assert.ok(a.blueLeft > 0.05, 'the left boot is the blue one');
  assert.ok(measure(110).wide > a.wide);
});
