import type { BallLive } from '@/lib/ball/analyzer';
import { placeText } from '@/lib/ball/touches';

import type { CastStat } from './view';

/** The strip under the cue on the phone, for the TV. */
export function ballStats(ball: BallLive | undefined, juggling: boolean): CastStat[] | undefined {
  return (
    ball && [
      { label: 'Last touch', value: ball.last ? placeText(ball.last) : '–' },
      juggling ? { label: 'Best in a row', value: String(ball.best) } : { label: 'In the air', value: String(ball.streak) },
    ]
  );
}
