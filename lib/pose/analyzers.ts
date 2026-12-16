import { BallAnalyzer, type BallLive } from '@/lib/ball/analyzer';
import type { BallStats } from '@/lib/ball/touches';
import type { BallFix } from '@/lib/ball/tracker';
import { angle3, bodyVisible, dist2, L, mid, visibleSide, Window, type Landmark, type PoseFrame } from '@/lib/pose/geometry';
import type { TrackKind } from '@/lib/pose/workout';

export interface LiveCue {
  id: string;
  text: string;
  kind: 'fix' | 'tip' | 'good';
}

export interface FrameResult {
  tracking: boolean;
  reps: number;
  cue: LiveCue | null;
  /** Whether the current frame/rep has good form (drives skeleton colour). */
  good: boolean;
  /** Small live stats, e.g. { "Taps/sec": "3.1" }. */
  stats: Record<string, string>;
  /** True on the frame a rep was counted. */
  repEvent: boolean;
  /** Length of the current hold (balance, plank); 0 when not holding. */
  holdMs?: number;
  /** Only when following the ball. */
  ball?: BallLive;
}

/** Where the ball is in this frame (null = not seen), with the camera's own clock in ms. */
export interface BallInput {
  t: number;
  fix: BallFix | null;
}

export interface AnalyzerSummary {
  reps: number;
  /** 0..100 */
  score: number;
  trackedMs: number;
  issues: { id: string; count: number }[];
  /** Longest hold (balance, plank). */
  bestHoldMs?: number;
  /** Only when following the ball. */
  ball?: BallStats;
}

export interface Analyzer {
  update(frame: PoseFrame | null, tMs: number, ball?: BallInput): FrameResult;
  summary(): AnalyzerSummary;
}

/** Live cue text for each form issue (short enough to read mid-exercise). */
export const CUE_TEXT: Record<string, string> = {
  'out-of-frame': 'Step back so your whole body (head to feet) is in view',
  'stiff-knees': 'Soften your knees and stay on the balls of your feet',
  'slow-tempo': 'Faster! Quick, light taps',
  'still-arms': 'Pump your arms like you’re sprinting',
  'knee-cave': 'Landing knee is caving in. Push it out over your toes',
  'wobbly-landing': 'Stick the landing: freeze for one second',
  'stiff-landing': 'Bend your landing knee to absorb the hop',
  'small-hops': 'Hop further side to side',
  'too-high': 'Get lower: bend your knees more',
  'too-low': 'Not so deep. Stay springy',
  'narrow-stance': 'Widen your feet: about shoulder width plus',
  'too-wide': 'Bring your feet in a little',
  'chest-down': 'Chest up, eyes forward',
  'hip-drop': 'Keep your hips level',
  'sway': 'Steady: fix your eyes on one point',
  'keep-moving': 'Keep moving until the timer ends',
  'low-knees': 'Knees higher: up to your hips',
  'knees-in': 'Knees out over your toes when you land',
  'loud-landing': 'Bend your knees as you land',
  'squat-deeper': 'Go a little lower on each one',
  'hips-low': 'Hips up: make a straight line',
  'hips-high': 'Hips down: make a straight line',
  'get-set': 'Side-on to the camera, body straight',
  'lift-foot': 'Lift one foot off the floor to start the hold',
};

/** Cues that help rather than correct. */
const TIPS = ['lift-foot', 'small-hops', 'get-set'];

/** Counts each issue once per episode (must persist 400 ms; resets after 600 ms clear). */
class IssueTracker {
  private onSince = new Map<string, number>();
  private offSince = new Map<string, number>();
  private counted = new Set<string>();
  readonly counts = new Map<string, number>();

  /** Returns the highest-priority issue that has persisted long enough to show. */
  report(active: string[], t: number, countable = true): string | null {
    const all = new Set([...this.onSince.keys(), ...active]);
    for (const id of all) {
      if (active.includes(id)) {
        this.offSince.delete(id);
        if (!this.onSince.has(id)) this.onSince.set(id, t);
        if (countable && t - this.onSince.get(id)! >= 400 && !this.counted.has(id)) {
          this.counted.add(id);
          this.counts.set(id, (this.counts.get(id) ?? 0) + 1);
        }
      } else if (this.onSince.has(id)) {
        if (!this.offSince.has(id)) this.offSince.set(id, t);
        if (t - this.offSince.get(id)! > 600) {
          this.onSince.delete(id);
          this.offSince.delete(id);
          this.counted.delete(id);
        }
      }
    }
    for (const id of active) if (t - (this.onSince.get(id) ?? t) >= 400) return id;
    return null;
  }

  /** Count a one-off (event-based) issue. */
  add(id: string) {
    this.counts.set(id, (this.counts.get(id) ?? 0) + 1);
  }

  list() {
    return [...this.counts.entries()].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count);
  }
}

/** Whether enough of the body is in the picture for this kind of exercise. */
export const canSee = (kind: TrackKind, image: Landmark[] | undefined) => (kind === 'plank' ? visibleSide(image) !== null : bodyVisible(image));

/** Shared plumbing (landmarks arrive already cleaned by PoseStabilizer): visibility, timing, good-time accounting. */
abstract class BaseAnalyzer implements Analyzer {
  protected img?: Landmark[];
  protected wld?: Landmark[];
  protected reps = 0;
  protected issues = new IssueTracker();
  protected trackedMs = 0;
  protected goodMs = 0;
  protected lastT?: number;
  private lostSince?: number;

  constructor(protected aspect = 1) {}

  update(frame: PoseFrame | null, t: number): FrameResult {
    const dt = this.lastT === undefined ? 0 : Math.min(200, t - this.lastT);
    this.lastT = t;
    const ok = this.sees(frame?.image);
    if (!ok) {
      this.lostSince ??= t;
      const showCue = t - this.lostSince > 500;
      return { tracking: false, reps: this.reps, cue: showCue ? { id: 'out-of-frame', text: CUE_TEXT['out-of-frame'], kind: 'tip' } : null, good: false, stats: {}, repEvent: false };
    }
    this.lostSince = undefined;
    this.img = frame!.image;
    this.wld = frame!.world;
    this.trackedMs += dt;
    const r = this.step(t, dt);
    if (r.countGood ?? true) {
      if (r.good) this.goodMs += dt;
    }
    const cueId = r.cueId;
    return {
      tracking: true,
      reps: this.reps,
      cue: cueId ? { id: cueId, text: CUE_TEXT[cueId] ?? cueId, kind: TIPS.includes(cueId) ? 'tip' : 'fix' } : r.good && r.praise ? { id: 'good', text: r.praise, kind: 'good' } : null,
      good: r.good,
      stats: r.stats ?? {},
      repEvent: !!r.repEvent,
      holdMs: r.holdMs,
    };
  }

  protected sees(image: Landmark[] | undefined): boolean {
    return bodyVisible(image);
  }

  protected abstract step(t: number, dt: number): { good: boolean; cueId?: string | null; stats?: Record<string, string>; repEvent?: boolean; praise?: string; countGood?: boolean; holdMs?: number };

  protected scoreValue(): number {
    return this.trackedMs > 0 ? Math.round((this.goodMs / this.trackedMs) * 100) : 0;
  }

  summary(): AnalyzerSummary {
    return { reps: this.reps, score: this.scoreValue(), trackedMs: Math.round(this.trackedMs), issues: this.issues.list() };
  }

  // ── measurement helpers ──
  protected p(i: number) {
    return this.img![i];
  }
  protected shoulderW() {
    return Math.max(0.02, dist2(this.p(L.lShoulder), this.p(L.rShoulder), this.aspect));
  }
  protected hipMid() {
    return mid(this.p(L.lHip), this.p(L.rHip));
  }
  protected shin() {
    return (dist2(this.p(L.lKnee), this.p(L.lAnkle), this.aspect) + dist2(this.p(L.rKnee), this.p(L.rAnkle), this.aspect)) / 2;
  }
  /** Knee flexion angle (180 = straight). Uses 3D world landmarks when available. */
  protected kneeAngle(side: 'l' | 'r') {
    const src = this.wld ?? this.img!;
    return side === 'l' ? angle3(src[L.lHip], src[L.lKnee], src[L.lAnkle]) : angle3(src[L.rHip], src[L.rKnee], src[L.rAnkle]);
  }
}

// ───────────────────────── Quick feet (toe taps / ladder) ─────────────────────────

class QuickFeetAnalyzer extends BaseAnalyzer {
  private floorL = new Window(1500);
  private floorR = new Window(1500);
  private foot = { l: { up: false, peak: 0, valley: 0 }, r: { up: false, peak: 0, valley: 0 } };
  private taps: number[] = [];
  private wrist = new Window(1200);
  private startT?: number;

  protected step(t: number) {
    this.startT ??= t;
    const yl = this.p(L.lAnkle).y;
    const yr = this.p(L.rAnkle).y;
    this.floorL.push(t, yl);
    this.floorR.push(t, yr);
    const floor = Math.max(this.floorL.max(), this.floorR.max());
    const thr = 0.22 * this.shin();
    let repEvent = false;
    for (const [side, y] of [['l', yl], ['r', yr]] as const) {
      const lift = floor - y;
      const f = this.foot[side];
      f.valley = Math.min(f.valley, lift);
      f.peak = Math.max(f.peak, lift);
      if (!f.up && lift > thr && lift > f.valley + 0.6 * thr) {
        f.up = true;
        f.peak = lift;
        this.reps++;
        this.taps.push(t);
        repEvent = true;
      } else if (f.up && lift < Math.max(thr * 0.4, f.peak * 0.5)) {
        // Half way down is enough: at full speed a foot may never look flat on the floor.
        f.up = false;
        f.valley = lift;
      }
    }
    while (this.taps.length && t - this.taps[0] > 5000) this.taps.shift();
    const elapsed = t - this.startT;
    const cadence = this.taps.length / Math.min(5, Math.max(1, elapsed / 1000));

    this.wrist.push(t, (this.p(L.lWrist).y - this.p(L.rWrist).y) / this.shoulderW());
    const knee = (this.kneeAngle('l') + this.kneeAngle('r')) / 2;
    const active: string[] = [];
    if (knee > 168) active.push('stiff-knees');
    if (elapsed > 5000 && cadence < 1.5) active.push('slow-tempo');
    if (elapsed > 3000 && this.wrist.size > 10 && this.wrist.std() < 0.08) active.push('still-arms');
    const cueId = this.issues.report(active, t);
    return { good: active.length === 0, cueId, repEvent, stats: { 'Taps/sec': cadence.toFixed(1) }, praise: 'Great rhythm, keep it light' };
  }
}

// ───────────────────────── Skater hops ─────────────────────────

class SkaterHopsAnalyzer extends BaseAnalyzer {
  private hipX = new Window(4000);
  private side: 'L' | 'R' | null = null;
  private landing?: { t: number; leg: 'l' | 'r'; xs: Window; minKnee: number; maxValgus: number };
  private landings = 0;
  private goodLandings = 0;
  private flash?: { id: string; until: number };
  private lastGood = false;

  protected step(t: number) {
    const sw = this.shoulderW();
    const hx = this.hipMid().x * this.aspect;
    this.hipX.push(t, hx);
    const center = (this.hipX.max() + this.hipX.min()) / 2;
    const range = this.hipX.max() - this.hipX.min();
    let repEvent = false;

    const side = hx < center - 0.25 * sw ? 'L' : hx > center + 0.25 * sw ? 'R' : null;
    if (side && range > 0.8 * sw && side !== this.side) {
      if (this.side !== null) {
        this.reps++;
        repEvent = true;
        // Standing leg = the lower ankle.
        const leg = this.p(L.lAnkle).y > this.p(L.rAnkle).y ? 'l' : 'r';
        this.finishLanding();
        this.landing = { t, leg, xs: new Window(800), minKnee: 180, maxValgus: 0 };
      }
      this.side = side;
    }

    if (this.landing) {
      const lg = this.landing;
      const hip = this.p(lg.leg === 'l' ? L.lHip : L.rHip);
      const knee = this.p(lg.leg === 'l' ? L.lKnee : L.rKnee);
      const ankle = this.p(lg.leg === 'l' ? L.lAnkle : L.rAnkle);
      // Knee offset from the hip→ankle line, positive = toward the body's midline.
      const f = (knee.y - hip.y) / Math.max(1e-6, ankle.y - hip.y);
      const lineX = hip.x + (ankle.x - hip.x) * f;
      const midX = this.hipMid().x;
      const inward = Math.sign(midX - lineX) * (knee.x - lineX) * this.aspect;
      const hipW = Math.max(0.02, dist2(this.p(L.lHip), this.p(L.rHip), this.aspect));
      lg.maxValgus = Math.max(lg.maxValgus, inward / hipW);
      lg.minKnee = Math.min(lg.minKnee, this.kneeAngle(lg.leg));
      if (t - lg.t > 250) lg.xs.push(t, hx / sw);
      if (t - lg.t > 800) this.finishLanding();
    }

    const showFlash = this.flash && t < this.flash.until ? this.flash.id : null;
    const cueId = showFlash ?? (this.reps === 0 && t > 4000 && range < 0.8 * sw ? 'small-hops' : null);
    return { good: this.lastGood, cueId, repEvent, stats: { Landings: `${this.goodLandings}/${this.landings} clean` }, praise: 'Clean landing!', countGood: false };
  }

  private finishLanding() {
    const lg = this.landing;
    if (!lg || !this.lastT) return;
    this.landing = undefined;
    this.landings++;
    const problems: string[] = [];
    if (lg.maxValgus > 0.35) problems.push('knee-cave');
    if (lg.xs.size > 3 && lg.xs.std() > 0.12) problems.push('wobbly-landing');
    if (lg.minKnee > 165) problems.push('stiff-landing');
    problems.forEach((p) => this.issues.add(p));
    this.lastGood = problems.length === 0;
    if (this.lastGood) this.goodLandings++;
    this.flash = problems.length ? { id: problems[0], until: this.lastT + 1500 } : undefined;
  }

  protected scoreValue() {
    return this.landings ? Math.round((this.goodLandings / this.landings) * 100) : 0;
  }
}

// ───────────────────────── Defensive stance / jockey ─────────────────────────

class DefensiveStanceAnalyzer extends BaseAnalyzer {
  private torsoMax = 0;
  private lastExtremeX?: number;
  private dir = 0;

  protected step(t: number) {
    const sw = this.shoulderW();
    const knee = (this.kneeAngle('l') + this.kneeAngle('r')) / 2;
    const width = Math.abs(this.p(L.lAnkle).x - this.p(L.rAnkle).x) * this.aspect / sw;
    const torso = dist2(mid(this.p(L.lShoulder), this.p(L.rShoulder)), this.hipMid(), this.aspect);
    this.torsoMax = Math.max(this.torsoMax * 0.9995, torso);

    // Shuffle reps: a direction reversal after travelling ≥ 0.35 shoulder widths.
    const hx = (this.hipMid().x * this.aspect) / sw;
    let repEvent = false;
    if (this.lastExtremeX === undefined) this.lastExtremeX = hx;
    if (this.dir === 0) {
      if (Math.abs(hx - this.lastExtremeX) > 0.35) {
        this.dir = Math.sign(hx - this.lastExtremeX);
        this.lastExtremeX = hx;
      }
    } else if ((hx - this.lastExtremeX) * this.dir > 0) {
      this.lastExtremeX = hx;
    } else if ((this.lastExtremeX - hx) * this.dir > 0.35) {
      this.reps++;
      repEvent = true;
      this.dir = -this.dir;
      this.lastExtremeX = hx;
    }

    const active: string[] = [];
    if (knee > 155) active.push('too-high');
    else if (knee < 85) active.push('too-low');
    if (width < 1.2) active.push('narrow-stance');
    else if (width > 2.6) active.push('too-wide');
    if (this.torsoMax > 0 && torso / this.torsoMax < 0.72) active.push('chest-down');
    const cueId = this.issues.report(active, t);
    return { good: active.length === 0, cueId, repEvent, stats: { Knees: `${Math.round(knee)}°`, Stance: `${width.toFixed(1)}× shoulders` }, praise: 'Great defensive stance' };
  }
}

// ───────────────────────── Single-leg balance ─────────────────────────

class BalanceAnalyzer extends BaseAnalyzer {
  private holdStart?: number;
  private holdRepsCounted = 0;
  private hipX = new Window(1000);
  private liftedMs = 0;
  private liftedGoodMs = 0;
  private downSince?: number;
  private best = 0;

  protected step(t: number, dt: number) {
    const sw = this.shoulderW();
    const shin = this.shin();
    const yl = this.p(L.lAnkle).y;
    const yr = this.p(L.rAnkle).y;
    const lifted = Math.abs(yl - yr) > 0.35 * shin;
    let repEvent = false;
    const active: string[] = [];

    if (lifted) {
      this.downSince = undefined;
      this.holdStart ??= t;
      const held = t - this.holdStart;
      this.best = Math.max(this.best, held);
      const due = Math.floor(held / 3000);
      if (due > this.holdRepsCounted) {
        this.reps += due - this.holdRepsCounted;
        this.holdRepsCounted = due;
        repEvent = true;
      }
      this.hipX.push(t, (this.hipMid().x * this.aspect) / sw);
      const hipW = Math.max(0.02, dist2(this.p(L.lHip), this.p(L.rHip), this.aspect));
      if (Math.abs(this.p(L.lHip).y - this.p(L.rHip).y) / hipW > 0.25) active.push('hip-drop');
      if (this.hipX.size > 8 && this.hipX.std() > 0.06) active.push('sway');
      this.liftedMs += dt;
      if (!active.length) this.liftedGoodMs += dt;
    } else {
      this.downSince ??= t;
      // A foot that looks down for a few frames is usually tracking noise, not a touch-down.
      if (t - this.downSince > 200) {
        this.holdStart = undefined;
        this.holdRepsCounted = 0;
        this.hipX.clear();
      }
    }
    const waiting = !lifted && t - (this.downSince ?? t) > 2000;
    const cueId = this.issues.report(active, t) ?? (waiting ? 'lift-foot' : null);
    const held = this.holdStart !== undefined ? (t - this.holdStart) / 1000 : 0;
    return {
      good: lifted && active.length === 0,
      cueId,
      repEvent,
      stats: { Hold: `${held.toFixed(1)}s`, Best: `${(this.best / 1000).toFixed(1)}s` },
      praise: 'Rock solid, keep breathing',
      countGood: false,
      holdMs: this.holdStart === undefined ? 0 : t - this.holdStart,
    };
  }

  summary() {
    return { ...super.summary(), bestHoldMs: Math.round(this.best) };
  }

  protected scoreValue() {
    return this.liftedMs ? Math.round((this.liftedGoodMs / this.liftedMs) * 100) : 0;
  }
}

// ───────────────────────── Squats and lunges ─────────────────────────

class SquatAnalyzer extends BaseAnalyzer {
  private down = false;
  private lowest = 180;
  private shallow = 0;
  private flashUntil = 0;

  protected step(t: number) {
    const knee = (this.kneeAngle('l') + this.kneeAngle('r')) / 2;
    let repEvent = false;
    this.lowest = Math.min(this.lowest, knee);
    if (knee < 120) this.down = true;
    if (knee > 150) {
      if (this.down) {
        this.reps++;
        repEvent = true;
      } else if (this.lowest < 138) {
        this.shallow++;
        this.issues.add('squat-deeper');
        this.flashUntil = t + 1500;
      }
      this.down = false;
      this.lowest = 180;
    }
    const shallow = t < this.flashUntil;
    return { good: !shallow, cueId: shallow ? 'squat-deeper' : null, repEvent, stats: { Knees: `${Math.round(knee)}°` }, praise: 'Strong, keep your chest up' };
  }

  protected scoreValue() {
    const all = this.reps + this.shallow;
    return all ? Math.round((this.reps / all) * 100) : 0;
  }
}

// ───────────────────────── High knees ─────────────────────────

class HighKneesAnalyzer extends BaseAnalyzer {
  private thigh = new Window(4000);
  private leg = { l: { up: false, top: 1 }, r: { up: false, top: 1 } };
  private lifts: number[] = [];
  private low = 0;
  private flashUntil = 0;
  private startT?: number;

  protected step(t: number) {
    this.startT ??= t;
    const drop = { l: this.p(L.lKnee).y - this.p(L.lHip).y, r: this.p(L.rKnee).y - this.p(L.rHip).y };
    this.thigh.push(t, Math.max(drop.l, drop.r));
    const thigh = Math.max(0.02, this.thigh.max());
    let repEvent = false;
    for (const side of ['l', 'r'] as const) {
      const leg = this.leg[side];
      // 1 = thigh hanging straight down, 0 = knee level with the hip.
      const height = drop[side] / thigh;
      if (height < 0.65) {
        if (!leg.up) leg.top = 1;
        leg.up = true;
        leg.top = Math.min(leg.top, height);
      } else if (leg.up && height > 0.78) {
        leg.up = false;
        this.reps++;
        repEvent = true;
        this.lifts.push(t);
        if (leg.top > 0.35) {
          this.low++;
          this.issues.add('low-knees');
          this.flashUntil = t + 1200;
        }
      }
    }
    while (this.lifts.length && t - this.lifts[0] > 5000) this.lifts.shift();
    const elapsed = t - this.startT;
    const cadence = this.lifts.length / Math.min(5, Math.max(1, elapsed / 1000));
    const slow = this.issues.report(elapsed > 5000 && cadence < 1.5 ? ['slow-tempo'] : [], t);
    const cueId = t < this.flashUntil ? 'low-knees' : slow;
    return { good: !cueId, cueId, repEvent, stats: { 'Lifts/sec': cadence.toFixed(1) }, praise: 'Great height, stay tall' };
  }

  protected scoreValue() {
    return this.reps ? Math.round(((this.reps - this.low) / this.reps) * 100) : 0;
  }
}

// ───────────────────────── Jump and land ─────────────────────────

class JumpLandingAnalyzer extends BaseAnalyzer {
  private floor = { l: new Window(3000), r: new Window(3000) };
  private airborne = false;
  private landing?: { t: number; minKnee: number; minWidth: number };
  private landings = 0;
  private clean = 0;
  private flash?: { id: string; until: number };

  protected step(t: number) {
    const shin = this.shin();
    this.floor.l.push(t, this.p(L.lAnkle).y);
    this.floor.r.push(t, this.p(L.rAnkle).y);
    const lift = Math.min(this.floor.l.max() - this.p(L.lAnkle).y, this.floor.r.max() - this.p(L.rAnkle).y);
    let repEvent = false;
    if (!this.airborne && lift > 0.3 * shin) {
      this.finishLanding(t);
      this.airborne = true;
    } else if (this.airborne && lift < 0.12 * shin) {
      this.airborne = false;
      this.reps++;
      repEvent = true;
      this.landing = { t, minKnee: 180, minWidth: 9 };
    }
    if (this.landing) {
      const ankles = Math.max(0.02, Math.abs(this.p(L.lAnkle).x - this.p(L.rAnkle).x));
      this.landing.minKnee = Math.min(this.landing.minKnee, (this.kneeAngle('l') + this.kneeAngle('r')) / 2);
      this.landing.minWidth = Math.min(this.landing.minWidth, Math.abs(this.p(L.lKnee).x - this.p(L.rKnee).x) / ankles);
      if (t - this.landing.t > 600) this.finishLanding(t);
    }
    const cueId = this.flash && t < this.flash.until ? this.flash.id : null;
    return { good: !cueId, cueId, repEvent, stats: { Landings: `${this.clean}/${this.landings} clean` }, praise: 'Soft landing!' };
  }

  private finishLanding(t: number) {
    const lg = this.landing;
    if (!lg) return;
    this.landing = undefined;
    this.landings++;
    const problems: string[] = [];
    if (lg.minWidth < 0.6) problems.push('knees-in');
    if (lg.minKnee > 150) problems.push('loud-landing');
    problems.forEach((p) => this.issues.add(p));
    if (problems.length === 0) this.clean++;
    this.flash = problems.length ? { id: problems[0], until: t + 1500 } : undefined;
  }

  protected scoreValue() {
    return this.landings ? Math.round((this.clean / this.landings) * 100) : 0;
  }
}

// ───────────────────────── Plank (filmed side-on) ─────────────────────────

class PlankAnalyzer extends BaseAnalyzer {
  private holdStart?: number;
  private offSince?: number;
  private best = 0;

  protected sees(image: Landmark[] | undefined) {
    return visibleSide(image) !== null;
  }

  protected step(t: number) {
    const [shoulder, hip, , ankle] = visibleSide(this.img)!.map((i) => this.p(i));
    const across = Math.abs(shoulder.x - ankle.x) * this.aspect;
    const length = Math.max(0.05, dist2(shoulder, ankle, this.aspect));
    const along = (hip.x - shoulder.x) / (ankle.x - shoulder.x || 1e-6);
    // How far the hips are below (+) or above (−) the shoulder–ankle line.
    const sag = (hip.y - (shoulder.y + (ankle.y - shoulder.y) * along)) / length;
    const flat = Math.abs(shoulder.y - ankle.y) < 0.6 * across;
    const holding = flat && Math.abs(sag) < 0.2;

    const active: string[] = [];
    if (holding) {
      this.offSince = undefined;
      this.holdStart ??= t;
      this.best = Math.max(this.best, t - this.holdStart);
      if (sag > 0.09) active.push('hips-low');
      else if (sag < -0.12) active.push('hips-high');
    } else {
      this.offSince ??= t;
      if (t - this.offSince > 800) this.holdStart = undefined;
    }
    const cueId = this.issues.report(active, t) ?? (this.holdStart === undefined && t > 3000 ? 'get-set' : null);
    const holdMs = this.holdStart === undefined ? 0 : t - this.holdStart;
    return { good: holding && active.length === 0, cueId, stats: { Hold: `${(holdMs / 1000).toFixed(0)}s` }, praise: 'Solid line, keep breathing', countGood: holding, holdMs };
  }

  summary() {
    return { ...super.summary(), bestHoldMs: Math.round(this.best) };
  }
}

// ───────────────────────── Any other drill: is the player working? ─────────────────────────

class MovementAnalyzer extends BaseAnalyzer {
  // Hips and feet, side to side and up and down.
  private tracks = Array.from({ length: 6 }, () => new Window(2500));

  protected step(t: number) {
    const sw = this.shoulderW();
    const points = [this.hipMid(), this.p(L.lAnkle), this.p(L.rAnkle)].flatMap((p) => [p.x * this.aspect, p.y]);
    points.forEach((v, i) => this.tracks[i].push(t, v / sw));
    const moving = t < 3000 || this.tracks.some((w) => w.std() > 0.06);
    const cueId = this.issues.report(moving ? [] : ['keep-moving'], t);
    return { good: moving, cueId, praise: 'Good work, keep going' };
  }
}

export function createAnalyzer(kind: TrackKind, aspect = 1): Analyzer {
  switch (kind) {
    case 'quick-feet':
      return new QuickFeetAnalyzer(aspect);
    case 'skater-hops':
      return new SkaterHopsAnalyzer(aspect);
    case 'defensive-stance':
      return new DefensiveStanceAnalyzer(aspect);
    case 'single-leg-balance':
      return new BalanceAnalyzer(aspect);
    case 'squats':
      return new SquatAnalyzer(aspect);
    case 'high-knees':
      return new HighKneesAnalyzer(aspect);
    case 'jump-landing':
      return new JumpLandingAnalyzer(aspect);
    case 'plank':
      return new PlankAnalyzer(aspect);
    case 'juggling':
    case 'touches':
      return new BallAnalyzer(kind, aspect, new MovementAnalyzer(aspect));
    case 'movement':
      return new MovementAnalyzer(aspect);
  }
}
