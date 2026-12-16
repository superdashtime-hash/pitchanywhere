/**
 * Judges a 3D recording. Every check has a goal range that depends on this player: their height, weight, build,
 * measured proportions, age, experience and which foot is the strong one. Goals are coaching guides, not medical limits.
 */
import { J, legLength, lengthText, MASS, speedText, thighExcess, weightText } from '@/lib/form/body';
import { add, cross, dot, halfway, joint, size, take, times, unit, type Clip, type Vec } from '@/lib/form/clip';
import type { MoveId } from '@/lib/form/moves';
import type { Experience } from '@/lib/types';

const G = 9.81;

export interface Finding {
  id: string;
  kind: 'good' | 'fix';
  title: string;
  /** What was measured, and the goal for this player. */
  value: string;
  goal: string;
  tip: string;
  /** Why the goal is what it is, when their body changed it. */
  why?: string;
  /** Moment to look at, and which joints to light up. */
  frame: number;
  joints: number[];
  drillId?: string;
  /** 0..1 */
  score: number;
  weight: number;
}

export interface Report {
  /** 0..100 */
  score: number;
  reps: number;
  findings: Finding[];
  /** Things worth knowing that aren't right or wrong. */
  facts: { label: string; value: string }[];
  /** What couldn't be judged, and how to film it next time. */
  notes: string[];
  /** Named moments for the timeline. */
  moments: { label: string; frame: number }[];
}

export interface Context {
  move: MoveId;
  /** The foot they meant to kick with. */
  foot?: 'left' | 'right';
  experience?: Experience;
}

const deg = (r: number) => (r * 180) / Math.PI;
const angle = (a: Vec, b: Vec) => deg(Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))));
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);

const SIDES = {
  left: { shoulder: J.lShoulder, elbow: J.lElbow, wrist: J.lWrist, hip: J.lHip, knee: J.lKnee, ankle: J.lAnkle, heel: J.lHeel, toe: J.lToe },
  right: { shoulder: J.rShoulder, elbow: J.rElbow, wrist: J.rWrist, hip: J.rHip, knee: J.rKnee, ankle: J.rAnkle, heel: J.rHeel, toe: J.rToe },
} as const;
type Side = keyof typeof SIDES;
const other = (s: Side): Side => (s === 'left' ? 'right' : 'left');
const BOTH: Side[] = ['left', 'right'];

/** Measurements on a clip. */
export class Body {
  constructor(readonly c: Clip) {}
  at = (f: number, j: number) => joint(this.c, f, j);
  ms = (frames: number) => (frames * 1000) / this.c.fps;
  frames = (ms: number) => Math.max(1, Math.round((ms / 1000) * this.c.fps));

  /** Metres per second. */
  velocity(f: number, j: number): Vec {
    const a = Math.max(0, f - 1);
    const b = Math.min(this.c.n - 1, f + 1);
    return times(take(this.at(b, j), this.at(a, j)), this.c.fps / Math.max(1, b - a));
  }
  speed = (f: number, j: number) => size(this.velocity(f, j));
  /** 0 = straight leg. */
  kneeBend(f: number, s: Side) {
    const k = SIDES[s];
    return 180 - angle(take(this.at(f, k.hip), this.at(f, k.knee)), take(this.at(f, k.ankle), this.at(f, k.knee)));
  }
  elbowBend(f: number, s: Side) {
    const k = SIDES[s];
    return 180 - angle(take(this.at(f, k.shoulder), this.at(f, k.elbow)), take(this.at(f, k.wrist), this.at(f, k.elbow)));
  }
  hipMid = (f: number) => halfway(this.at(f, J.lHip), this.at(f, J.rHip));
  chest = (f: number) => halfway(this.at(f, J.lShoulder), this.at(f, J.rShoulder));
  /** Horizontal direction the body faces. */
  facing(f: number): Vec {
    const across = add(take(this.at(f, J.lHip), this.at(f, J.rHip)), take(this.at(f, J.lShoulder), this.at(f, J.rShoulder)));
    return unit(cross([across[0], 0, across[2]], [0, 1, 0]));
  }
  /** Trunk angle from upright: forward and towards the left, degrees. */
  lean(f: number) {
    const t = unit(take(this.chest(f), this.hipMid(f)));
    const fwd = this.facing(f);
    const left = cross([0, 1, 0], fwd);
    return { forward: deg(Math.atan2(dot(t, fwd), t[1])), left: deg(Math.atan2(dot(t, left), t[1])) };
  }
  /** Shoulders turned against the hips, degrees. */
  twist(f: number) {
    const yaw = (a: number, b: number) => {
      const v = take(this.at(f, a), this.at(f, b));
      return Math.atan2(v[2], v[0]);
    };
    const d = deg(yaw(J.lShoulder, J.rShoulder) - yaw(J.lHip, J.rHip));
    return Math.abs(((d + 540) % 360) - 180);
  }
  /** How far the knee sits inside the middle between hip and ankle, as an angle of the leg. Positive = inwards. */
  kneeIn(f: number, s: Side) {
    const k = SIDES[s];
    const left = cross([0, 1, 0], this.facing(f));
    const inward = s === 'left' ? times(left, -1) : left;
    const off = dot(take(this.at(f, k.knee), halfway(this.at(f, k.hip), this.at(f, k.ankle))), inward);
    return deg(Math.asin(clamp(off / (legLength(this.c.lengths) / 2), -1, 1)));
  }
  /** Lowest point of a foot above the floor. */
  footHeight = (f: number, s: Side) => Math.min(this.at(f, SIDES[s].heel)[1], this.at(f, SIDES[s].toe)[1]) - 0.02;
  /** How far round from facing the camera, 0 = front (or back), 90 = side. */
  view(from = 0, to = this.c.n - 1) {
    let z = 0;
    let n = 0;
    for (let f = from; f <= to; f += 3) {
      z += Math.abs(this.facing(f)[2]);
      n++;
    }
    return deg(Math.acos(clamp(z / Math.max(1, n), 0, 1)));
  }
  range = (from: number, to: number) => {
    const a = Math.max(0, Math.round(from));
    const b = Math.min(this.c.n - 1, Math.round(to));
    return Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
  };
}

const best = (fs: number[], value: (f: number) => number) => fs.reduce((m, f) => (value(f) > value(m) ? f : m), fs[0] ?? 0);

/** Tallest points of a signal, at least `apart` frames from each other. */
export function peaks(values: number[], min: number, apart: number): number[] {
  const order = values.map((v, i) => i).filter((i) => values[i] >= min && values[i] >= (values[i - 1] ?? -Infinity) && values[i] >= (values[i + 1] ?? -Infinity));
  const out: number[] = [];
  for (const i of order.sort((a, b) => values[b] - values[a])) if (out.every((o) => Math.abs(o - i) >= apart)) out.push(i);
  return out.sort((a, b) => a - b);
}

interface Check {
  id: string;
  value: number;
  /** Goal range. Leave one side open with ±Infinity. */
  lo: number;
  hi: number;
  /** How far outside the range scores nothing. */
  slack: number;
  show: (v: number) => string;
  weight?: number;
  frame: number;
  joints: number[];
  good: string;
  low?: [title: string, tip: string];
  high?: [title: string, tip: string];
  why?: string;
  drillId?: string;
}

const degrees = (v: number) => `${Math.round(v)}°`;

function judge(x: Check): Finding {
  const miss = x.value < x.lo ? x.lo - x.value : x.value > x.hi ? x.value - x.hi : 0;
  const score = clamp(1 - miss / x.slack, 0, 1);
  const goal = x.lo === -Infinity ? `up to ${x.show(x.hi)}` : x.hi === Infinity ? `at least ${x.show(x.lo)}` : `${x.show(x.lo)} to ${x.show(x.hi)}`;
  // Cameras aren't exact: a near miss is fine.
  const fix = score < 0.75 ? (x.value < x.lo ? x.low : x.high) : undefined;
  return {
    id: x.id, kind: fix ? 'fix' : 'good', title: fix ? fix[0] : x.good, tip: fix ? fix[1] : '', value: x.show(x.value), goal: !fix && miss > 0 && x.show(x.value) !== x.show(x.value < x.lo ? x.lo : x.hi) ? `${goal} (close enough)` : goal, why: x.why,
    frame: x.frame, joints: x.joints, drillId: fix ? x.drillId : undefined, score, weight: x.weight ?? 1,
  };
}

/** What counts as fast or high for this player, 1 = an adult who plays on a team. */
function level(c: Clip, experience: Experience = 'casual') {
  const age = { u12: 0.75, teen: 0.92, adult: 1, '35plus': 0.92 }[c.body.age];
  return age * { new: 0.78, casual: 0.88, team: 1, competitive: 1.1 }[experience];
}

type Part = Omit<Report, 'score'>;
const empty = (note: string): Part => ({ reps: 0, findings: [], facts: [], notes: [note], moments: [] });

function strike(b: Body, ctx: Context): Part {
  const { c } = b;
  const p = c.body;
  const leg = legLength(c.lengths);
  // Only the swing forwards is a kick, not the leg coming back down.
  // And the ball is next to the standing foot, so while the foot is still well behind that it can't have hit anything.
  const swing = (f: number, s: Side) => {
    const fwd = b.facing(f);
    const ahead = dot(take(b.at(f, SIDES[s].ankle), b.at(f, SIDES[other(s)].ankle)), fwd);
    return ahead > -0.25 * leg && dot(b.velocity(f, SIDES[s].ankle), fwd) > 0 ? b.speed(f, SIDES[s].ankle) : 0;
  };
  const top = (s: Side) => Math.max(...b.range(0, c.n - 1).map((f) => swing(f, s)));
  const fastest: Side = top('left') > top('right') ? 'left' : 'right';
  // Trust the player about which foot, unless the other one clearly did the kicking.
  const kick: Side = ctx.foot && top(ctx.foot) > 0.7 * top(fastest) ? ctx.foot : fastest;
  const stand = other(kick);
  const K = SIDES[kick];
  const S = SIDES[stand];
  const speeds = b.range(0, c.n - 1).map((f) => swing(f, kick));
  const max = Math.max(...speeds);
  if (max < 2.2) return empty('I didn’t see a kick. Swing through the ball at a normal pace, with your whole body in the picture.');
  const kicks = peaks(speeds, 0.6 * max, b.frames(800));
  let hit = speeds.indexOf(max);
  if (c.ball) {
    // With a ball in view, contact is when it takes off.
    const ballSpeed = (f: number) => Math.hypot(c.ball![(f + 1) * 3] - c.ball![f * 3], c.ball![(f + 1) * 3 + 1] - c.ball![f * 3 + 1]) * c.fps;
    const off = b.range(hit - b.frames(120), hit + b.frames(150)).find((f) => ballSpeed(f) > 3);
    if (off !== undefined) hit = off;
  }
  const before = b.range(hit - b.frames(550), hit);
  const after = b.range(hit, hit + b.frames(550));
  const back = best(before, (f) => b.kneeBend(f, kick));
  const planted = before.find((f) => f > hit - b.frames(350) && b.speed(f, S.ankle) < 0.9 && b.footHeight(f, stand) < 0.06) ?? Math.max(0, hit - b.frames(100));
  const finish = best(after, (f) => b.at(f, K.ankle)[1]);
  const lean = b.lean(hit);
  const armOut = best(before, (f) => angle(take(b.at(f, SIDES[stand].elbow), b.at(f, SIDES[stand].shoulder)), take(b.hipMid(f), b.chest(f))));
  const arm = angle(take(b.at(armOut, SIDES[stand].elbow), b.at(armOut, SIDES[stand].shoulder)), take(b.hipMid(armOut), b.chest(armOut)));
  const twistAt = best(before, (f) => b.twist(f));

  const weak = p.foot !== 'both' && kick !== p.foot;
  const easier = weak ? 0.85 : 1;
  const aim = 8.2 * leg * level(c, ctx.experience) * easier;
  const side = b.view(planted, hit) > 35;
  const footName = `${kick} foot${p.foot === 'both' ? '' : weak ? ' (weaker)' : ' (stronger)'}`;
  const findings = [
    judge({
      id: 'f-speed', value: max, lo: aim, hi: Infinity, slack: aim * 0.6, show: (v) => speedText(v, p), weight: 1.1, frame: speeds.indexOf(max), joints: [K.knee, K.ankle, K.toe],
      good: 'Quick leg swing', low: ['Swing faster', 'Let your hip pull the leg through and snap your knee straight at the last moment, like cracking a whip.'],
      why: `A longer leg swings faster, so this goal comes from your ${lengthText(leg, p)} legs${weak ? ', and it’s 15% lower for your weaker foot' : ''}.`, drillId: 'shadow-strikes',
    }),
    judge({
      id: 'f-backswing', value: b.kneeBend(back, kick), lo: 75 * (weak ? 0.92 : 1), hi: 135, slack: 45, show: degrees, weight: 1.1, frame: back, joints: [K.hip, K.knee, K.ankle],
      good: 'Good backswing', low: ['Bigger backswing', 'Bring your heel up towards your backside before the swing. A folded leg whips through faster.'],
      high: ['Backswing is too big', 'You’re folding the leg so far that it arrives late. Shorten it a little and strike cleanly.'], drillId: 'shadow-strikes',
    }),
    judge({
      id: 'f-plant-knee', value: b.kneeBend(hit, stand), lo: 12, hi: 50, slack: 22, show: degrees, frame: hit, joints: [S.hip, S.knee, S.ankle],
      good: 'Steady standing leg', low: ['Bend your standing knee', 'A locked leg can’t steady you or soak up the step. Land on it with a soft knee.'],
      high: ['Standing leg sinks', `Your standing leg folds as you kick, which drops your power. Single-leg strength fixes that${p.build === 'slim' ? ', and it adds the weight behind the ball that a slim build misses' : ''}.`], drillId: 'single-leg-reach',
    }),
    judge({
      id: 'f-follow', value: b.at(finish, K.ankle)[1] / leg, lo: 0.42 * (weak ? 0.9 : 1), hi: Infinity, slack: 0.32, show: (v) => `${Math.round(v * 100)}% of leg height`, frame: finish, joints: [K.hip, K.knee, K.ankle],
      good: 'Full follow-through', low: ['Kick through the ball', 'Your leg stops early. Keep it moving towards the target after contact and land on that foot.'], drillId: 'turn-and-shoot',
    }),
    judge({
      id: 'f-arm', value: arm, lo: 45, hi: Infinity, slack: 40, show: degrees, weight: 0.7, frame: armOut, joints: [SIDES[stand].shoulder, SIDES[stand].elbow],
      good: 'Arm out for balance', low: ['Use your opposite arm', `Throw your ${stand} arm out as you step in. It balances the swing and opens your body.`], drillId: 'penalty-routine',
    }),
  ];
  const notes: string[] = [];
  if (side)
    findings.push(
      judge({
        id: 'f-lean', value: lean.forward, lo: -8, hi: 32, slack: 18, show: (v) => (v < 0 ? `${Math.round(-v)}° back` : `${Math.round(v)}° forward`), weight: 1.2, frame: hit, joints: [J.lShoulder, J.rShoulder, J.lHip, J.rHip],
        good: 'Body over the ball', low: ['You’re leaning back', 'Leaning back sends the ball over the bar. Keep your chest over the ball and land on your kicking foot.'],
        high: ['Bent over too far', 'Stay tall through your trunk: bending at the waist blocks your hips.'],
        drillId: 'shadow-strikes',
      }),
    );
  else notes.push('To judge whether you lean back or stay over the ball, put the phone to your side next time.');
  if (c.ball && side) {
    const i = [hit - 1, hit - 2, hit, hit - 3].find((f) => f >= 0 && !Number.isNaN(c.ball![f * 3]));
    if (i !== undefined) {
      const foot = halfway(b.at(hit, S.toe), b.at(hit, S.heel));
      const ahead = dot(take([c.ball[i * 3], 0, foot[2]], [foot[0], 0, foot[2]]), b.facing(hit));
      findings.push(
        judge({
          id: 'f-plant-ball', value: ahead, lo: -0.12, hi: 0.2 * (p.heightCm / 175), slack: 0.22, show: (v) => `ball ${lengthText(Math.abs(v), p)} ${v >= 0 ? 'ahead of' : 'behind'} your foot`, weight: 1.1, frame: planted, joints: [S.ankle, S.toe],
          good: 'Plant foot is next to the ball', low: ['You step past the ball', 'Plant your standing foot level with the ball, not beyond it.'],
          high: ['Plant closer to the ball', 'Your standing foot is too far behind. Take one more step so it lands beside the ball.'], drillId: 'penalty-routine',
        }),
      );
    }
  }
  if (ctx.foot && kick !== ctx.foot) notes.push(`You picked your ${ctx.foot} foot, but your ${kick} foot did the kicking, so that’s the one judged here.`);
  return {
    reps: kicks.length,
    findings,
    facts: [
      { label: 'Kicked with', value: footName },
      { label: 'Foot speed', value: speedText(max, p) },
      { label: 'Shoulder turn', value: degrees(b.twist(twistAt)) },
      // The moving mass behind the ball: the leg, at the speed of the foot.
      { label: 'Weight of your leg', value: weightText((MASS.thigh + MASS.shin + MASS.foot) * p.weightKg, p) },
    ],
    notes,
    moments: [{ label: 'Backswing', frame: back }, { label: 'Plant', frame: planted }, { label: 'Contact', frame: hit }, { label: 'Follow-through', frame: finish }].sort((x, y) => x.frame - y.frame),
  };
}

/** Stretches of time when both feet are off the floor. */
export function flights(b: Body) {
  const up = b.range(0, b.c.n - 1).map((f) => BOTH.every((s) => b.footHeight(f, s) > 0.035));
  const out: { from: number; to: number; top: number; height: number }[] = [];
  for (let f = 1; f < up.length; f++) {
    if (!up[f] || up[f - 1]) continue;
    let to = f;
    while (to + 1 < up.length && up[to + 1]) to++;
    if (to + 1 >= up.length) break;
    const inside = b.range(f, to);
    const top = best(inside, (x) => b.hipMid(x)[1]);
    const height = Math.max(...inside.map((x) => Math.min(...BOTH.map((s) => b.footHeight(x, s)))));
    if (b.ms(to - f) >= 130 && height > 0.06) out.push({ from: f, to: to + 1, top, height });
    f = to;
  }
  return out;
}

function jump(b: Body, ctx: Context): Part {
  const { c } = b;
  const p = c.body;
  const all = flights(b);
  if (!all.length) return empty('I didn’t see a jump. Keep your feet and head in the picture the whole time.');
  const leg = legLength(c.lengths);
  const main = all.reduce((m, x) => (x.height > m.height ? x : m));
  // A jump is spotted once it's clearly off the floor. The time counts from the last touch to the next.
  const off = (f: number) => f > 0 && f < c.n - 1 && BOTH.every((s) => b.footHeight(f, s) > 0.005);
  let airStart = main.from;
  let airEnd = main.to;
  while (off(airStart - 1)) airStart--;
  while (off(airEnd)) airEnd++;
  const landings = all.map((x) => {
    const fs = b.range(x.to, x.to + b.frames(600));
    const low = best(fs, (f) => b.kneeBend(f, 'left') + b.kneeBend(f, 'right'));
    const drop = Math.max(0.03, b.hipMid(x.to)[1] - b.hipMid(low)[1]);
    return { ...x, low, bend: (b.kneeBend(low, 'left') + b.kneeBend(low, 'right')) / 2, drop };
  });
  const land = landings.find((x) => x.from === main.from)!;
  // Falling from that height and stopping over that distance: average push from the floor, in body weights.
  const force = 1 + main.height / land.drop;
  const heavy = p.weightKg / (p.heightCm / 100) ** 2;
  const extra = clamp((heavy - 24) * 1.2, 0, 10);
  const aim = 0.34 * leg * level(c, ctx.experience) * (p.build === 'athletic' ? 1.06 : 1);
  const front = b.view(land.from, land.low) < 50;
  const bend = mean(landings.map((x) => x.bend));
  const gap = Math.abs(b.kneeBend(land.low, 'left') - b.kneeBend(land.low, 'right'));
  const findings = [
    judge({
      id: 'f-jump', value: main.height, lo: aim, hi: Infinity, slack: aim * 0.8, show: (v) => lengthText(v, p), weight: 0.8, frame: main.top, joints: [J.lHip, J.rHip],
      good: 'Good height', low: ['Jump higher', 'Dip quickly, swing both arms up and push the floor away until your legs are straight.'], why: `Set for your height, age and experience.`, drillId: 'header-jumps',
    }),
    judge({
      id: 'f-landing', value: bend, lo: 52 + extra, hi: 115, slack: 32, show: degrees, weight: 1.4, frame: land.low, joints: [J.lKnee, J.rKnee, J.lHip, J.rHip],
      good: 'Soft landing', low: ['Land softer', 'Bend your hips and knees as you touch down and sink into it. Aim to land without a sound.'],
      high: ['Sinking too deep', 'You drop a long way after landing. Catch yourself a little earlier so you’re ready to move.'],
      why: p.age === 'u12' || p.age === 'teen' ? undefined : extra > 1 ? `Your legs stop ${weightText(p.weightKg, p)} on every landing, so a deeper bend pays off for you.` : undefined, drillId: 'header-jumps',
    }),
    judge({
      id: 'f-even-legs', value: gap, lo: -Infinity, hi: 12, slack: 18, show: degrees, frame: land.low, joints: [J.lKnee, J.rKnee], good: 'Both legs share the landing',
      high: ['Land on both legs evenly', `Your ${b.kneeBend(land.low, 'left') > b.kneeBend(land.low, 'right') ? 'left' : 'right'} knee bends much more. Touch down with both feet together.`], drillId: 'single-leg-reach',
    }),
  ];
  const notes: string[] = [];
  if (front) {
    const worst = BOTH.reduce((m, s) => (b.kneeIn(land.low, s) > b.kneeIn(land.low, m) ? s : m));
    findings.push(
      judge({
        id: 'f-knees-in', value: b.kneeIn(land.low, worst), lo: -Infinity, hi: 7, slack: 10, show: (v) => (v < 0 ? `${Math.round(-v)}° outwards` : `${Math.round(v)}° inwards`), weight: 1.5, frame: land.low, joints: [SIDES[worst].knee],
        good: 'Knees stay in line', high: [`Your ${worst} knee falls in`, 'Push your knees out over your toes as you land. This protects your knee ligaments.'], drillId: 'skater-hops',
      }),
    );
  } else notes.push('To check whether your knees fall inwards, face the phone next time.');
  return {
    reps: all.length,
    findings,
    facts: [
      { label: 'Highest jump', value: lengthText(main.height, p) },
      { label: 'Time in the air', value: `${(b.ms(airEnd - airStart) / 1000).toFixed(2)} s` },
      { label: 'Landing load', value: `about ${force.toFixed(1)}× your weight` },
      { label: 'On your legs', value: `about ${weightText(force * p.weightKg, p)}` },
    ],
    notes,
    moments: [{ label: 'Take-off', frame: main.from }, { label: 'Top', frame: main.top }, { label: 'Touchdown', frame: main.to }, { label: 'Deepest', frame: land.low }],
  };
}

function squat(b: Body): Part {
  const { c } = b;
  const p = c.body;
  const bendAt = b.range(0, c.n - 1).map((f) => (b.kneeBend(f, 'left') + b.kneeBend(f, 'right')) / 2);
  const max = Math.max(...bendAt);
  if (max < 35) return empty('I didn’t see a squat. Bend your knees and sit back, with your whole body in the picture.');
  const reps = peaks(bendAt, Math.max(35, 0.65 * max), b.frames(900));
  const low = reps.reduce((m, f) => (bendAt[f] > bendAt[m] ? f : m));
  const long = thighExcess(c.lengths);
  // Long thighs push the hips back, so the trunk has to lean further forward to keep balance.
  const leanMax = 47 + clamp(long * 90, -6, 12);
  const lean = mean(reps.map((f) => b.lean(f).forward));
  const depth = mean(reps.map((f) => bendAt[f]));
  const rise = Math.max(...BOTH.map((s) => b.at(low, SIDES[s].heel)[1] - b.at(low, SIDES[s].toe)[1]));
  const standing = b.range(0, c.n - 1).filter((f) => bendAt[f] < 25);
  const flat = standing.length ? mean(standing.map((f) => Math.max(...BOTH.map((s) => b.at(f, SIDES[s].heel)[1] - b.at(f, SIDES[s].toe)[1])))) : 0;
  const gap = mean(reps.map((f) => Math.abs(b.kneeBend(f, 'left') - b.kneeBend(f, 'right'))));
  const front = b.view() < 55;
  const down = reps.map((f) => {
    let a = f;
    while (a > 0 && bendAt[a] > 25) a--;
    return b.ms(f - a) / 1000;
  });
  const deep = p.age === '35plus' ? 85 : 92;
  const feetSeen = Math.min(...[J.lHeel, J.rHeel, J.lToe, J.rToe].map((j) => c.sure[j])) > 0.6;
  const findings = [
    judge({
      id: 'f-depth', value: depth, lo: deep, hi: Infinity, slack: 45, show: degrees, weight: 1.3, frame: low, joints: [J.lHip, J.rHip, J.lKnee, J.rKnee],
      good: 'Good depth', low: ['Go a little deeper', 'Sit down between your heels until your thighs are about level with the floor, as far as feels comfortable.'],
      why: long > 0.06 ? 'Your thighs are long for your trunk, so level thighs are harder for you to reach. A wider stance helps.' : undefined, drillId: 'tempo-squats',
    }),
    judge({
      id: 'f-squat-lean', value: lean, lo: -Infinity, hi: leanMax, slack: 22, show: (v) => degrees(Math.abs(v)), frame: low, joints: [J.lShoulder, J.rShoulder, J.lHip, J.rHip],
      good: 'Chest stays up', high: ['Lift your chest', 'Keep your chest up and brace your stomach. Reaching your arms forward helps.'],
      why: Math.abs(long) > 0.04 ? `Your thighs are ${long > 0 ? 'long' : 'short'} for your trunk, so ${long > 0 ? 'more' : 'less'} lean is normal for you.` : undefined, drillId: 'tempo-squats',
    }),
    feetSeen && judge({
      id: 'f-heels', value: Math.max(0, rise - flat), lo: -Infinity, hi: 0.035, slack: 0.05, show: (v) => lengthText(v, p), frame: low, joints: [J.lHeel, J.rHeel],
      good: 'Heels stay down', high: ['Keep your heels down', 'Your weight rolls onto your toes. Spread it over the whole foot; loosening your calves helps.'], drillId: 'tempo-squats',
    }),
    judge({
      id: 'f-even-legs', value: gap, lo: -Infinity, hi: 10, slack: 16, show: degrees, frame: low, joints: [J.lKnee, J.rKnee],
      good: 'Even on both legs', high: ['Use both legs evenly', 'One knee bends more than the other. Press the floor away with both feet.'], drillId: 'split-lunges',
    }),
  ].filter((x) => x !== false);
  const notes: string[] = feetSeen ? [] : ['Your feet weren’t fully in the picture, so your heels couldn’t be checked.'];
  if (front) {
    const worst = BOTH.reduce((m, s) => (b.kneeIn(low, s) > b.kneeIn(low, m) ? s : m));
    findings.push(
      judge({
        id: 'f-knees-in', value: b.kneeIn(low, worst), lo: -Infinity, hi: 6, slack: 10, show: (v) => (v < 0 ? `${Math.round(-v)}° outwards` : `${Math.round(v)}° inwards`), weight: 1.4, frame: low, joints: [SIDES[worst].knee],
        good: 'Knees in line with your toes', high: [`Your ${worst} knee falls in`, 'Push your knees out over your toes all the way down and up.'], drillId: 'skater-hops',
      }),
    );
  } else notes.push('To check whether your knees fall inwards, turn a little more towards the phone next time.');
  return {
    reps: reps.length,
    findings,
    facts: [
      { label: 'Deepest bend', value: degrees(max) },
      { label: 'Time going down', value: `${mean(down).toFixed(1)} s` },
      // Everything above the knees is lifted: about 88% of body weight.
      { label: 'You lifted', value: `${weightText(0.88 * p.weightKg, p)} × ${reps.length}` },
      { label: 'Thigh to trunk', value: long > 0.04 ? 'long thighs' : long < -0.04 ? 'short thighs' : 'average' },
    ],
    notes,
    moments: reps.slice(0, 5).map((f, i) => ({ label: `Squat ${i + 1}`, frame: f })),
  };
}

function run(b: Body, ctx: Context): Part {
  const { c } = b;
  const p = c.body;
  const leg = legLength(c.lengths);
  const lift = (s: Side) => b.range(0, c.n - 1).map((f) => angle(take(b.at(f, SIDES[s].knee), b.at(f, SIDES[s].hip)), [0, -1, 0]));
  const lifts = { left: lift('left'), right: lift('right') };
  const tops = { left: peaks(lifts.left, 22, b.frames(260)), right: peaks(lifts.right, 22, b.frames(260)) };
  const steps = [...tops.left, ...tops.right].sort((x, y) => x - y);
  if (steps.length < 6) return empty('I didn’t see enough running steps. Run on the spot for the whole recording, side-on to the phone.');
  const rate = ((steps.length - 1) / (b.ms(steps[steps.length - 1] - steps[0]) / 1000)) * 60;
  // Legs swing like pendulums: long ones are naturally slower.
  const natural = Math.sqrt(0.86 / leg);
  const aim = 168 * natural * level(c, ctx.experience === 'competitive' ? 'team' : ctx.experience) ** 0.3;
  const high = (s: Side) => mean(tops[s].map((f) => lifts[s][f]));
  const knee = tops.left.length && tops.right.length ? (high('left') + high('right')) / 2 : high(tops.left.length ? 'left' : 'right');
  const lean = mean(b.range(steps[0], steps[steps.length - 1]).map((f) => b.lean(f).forward));
  const elbows = mean(b.range(steps[0], steps[steps.length - 1]).flatMap((f) => BOTH.map((s) => b.elbowBend(f, s))));
  const gap = tops.left.length && tops.right.length ? Math.abs(high('left') - high('right')) : 0;
  const lazy: Side = high('left') < high('right') ? 'left' : 'right';
  const top = best(steps, (f) => Math.max(lifts.left[f], lifts.right[f]));
  const up: Side = lifts.left[top] > lifts.right[top] ? 'left' : 'right';
  const side = b.view() > 35;
  const findings = [
    judge({
      id: 'f-steps', value: rate, lo: aim, hi: Infinity, slack: 70, show: (v) => `${Math.round(v)} a minute`, weight: 1.1, frame: steps[1], joints: [J.lAnkle, J.rAnkle],
      good: 'Quick steps', low: ['Take quicker steps', 'Think “hot floor”: lighter and quicker, not bigger.'],
      why: natural > 1.03 ? 'Shorter legs turn over faster, so your goal is a bit higher.' : natural < 0.97 ? 'Long legs turn over slower, so your goal is a bit lower.' : undefined, drillId: 'toe-taps-sole-rolls',
    }),
    judge({
      id: 'f-knee-lift', value: knee, lo: 58, hi: Infinity, slack: 32, show: degrees, weight: 1.1, frame: top, joints: [SIDES[up].hip, SIDES[up].knee],
      good: 'Strong knee drive', low: ['Lift your knees higher', 'Drive each knee up towards hip height. That’s where sprint speed comes from.'], drillId: 'high-knees-drive',
    }),
    judge({
      id: 'f-arms', value: elbows, lo: 55, hi: 120, slack: 35, show: degrees, weight: 0.7, frame: top, joints: [J.lElbow, J.rElbow],
      good: 'Arms bent and driving', low: ['Bend your elbows', 'Keep them at about a right angle and swing from the shoulder: hip to cheek.'], high: ['Relax your arms', 'They’re folded very tight. Open them to about a right angle.'], drillId: 'high-knees-drive',
    }),
    judge({
      id: 'f-even-knees', value: gap, lo: -Infinity, hi: 10, slack: 18, show: degrees, weight: 0.8, frame: tops[lazy][0] ?? top, joints: [SIDES[lazy].knee],
      good: 'Both legs work evenly', high: [`Lift your ${lazy} knee more`, `Your ${lazy} leg${p.foot === 'both' ? '' : lazy === p.foot ? ', your stronger one,' : ', your weaker one,'} comes up less than the other.`], drillId: 'single-leg-reach',
    }),
  ];
  const notes: string[] = [];
  if (side)
    findings.push(
      judge({
        id: 'f-run-lean', value: lean, lo: -3, hi: 20, slack: 14, show: (v) => (v < 0 ? `${Math.round(-v)}° back` : `${Math.round(v)}° forward`), frame: top, joints: [J.lShoulder, J.rShoulder, J.lHip, J.rHip],
        good: 'Tall posture', low: ['Don’t lean back', 'Lean very slightly forward from your ankles, with your chest over your feet.'], high: ['Run taller', 'You’re bent at the waist. Lift your chest and look ahead.'], drillId: 'high-knees-drive',
      }),
    );
  else notes.push('To judge your posture, put the phone to your side next time.');
  return {
    reps: steps.length,
    findings,
    facts: [
      { label: 'Step rate', value: `${Math.round(rate)} a minute` },
      { label: 'Best knee lift', value: degrees(Math.max(lifts.left[top], lifts.right[top])) },
      { label: 'Left knee', value: tops.left.length ? degrees(high('left')) : '–' },
      { label: 'Right knee', value: tops.right.length ? degrees(high('right')) : '–' },
    ],
    notes,
    moments: [{ label: 'Highest knee', frame: top }, ...(tops.left[1] ? [{ label: 'Left step', frame: tops.left[1] }] : []), ...(tops.right[1] ? [{ label: 'Right step', frame: tops.right[1] }] : [])].sort((x, y) => x.frame - y.frame),
  };
}

function juggle(b: Body): Part {
  const { c } = b;
  const p = c.body;
  const leg = legLength(c.lengths);
  // A touch with the foot or thigh is a quick lift of that leg.
  const lifts = (s: Side) => {
    const h = b.range(0, c.n - 1).map((f) => b.at(f, SIDES[s].ankle)[1] - b.at(f, SIDES[other(s)].ankle)[1]);
    return peaks(h, 0.1 * leg, b.frames(280)).map((f) => ({ f, s, h: h[f] }));
  };
  const all = [...lifts('left'), ...lifts('right')].sort((x, y) => x.f - y.f);
  if (all.length < 3) return empty('I didn’t see enough touches. Juggle facing the phone, with your feet in the picture.');
  const count = (s: Side) => all.filter((x) => x.s === s).length;
  const stand = mean(all.map((x) => b.kneeBend(x.f, other(x.s))));
  const height = mean(all.map((x) => x.h)) / leg;
  const highest = all.reduce((m, x) => (x.h > m.h ? x : m));
  const lean = mean(all.map((x) => Math.abs(b.lean(x.f).left)));
  const hips = b.range(0, c.n - 1).map((f) => b.hipMid(f)[0]);
  const drift = Math.max(...hips) - Math.min(...hips);
  const typical = all[Math.floor(all.length / 2)];
  const weakSide: Side = p.foot === 'both' ? (count('left') < count('right') ? 'left' : 'right') : other(p.foot);
  const share = count(weakSide) / all.length;
  const S = SIDES[other(typical.s)];
  const findings = [
    judge({
      id: 'f-stand-knee', value: stand, lo: 10, hi: 45, slack: 16, show: degrees, weight: 1.2, frame: typical.f, joints: [S.hip, S.knee, S.ankle],
      good: 'Soft standing leg', low: ['Soften your standing knee', 'A slightly bent standing leg lets you adjust to a ball that isn’t perfect.'], high: ['Stand a little taller', 'You’re sinking into your standing leg. Stay springy.'], drillId: 'thigh-catch-juggle',
    }),
    judge({
      id: 'f-touch-height', value: height, lo: -Infinity, hi: 0.5, slack: 0.3, show: (v) => `${Math.round(v * 100)}% of leg height`, frame: highest.f, joints: [SIDES[highest.s].knee, SIDES[highest.s].ankle],
      good: 'Small, calm touches', high: ['Let the ball drop', `You reach up for it. Wait until it falls to ${lengthText(0.35 * leg, p)} or lower, then give it a small lift.`],
      why: `Worked out from your ${lengthText(leg, p)} legs.`, drillId: 'sock-juggle-ladder',
    }),
    judge({
      id: 'f-side-lean', value: lean, lo: -Infinity, hi: 11, slack: 12, show: degrees, frame: typical.f, joints: [J.lShoulder, J.rShoulder, J.lHip, J.rHip],
      good: 'Balanced upper body', high: ['Stay upright', 'You tip to the side as you touch the ball. Keep your head over your standing foot and your arms out.'], drillId: 'single-leg-reach',
    }),
    judge({
      id: 'f-weak-share', value: share * 100, lo: p.foot === 'both' ? 35 : 25, hi: Infinity, slack: 30, show: (v) => `${Math.round(v)}%`, weight: 0.9, frame: all.find((x) => x.s === weakSide)?.f ?? typical.f, joints: [SIDES[weakSide].ankle, SIDES[weakSide].toe],
      good: 'Both feet in use', low: [`Use your ${weakSide} foot more`, `It made ${count(weakSide)} of ${all.length} touches. Try one touch with it after every two with the other.`],
      why: p.foot === 'both' ? undefined : `You’re ${p.foot}-footed, so the goal for your ${weakSide} foot is a quarter of the touches, not half.`, drillId: 'tick-tocks',
    }),
    judge({
      id: 'f-drift', value: drift, lo: -Infinity, hi: 0.5 * (p.heightCm / 175), slack: 0.9, show: (v) => lengthText(v, p), weight: 0.8, frame: typical.f, joints: [J.lAnkle, J.rAnkle],
      good: 'You stay on the spot', high: ['Stay on the spot', 'You chase the ball around. Lift it straight up with a level foot and a locked ankle.'], drillId: 'sock-juggle-ladder',
    }),
  ];
  return {
    reps: all.length,
    findings,
    facts: [
      { label: 'Left foot', value: `${count('left')}` },
      { label: 'Right foot', value: `${count('right')}` },
      { label: 'Typical foot lift', value: lengthText(height * leg, p) },
      { label: 'Wandered', value: lengthText(drift, p) },
    ],
    notes: [],
    moments: all.slice(0, 5).map((x, i) => ({ label: `Touch ${i + 1}`, frame: x.f })),
  };
}

export function critique(c: Clip, ctx: Context): Report {
  const b = new Body(c);
  const part = { strike, juggle, jump, squat, run }[ctx.move](b, ctx);
  const legs = mean([J.lKnee, J.rKnee, J.lAnkle, J.rAnkle].map((j) => c.sure[j]));
  if (part.findings.length && legs < 0.7) part.notes.push('Your legs were hidden or out of the picture for part of this, so treat the numbers as rough.');
  if (part.findings.length && c.seenFps < 18) part.notes.push(`This device could only record ${c.seenFps} pictures a second, so quick moments may be missed.`);
  if ((c.missed ?? 0) > 0.1) part.notes.unshift(`${Math.round(c.missed! * 100)}% of the recording has no usable picture of you, so movement there is guessed and quick moments may be missing. Close other apps, use more light, stay in the picture and record again.`);
  const total = part.findings.reduce((s, f) => s + f.weight, 0);
  const score = total ? Math.round((100 * part.findings.reduce((s, f) => s + f.score * f.weight, 0)) / total) : 0;
  // Biggest gains first.
  const findings = [...part.findings].sort((x, y) => (1 - y.score) * y.weight - (1 - x.score) * x.weight);
  return { ...part, findings, score };
}
