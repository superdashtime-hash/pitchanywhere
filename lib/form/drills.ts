/** Critiques for the movements of camera checks, workouts, tests and challenges. The 3D form coach's own are in critique.ts. */
import { J, legLength, lengthText, speedText } from '@/lib/form/body';
import { add, cross, dot, halfway, size, take, times, unit, type Vec } from '@/lib/form/clip';
import { angle, best, BOTH, clamp, deg, degrees, empty, judge, level, mean, other, peaks, SIDES, type Body, type Context, type Finding, type Part, type Side } from '@/lib/form/measure';

const all = (b: Body) => b.range(0, b.c.n - 1);
const bend = (b: Body, f: number) => (b.kneeBend(f, 'left') + b.kneeBend(f, 'right')) / 2;
/** The player's own left during the whole recording, so moving sideways can be measured. */
function sideways(b: Body): Vec {
  const fwd = all(b).reduce<Vec>((s, f) => add(s, b.facing(f)), [0, 0, 0]);
  return cross([0, 1, 0], unit([fwd[0], 0, fwd[2]]));
}
const part = (reps: number, findings: (Finding | false)[], facts: Part['facts'], moments: Part['moments'], notes: string[] = []): Part => ({ reps, findings: findings.filter((x) => x !== false), facts, notes, moments });

/** Quick taps on the spot. */
export function quick(b: Body, ctx: Context): Part {
  const { c } = b;
  const leg = legLength(c.lengths);
  const lifts = (s: Side) => {
    const h = all(b).map((f) => b.at(f, SIDES[s].ankle)[1] - b.at(f, SIDES[other(s)].ankle)[1]);
    return peaks(h, 0.04 * leg, b.frames(170)).map((f) => ({ f, s, h: h[f] }));
  };
  const taps = [...lifts('left'), ...lifts('right')].sort((x, y) => x.f - y.f);
  if (taps.length < 8) return empty('I didn’t see enough foot taps. Face the phone with your feet in the picture.');
  const first = taps[0].f;
  const last = taps[taps.length - 1].f;
  const rate = (taps.length - 1) / (b.ms(last - first) / 1000);
  const aim = 3.2 * Math.sqrt(0.86 / leg) * level(c, ctx.experience) ** 0.4;
  const fs = b.range(first, last);
  // The foot that's down carries the player, so that knee counts.
  const standing = (f: number): Side => (b.at(f, J.lAnkle)[1] < b.at(f, J.rAnkle)[1] ? 'left' : 'right');
  const soft = mean(fs.map((f) => b.kneeBend(f, standing(f))));
  const stiff = fs.reduce((m, f) => (b.kneeBend(f, standing(f)) < b.kneeBend(m, standing(m)) ? f : m));
  const elbows = mean(fs.flatMap((f) => BOTH.map((s) => b.elbowBend(f, s))));
  const lean = mean(fs.map((f) => b.lean(f).forward));
  const typical = taps[Math.floor(taps.length / 2)];
  const high = (s: Side) => mean(taps.filter((x) => x.s === s).map((x) => x.h));
  const even = high('left') && high('right') ? Math.min(high('left'), high('right')) / Math.max(high('left'), high('right')) : 0;
  const lazy: Side = high('left') < high('right') ? 'left' : 'right';
  return part(
    taps.length,
    [
      judge({
        id: 'f-tempo', value: rate, lo: aim, hi: Infinity, slack: 2, show: (v) => `${v.toFixed(1)} taps a second`, weight: 1.2, frame: typical.f, joints: [J.lAnkle, J.rAnkle],
        good: 'Quick feet', low: ['Tap quicker', 'Smaller, lighter taps are faster than big ones. Barely lift your feet.'], drillId: 'toe-taps-sole-rolls',
      }),
      judge({
        id: 'f-soft-knees', value: soft, lo: 14, hi: 65, slack: 16, show: degrees, frame: stiff, joints: [SIDES[standing(stiff)].knee],
        good: 'Soft knees', low: ['Soften your knees', 'Your standing leg is nearly straight. Sit a little lower and stay on the balls of your feet.'], high: ['Stand a little taller', 'You sit so low that your feet can’t move quickly.'], drillId: 'invisible-ladder',
      }),
      judge({
        id: 'f-arms', value: elbows, lo: 45, hi: 125, slack: 35, show: degrees, weight: 0.7, frame: typical.f, joints: [J.lElbow, J.rElbow],
        good: 'Arms ready', low: ['Use your arms', 'They hang down. Bend your elbows and let them swing in time with your feet.'], high: ['Relax your arms', 'Open them to about a right angle.'], drillId: 'invisible-ladder',
      }),
      judge({
        id: 'f-posture', value: lean, lo: -4, hi: 28, slack: 18, show: (v) => (v < 0 ? `${Math.round(-v)}° back` : `${Math.round(v)}° forward`), weight: 0.8, frame: typical.f, joints: [J.lShoulder, J.rShoulder, J.lHip, J.rHip],
        good: 'Chest over your feet', low: ['Don’t lean back', 'Bring your chest over your feet so you can move off in any direction.'], high: ['Lift your chest', 'You bend over your feet. Look up while they work.'], drillId: 'invisible-ladder',
      }),
      judge({
        id: 'f-even-knees', value: even * 100, lo: 65, hi: Infinity, slack: 50, show: (v) => `${Math.round(v)}% even`, weight: 0.6, frame: taps.find((x) => x.s === lazy)?.f ?? typical.f, joints: [SIDES[lazy].ankle],
        good: 'Both feet work evenly', low: [`Lift your ${lazy} foot as much`, `Your ${lazy} foot comes up less than the other one.`], drillId: 'toe-taps-sole-rolls',
      }),
    ],
    [
      { label: 'Tempo', value: `${rate.toFixed(1)} taps a second` },
      { label: 'Typical foot lift', value: lengthText(mean(taps.map((x) => x.h)), c.body) },
    ],
    taps.slice(0, 4).map((x, i) => ({ label: `Tap ${i + 1}`, frame: x.f })),
  );
}

/** Leaps from one foot to the other. */
export function skater(b: Body, ctx: Context): Part {
  const { c } = b;
  const p = c.body;
  const leg = legLength(c.lengths);
  const left = sideways(b);
  const raw = all(b).map((f) => dot(b.hipMid(f), left));
  // Slow wandering isn't a hop, so each moment is compared with the seconds around it.
  const reach = b.frames(1500);
  const x = raw.map((v, f) => v - mean(raw.slice(Math.max(0, f - reach), f + reach + 1)));
  const ends = [...peaks(x, 0.12 * leg, b.frames(550)).map((f) => ({ f, s: 'left' as Side })), ...peaks(x.map((v) => -v), 0.12 * leg, b.frames(550)).map((f) => ({ f, s: 'right' as Side }))].sort((m, n) => m.f - n.f);
  const lands = ends.filter((e, i) => i > 0 && ends[i - 1].s !== e.s).map((e) => {
    const before = ends[ends.indexOf(e) - 1];
    const fs = b.range(e.f - b.frames(250), e.f + b.frames(350));
    // The foot nearer the floor took the landing.
    const s: Side = mean(fs.map((f) => b.footHeight(f, 'left') - b.footHeight(f, 'right'))) < 0 ? 'left' : 'right';
    const low = best(fs, (f) => b.kneeBend(f, s));
    const after = b.range(e.f, e.f + b.frames(400)).map((f) => raw[f]);
    return { ...e, s, low, bend: b.kneeBend(low, s), in: b.kneeIn(low, s), width: Math.abs(raw[e.f] - raw[before.f]), drift: Math.max(...after) - Math.min(...after) };
  });
  if (lands.length < 3) return empty('I didn’t see enough hops. Face the phone, about 3 m away, and leap from side to side.');
  const widest = lands.reduce((m, l) => (l.width > m.width ? l : m));
  const stiffest = lands.reduce((m, l) => (l.bend < m.bend ? l : m));
  const worst = lands.reduce((m, l) => (l.in > m.in ? l : m));
  const shaky = lands.reduce((m, l) => (l.drift > m.drift ? l : m));
  const width = mean(lands.map((l) => l.width));
  const front = b.view() < 50;
  const of = (s: Side) => lands.filter((l) => l.s === s);
  return part(
    lands.length,
    [
      judge({
        id: 'f-hop-land', value: mean(lands.map((l) => l.bend)), lo: 35, hi: 100, slack: 24, show: degrees, weight: 1.3, frame: stiffest.low, joints: [SIDES[stiffest.s].hip, SIDES[stiffest.s].knee],
        good: 'Soft landings', low: ['Land softer', 'Let your ankle, knee and hip bend together as you land, like a spring.'], high: ['Catch yourself sooner', 'You sink a long way before you stop. Push off again from a half squat.'], drillId: 'skater-hops',
      }),
      judge({
        id: 'f-hop-still', value: mean(lands.map((l) => l.drift)), lo: -Infinity, hi: 0.1 * (p.heightCm / 175), slack: 0.22, show: (v) => lengthText(v, p), frame: shaky.f, joints: [SIDES[shaky.s].ankle, SIDES[shaky.s].hip],
        good: 'Steady landings', high: ['Freeze each landing', 'You keep sliding after you land. Hold still for a moment before the next hop.'], drillId: 'single-leg-reach',
      }),
      judge({
        id: 'f-hop-width', value: width, lo: 0.6 * leg * level(c, ctx.experience), hi: Infinity, slack: 0.5 * leg, show: (v) => lengthText(v, p), weight: 0.8, frame: widest.f, joints: [J.lAnkle, J.rAnkle],
        good: 'Big hops', low: ['Leap wider', 'Push off harder from the outside leg and swing your arms across.'], why: `Worked out from your ${lengthText(leg, p)} legs.`, drillId: 'skater-hops',
      }),
      front &&
        judge({
          id: 'f-knees-in', value: worst.in, lo: -Infinity, hi: 9, slack: 11, show: (v) => (v < 0 ? `${Math.round(-v)}° outwards` : `${Math.round(v)}° inwards`), weight: 1.4, frame: worst.low, joints: [SIDES[worst.s].knee],
          good: 'Knees stay in line', high: [`Your ${worst.s} knee falls in`, 'Push that knee out over your little toes as you land. This protects your knee ligaments.'], drillId: 'skater-hops',
        }),
    ],
    [
      { label: 'Widest hop', value: lengthText(widest.width, p) },
      { label: 'Typical hop', value: lengthText(width, p) },
      { label: 'Left landings', value: of('left').length ? `${Math.round(mean(of('left').map((l) => l.bend)))}° bend` : '–' },
      { label: 'Right landings', value: of('right').length ? `${Math.round(mean(of('right').map((l) => l.bend)))}° bend` : '–' },
    ],
    lands.slice(0, 5).map((l, i) => ({ label: `Landing ${i + 1}`, frame: l.f })),
    front ? [] : ['To check whether your knees fall inwards, face the phone next time.'],
  );
}

/** Low and wide, shuffling. */
export function stance(b: Body): Part {
  const { c } = b;
  const p = c.body;
  const left = sideways(b);
  const fs = all(b).filter((f) => bend(b, f) > 18);
  if (fs.length < b.frames(1500)) return empty('I didn’t see a defending stance. Bend your knees and keep your feet wide, facing the phone.');
  const wide = (f: number) => Math.abs(dot(take(b.at(f, J.lAnkle), b.at(f, J.rAnkle)), left)) / c.lengths.shoulders;
  const depth = mean(fs.map((f) => bend(b, f)));
  const tallest = fs.reduce((m, f) => (bend(b, f) < bend(b, m) ? f : m));
  const base = mean(fs.map(wide));
  const narrow = fs.reduce((m, f) => (wide(f) < wide(m) ? f : m));
  const lean = mean(fs.map((f) => b.lean(f).forward));
  const x = all(b).map((f) => dot(b.hipMid(f), left));
  const mid = mean(x);
  const turns = peaks(x.map((v) => v - mid), 0.1, b.frames(700)).length + peaks(x.map((v) => mid - v), 0.1, b.frames(700)).length;
  return part(
    Math.max(0, turns - 1),
    [
      judge({
        id: 'f-stance-low', value: depth, lo: 38, hi: 85, slack: 24, show: degrees, weight: 1.3, frame: tallest, joints: [J.lKnee, J.rKnee, J.lHip, J.rHip],
        good: 'Low and ready', low: ['Get lower', 'Bend your knees until your thighs start to work. Tall defenders get beaten by the first touch.'], high: ['Come up a little', 'From this deep you can’t push off quickly. Stay in a quarter squat.'], drillId: 'shadow-defending',
      }),
      judge({
        id: 'f-stance-wide', value: base, lo: 1.15, hi: 2.4, slack: 0.6, show: (v) => `${v.toFixed(1)}× your shoulders`, frame: narrow, joints: [J.lAnkle, J.rAnkle],
        good: 'Good width', low: ['Widen your feet', 'Keep them a bit wider than your shoulders, also while you shuffle.'], high: ['Bring your feet in', 'They’re so wide that you can’t step quickly.'], why: 'Compared with your own shoulder width.', drillId: 'shadow-defending',
      }),
      judge({
        id: 'f-posture', value: lean, lo: -3, hi: 42, slack: 20, show: (v) => degrees(Math.abs(v)), frame: best(fs, (f) => b.lean(f).forward), joints: [J.lShoulder, J.rShoulder, J.lHip, J.rHip],
        good: 'Chest up', low: ['Lean forward a little', 'Your weight is on your heels. Bring your chest over your toes.'], high: ['Lift your chest', 'Bend your knees instead of your back, and keep your eyes up.'], drillId: 'shadow-defending',
      }),
    ],
    [
      { label: 'Typical knee bend', value: degrees(depth) },
      { label: 'Time in your stance', value: `${Math.round((100 * fs.length) / c.n)}%` },
      { label: 'Ground covered', value: lengthText(Math.max(...x) - Math.min(...x), p) },
    ],
    [{ label: 'Lowest', frame: best(fs, (f) => bend(b, f)) }, { label: 'Tallest', frame: tallest }, { label: 'Narrowest', frame: narrow }].sort((m, n) => m.frame - n.frame),
  );
}

/** Standing on one leg. */
export function balance(b: Body): Part {
  const { c } = b;
  const p = c.body;
  const leg = legLength(c.lengths);
  const up = (f: number): Side | null => {
    const d = b.at(f, J.lAnkle)[1] - b.at(f, J.rAnkle)[1];
    return Math.abs(d) < 0.1 * leg ? null : d > 0 ? 'left' : 'right';
  };
  const holds: { s: Side; from: number; to: number }[] = [];
  for (const f of all(b)) {
    const u = up(f);
    const last = holds[holds.length - 1];
    if (!u) continue;
    if (last && last.s === other(u) && f - last.to <= b.frames(250)) last.to = f;
    else holds.push({ s: other(u), from: f, to: f });
  }
  const long = holds.filter((h) => b.ms(h.to - h.from) >= 1500);
  if (!long.length) return empty('I didn’t see you hold on one leg. Face the phone, lift one foot and keep it up.');
  const main = long.reduce((m, h) => (h.to - h.from > m.to - m.from ? h : m));
  // Getting there and coming down are not part of the balance.
  const fs = b.range(main.from + b.frames(300), main.to - b.frames(300));
  const s = main.s;
  const free = other(s);
  /** Positive when the hip of the lifted leg hangs lower. */
  const drop = (f: number) => deg(Math.asin(clamp((b.at(f, SIDES[s].hip)[1] - b.at(f, SIDES[free].hip)[1]) / c.lengths.hips, -1, 1)));
  const tilt = mean(fs.map(drop));
  const off = fs.map((f) => take(b.chest(f), b.at(f, SIDES[s].ankle)));
  const centre = times(off.reduce<Vec>((m, v) => add(m, v), [0, 0, 0]), 1 / Math.max(1, off.length));
  const away = off.map((v) => Math.hypot(v[0] - centre[0], v[2] - centre[2]));
  const sway = Math.sqrt(mean(away.map((v) => v * v)));
  const lean = mean(fs.map((f) => Math.abs(b.lean(f).left)));
  const knee = mean(fs.map((f) => b.kneeBend(f, s)));
  const wild = fs[away.indexOf(Math.max(...away))] ?? main.from;
  return part(
    long.length,
    [
      judge({
        id: 'f-sway', value: sway, lo: -Infinity, hi: 0.03 * (p.heightCm / 175), slack: 0.06, show: (v) => lengthText(v, p), weight: 1.3, frame: wild, joints: [J.lShoulder, J.rShoulder, SIDES[s].ankle],
        good: 'Very steady', high: ['Sway less', 'Fix your eyes on a point at head height and grip the floor with your toes.'], why: 'How far your chest moves around over your standing foot.', drillId: 'single-leg-reach',
      }),
      judge({
        id: 'f-hips-level', value: tilt, lo: -14, hi: 7, slack: 10, show: (v) => (v < 0 ? `${Math.round(-v)}° up` : `${Math.round(v)}° down`), weight: 1.2, frame: best(fs, drop), joints: [J.lHip, J.rHip],
        good: 'Hips stay level', high: [`Keep your ${free} hip up`, `It drops while you stand on your ${s} leg. Squeeze the muscles at the side of your ${s} hip.`], low: ['Level your hips', 'You hitch the lifted side up. Let it come down until both hips are level.'], drillId: 'single-leg-reach',
      }),
      judge({
        id: 'f-side-lean', value: lean, lo: -Infinity, hi: 9, slack: 11, show: degrees, frame: best(fs, (f) => Math.abs(b.lean(f).left)), joints: [J.lShoulder, J.rShoulder, J.lHip, J.rHip],
        good: 'Upright body', high: ['Stand up straight', 'You tip sideways to stay up. Keep your chest over your standing foot.'], drillId: 'single-leg-reach',
      }),
      judge({
        id: 'f-stand-knee', value: knee, lo: 4, hi: 45, slack: 12, show: degrees, weight: 0.6, frame: fs[Math.floor(fs.length / 2)] ?? main.from, joints: [SIDES[s].knee],
        good: 'Soft standing knee', low: ['Unlock your knee', 'A tiny bend lets your leg muscles do the balancing.'], high: ['Stand taller', 'You sink into your standing leg.'], drillId: 'single-leg-reach',
      }),
    ],
    [
      { label: 'Longest hold', value: `${(b.ms(main.to - main.from) / 1000).toFixed(1)} s on your ${s} leg` },
      ...BOTH.map((x) => ({ label: `${x === 'left' ? 'Left' : 'Right'} leg in total`, value: `${(long.filter((h) => h.s === x).reduce((n, h) => n + b.ms(h.to - h.from), 0) / 1000).toFixed(1)} s` })),
    ],
    [...long.slice(0, 4).map((h, i) => ({ label: `Hold ${i + 1}`, frame: h.from })), { label: 'Most sway', frame: wild }].sort((m, n) => m.frame - n.frame),
  );
}

/** Forearm or straight-arm plank, seen from the side. */
export function plank(b: Body): Part {
  const feet = (f: number) => halfway(b.at(f, J.lAnkle), b.at(f, J.rAnkle));
  const line = (f: number) => take(b.chest(f), feet(f));
  const flat = all(b).filter((f) => deg(Math.asin(clamp(Math.abs(line(f)[1]) / Math.max(0.1, size(line(f))), 0, 1))) < 42);
  if (flat.length < b.frames(1500)) return empty('I didn’t see a plank. Put the phone low and to your side, with your head and feet in the picture.');
  /** How far the body bends at the hips: up is positive, sagging negative. */
  const hip = (f: number) => {
    const bent = 180 - angle(take(b.chest(f), b.hipMid(f)), take(feet(f), b.hipMid(f)));
    const v = line(f);
    const on = add(feet(f), times(v, clamp(dot(take(b.hipMid(f), feet(f)), v) / dot(v, v), 0, 1)));
    return b.hipMid(f)[1] >= on[1] ? bent : -bent;
  };
  const bent = mean(flat.map(hip));
  const worst = best(flat, (f) => Math.abs(hip(f)));
  const head = mean(flat.map((f) => angle(take(b.at(f, J.head), b.chest(f)), take(b.chest(f), b.hipMid(f)))));
  const middle = mean(flat.map((f) => b.hipMid(f)[1]));
  const sway = Math.sqrt(mean(flat.map((f) => (b.hipMid(f)[1] - middle) ** 2)));
  return part(
    1,
    [
      judge({
        id: 'f-body-line', value: bent, lo: -10, hi: 16, slack: 16, show: (v) => (Math.abs(v) < 1 ? 'straight' : v < 0 ? `${Math.round(-v)}° sagging` : `${Math.round(v)}° up`), weight: 1.6, frame: worst, joints: [J.lShoulder, J.rShoulder, J.lHip, J.rHip, J.lAnkle, J.rAnkle],
        good: 'One straight line', low: ['Lift your hips', 'They sag towards the floor. Squeeze your stomach and the back of your legs.'], high: ['Lower your hips', 'They point up. Bring them down until shoulders, hips and ankles make one line.'], drillId: 'plank-shoulder-taps',
      }),
      judge({
        id: 'f-head-line', value: head, lo: -Infinity, hi: 38, slack: 30, show: degrees, weight: 0.7, frame: best(flat, (f) => angle(take(b.at(f, J.head), b.chest(f)), take(b.chest(f), b.hipMid(f)))), joints: [J.head],
        good: 'Head in line', high: ['Keep your head in line', 'Look at the floor just in front of your hands, with a long neck.'], drillId: 'plank-shoulder-taps',
      }),
      judge({
        id: 'f-sway', value: sway, lo: -Infinity, hi: 0.03, slack: 0.06, show: (v) => lengthText(v, b.c.body), weight: 0.8, frame: worst, joints: [J.lHip, J.rHip],
        good: 'Still hips', high: ['Keep your hips still', 'They rise and fall while you hold. Breathe calmly and brace.'], drillId: 'plank-shoulder-taps',
      }),
    ],
    [{ label: 'Time held', value: `${(b.ms(flat.length) / 1000).toFixed(1)} s` }],
    [{ label: 'Start', frame: flat[0] }, { label: 'Furthest from straight', frame: worst }],
  );
}

/** Any other drill: how the player carries themselves, without judging the drill itself. */
export function free(b: Body): Part {
  const { c } = b;
  const p = c.body;
  const fs = all(b);
  const pace = (f: number) => Math.hypot(b.velocity(f, J.lHip)[0], b.velocity(f, J.lHip)[2]);
  const foot = (s: Side) => {
    const v = fs.map((f) => b.speed(f, SIDES[s].ankle)).sort((x, y) => x - y);
    return v[Math.floor(0.97 * (v.length - 1))];
  };
  const fastest = Math.max(foot('left'), foot('right'));
  const steps = BOTH.flatMap((s) => peaks(fs.map((f) => b.at(f, SIDES[s].ankle)[1] - b.at(f, SIDES[other(s)].ankle)[1]), 0.05, b.frames(200))).length;
  // Shaky measurements look like slow feet, so a drill needs steps or real speed.
  if (steps < 3 && fastest < 1.2) return empty('I didn’t see much movement. Keep your head and feet in the picture while you do the drill.');
  const standing = (f: number): Side => (b.footHeight(f, 'left') < b.footHeight(f, 'right') ? 'left' : 'right');
  const knees = mean(fs.map((f) => b.kneeBend(f, standing(f))));
  const stiff = fs.reduce((m, f) => (b.kneeBend(f, standing(f)) < b.kneeBend(m, standing(m)) ? f : m));
  const lean = mean(fs.map((f) => b.lean(f).forward));
  const tip = mean(fs.map((f) => Math.abs(b.lean(f).left)));
  const quickest = best(fs, (f) => Math.max(b.speed(f, J.lAnkle), b.speed(f, J.rAnkle)));
  return part(
    steps,
    [
      judge({
        id: 'f-soft-knees', value: knees, lo: 12, hi: 80, slack: 15, show: degrees, weight: 1.1, frame: stiff, joints: [SIDES[standing(stiff)].knee],
        good: 'Soft knees', low: ['Soften your knees', 'You stand on nearly straight legs. Bend them a little so you can react to the ball.'], high: ['Stand a little taller', 'You stay very low the whole time, which slows your feet.'], drillId: 'invisible-ladder',
      }),
      judge({
        id: 'f-posture', value: lean, lo: -5, hi: 34, slack: 20, show: (v) => (v < 0 ? `${Math.round(-v)}° back` : `${Math.round(v)}° forward`), frame: best(fs, (f) => Math.abs(b.lean(f).forward - 10)), joints: [J.lShoulder, J.rShoulder, J.lHip, J.rHip],
        good: 'Good posture', low: ['Don’t lean back', 'Bring your chest over your feet, especially as you touch the ball.'], high: ['Lift your chest', 'You bend over a lot. Bend your knees instead, and look up between touches.'], drillId: 'invisible-ladder',
      }),
      judge({
        id: 'f-side-lean', value: tip, lo: -Infinity, hi: 13, slack: 13, show: degrees, weight: 0.8, frame: best(fs, (f) => Math.abs(b.lean(f).left)), joints: [J.lShoulder, J.rShoulder, J.lHip, J.rHip],
        good: 'Balanced upper body', high: ['Keep your body steady', 'Your upper body tips from side to side. Use your arms for balance.'], drillId: 'single-leg-reach',
      }),
    ],
    [
      { label: 'Fastest left foot', value: speedText(foot('left'), p) },
      { label: 'Fastest right foot', value: speedText(foot('right'), p) },
      { label: 'Ground covered', value: lengthText(fs.reduce((n, f) => n + (pace(f) > 0.25 ? pace(f) / c.fps : 0), 0), p) },
      { label: 'Typical knee bend', value: degrees(knees) },
    ],
    [{ label: 'Fastest foot', frame: quickest }, { label: 'Straightest leg', frame: stiff }].sort((x, y) => x.frame - y.frame),
    ['This drill has no 3D goals of its own, so this is how you carry yourself in general.'],
  );
}
