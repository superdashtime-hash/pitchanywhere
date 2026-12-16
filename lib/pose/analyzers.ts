import { angle3, dist2, L, mid, smooth, visible, Window, type Landmark, type PoseFrame } from '@/lib/pose/geometry';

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
}

export interface AnalyzerSummary {
  reps: number;
  /** 0..100 */
  score: number;
  trackedMs: number;
  issues: { id: string; count: number }[];
}

export interface Analyzer {
  update(frame: PoseFrame | null, tMs: number): FrameResult;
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
  'lift-foot': 'Lift one foot off the floor to start the hold',
};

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

const REQUIRED = [L.lShoulder, L.rShoulder, L.lHip, L.rHip, L.lKnee, L.rKnee, L.lAnkle, L.rAnkle];

/** Shared plumbing: smoothing, visibility, timing, good-time accounting. */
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
    const ok = !!frame && REQUIRED.every((i) => visible(frame.image[i]));
    if (!ok) {
      this.lostSince ??= t;
      const showCue = t - this.lostSince > 500;
      return { tracking: false, reps: this.reps, cue: showCue ? { id: 'out-of-frame', text: CUE_TEXT['out-of-frame'], kind: 'tip' } : null, good: false, stats: {}, repEvent: false };
    }
    this.lostSince = undefined;
    this.img = smooth(this.img, frame!.image, 0.6);
    this.wld = frame!.world ? smooth(this.wld, frame!.world, 0.6) : undefined;
    this.trackedMs += dt;
    const r = this.step(t, dt);
    if (r.countGood ?? true) {
      if (r.good) this.goodMs += dt;
    }
    const cueId = r.cueId;
    return {
      tracking: true,
      reps: this.reps,
      cue: cueId ? { id: cueId, text: CUE_TEXT[cueId] ?? cueId, kind: cueId === 'lift-foot' || cueId === 'small-hops' ? 'tip' : 'fix' } : r.good && r.praise ? { id: 'good', text: r.praise, kind: 'good' } : null,
      good: r.good,
      stats: r.stats ?? {},
      repEvent: !!r.repEvent,
    };
  }

  protected abstract step(t: number, dt: number): { good: boolean; cueId?: string | null; stats?: Record<string, string>; repEvent?: boolean; praise?: string; countGood?: boolean };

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
  private up = { l: false, r: false };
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
      if (!this.up[side] && lift > thr) {
        this.up[side] = true;
        this.reps++;
        this.taps.push(t);
        repEvent = true;
      } else if (this.up[side] && lift < thr * 0.4) this.up[side] = false;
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
      this.holdStart = undefined;
      this.holdRepsCounted = 0;
      this.hipX.clear();
      this.downSince ??= t;
    }
    const waiting = !lifted && t - (this.downSince ?? t) > 2000;
    const cueId = this.issues.report(active, t) ?? (waiting ? 'lift-foot' : null);
    const held = this.holdStart ? (t - this.holdStart) / 1000 : 0;
    return {
      good: lifted && active.length === 0,
      cueId,
      repEvent,
      stats: { Hold: `${held.toFixed(1)}s`, Best: `${(this.best / 1000).toFixed(1)}s` },
      praise: 'Rock solid, keep breathing',
      countGood: false,
    };
  }

  protected scoreValue() {
    return this.liftedMs ? Math.round((this.liftedGoodMs / this.liftedMs) * 100) : 0;
  }
}

export function createAnalyzer(kind: 'quick-feet' | 'skater-hops' | 'defensive-stance' | 'single-leg-balance', aspect = 1): Analyzer {
  switch (kind) {
    case 'quick-feet':
      return new QuickFeetAnalyzer(aspect);
    case 'skater-hops':
      return new SkaterHopsAnalyzer(aspect);
    case 'defensive-stance':
      return new DefensiveStanceAnalyzer(aspect);
    case 'single-leg-balance':
      return new BalanceAnalyzer(aspect);
  }
}
