import { TouchDetector, placeOf } from '@/lib/ball/touches';
import type { Analyzer, AnalyzerSummary, BallInput, FrameResult } from '@/lib/pose/analyzers';
import type { PoseFrame } from '@/lib/pose/geometry';

/** Live numbers for the screen. */
export interface BallLive {
  /** Juggles in a row right now. */
  streak: number;
  best: number;
  touches: number;
  /** Where the last touch was, e.g. "left foot inside". */
  last: string | null;
  peak: number;
}

/** Counts touches. `juggling` only counts those that keep the ball up. `body` still notices when the player stops moving. */
export class BallAnalyzer implements Analyzer {
  private touches: TouchDetector;
  private reps = 0;
  private unseenSince: number | null = null;

  constructor(
    private kind: 'juggling' | 'touches',
    aspect: number,
    private body: Analyzer,
  ) {
    this.touches = new TouchDetector(aspect);
  }

  update(frame: PoseFrame | null, t: number, ball?: BallInput): FrameResult {
    const base = this.body.update(frame, t);
    if (ball) this.touches.update(ball.fix, frame, ball.t);
    const { stats, streak, last } = this.touches;
    const reps = this.kind === 'juggling' ? stats.aerial : stats.touches;
    const repEvent = reps > this.reps;
    this.reps = reps;

    if (ball?.fix) this.unseenSince = null;
    else this.unseenSince ??= t;
    let cue = base.cue;
    if (base.tracking && cue?.kind !== 'fix') {
      const total = stats.left + stats.right;
      const weak = stats.left < stats.right ? 'left' : 'right';
      if (this.unseenSince !== null && t - this.unseenSince > 3000) cue = { id: 'no-ball', text: 'I can’t see the ball. Keep it in the picture', kind: 'tip' };
      else if (this.kind === 'touches' && total >= 20 && stats[weak] / total < 0.15) cue = { id: 'one-sided', text: `Use your ${weak} foot too`, kind: 'tip' };
    }
    return { ...base, cue, reps, repEvent, ball: { streak, best: stats.bestStreak, touches: stats.touches, last: last && placeOf(last), peak: stats.peak } };
  }

  summary(): AnalyzerSummary {
    return { ...this.body.summary(), reps: this.reps, ball: { ...this.touches.stats, places: { ...this.touches.stats.places } } };
  }
}
