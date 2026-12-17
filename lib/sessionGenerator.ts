import { SIZE_RANK, SPACES } from '@/constants/options';
import { DRILLS, DRILL_MAP } from '@/data/drills';
import { seededRandom, uid } from '@/lib/random';
import { tailorRest, tailorScore, type Tailor } from '@/lib/tailor';
import type { Challenge, Difficulty, Drill, EquipmentId, SessionBlock, SessionPlan, SkillId, SpaceId } from '@/lib/types';

const DIFF_RANK: Record<Difficulty, number> = { Beginner: 0, Intermediate: 1, Advanced: 2 };
const TRANSITION_S = 10;

export interface GeneratorInput {
  space: SpaceId;
  equipment: EquipmentId[];
  minutes: number;
  /** Skills to focus on. Empty = a balanced mix. */
  focus?: SkillId[];
  challenge?: Challenge;
  /** Highest difficulty unlocked by the user's tier ("Push me" ignores it). */
  maxDifficulty?: Difficulty;
  seed?: number;
  /** The player's position and body (see lib/tailor.ts). */
  tailor?: Tailor;
}

/** What the user can actually train with, given their space and kit. */
export function kitFor(space: SpaceId, equipment: EquipmentId[]) {
  const noBall = equipment.includes('none');
  const soft = !noBall && equipment.includes('soft');
  return {
    soft,
    anyBall: soft || (!noBall && equipment.includes('ball')),
    markers: equipment.includes('markers'),
    wall: equipment.includes('wall') || space === 'wall',
  };
}

/** Whether a drill can be done in this exact space with this exact equipment. */
export function drillFits(drill: Drill, space: SpaceId, equipment: EquipmentId[]): boolean {
  const spaceMeta = SPACES.find((s) => s.id === space)!;
  if (SIZE_RANK[spaceMeta.size] < SIZE_RANK[drill.minSpace]) return false;

  const kit = kitFor(space, equipment);
  if (drill.needs.ball && !kit.anyBall) return false;
  if (drill.needsSoftBall && !kit.soft) return false;
  if (drill.needs.markers && !kit.markers) return false;
  if (drill.needs.wall && !kit.wall) return false;

  const indoor = space === 'hallway' || space === 'living';
  if (drill.needs.ball && drill.indoorNeedsSoftBall && indoor && !kit.soft) return false;
  return true;
}

export function fittingDrills(space: SpaceId, equipment: EquipmentId[]): Drill[] {
  return DRILLS.filter((d) => drillFits(d, space, equipment));
}

function blockSeconds(b: SessionBlock): number {
  return b.sets * b.workSeconds + Math.max(0, b.sets - 1) * b.restSeconds;
}

export function planSeconds(plan: Pick<SessionPlan, 'blocks'>): number {
  return plan.blocks.reduce((sum, b) => sum + blockSeconds(b), 0) + Math.max(0, plan.blocks.length - 1) * TRANSITION_S;
}

const DIFF_PREF: Record<Challenge, Record<Difficulty, number>> = {
  easy: { Beginner: 4, Intermediate: 1, Advanced: -8 },
  balanced: { Beginner: 0, Intermediate: 1, Advanced: 0 },
  hard: { Beginner: -2, Intermediate: 2, Advanced: 5 },
};

function allowedPool(input: GeneratorInput): Drill[] {
  const fits = fittingDrills(input.space, input.equipment).filter((d) => !d.role || d.role === input.tailor?.role);
  const challenge = input.challenge ?? 'balanced';
  if (challenge === 'hard') return fits;
  const maxRank = DIFF_RANK[input.maxDifficulty ?? 'Advanced'];
  const capped = fits.filter((d) => DIFF_RANK[d.difficulty] <= maxRank);
  return capped.length ? capped : fits;
}

/** Higher = better match for the user's focus skills and challenge level. */
function scoreDrill(d: Drill, input: GeneratorInput, rand: () => number): number {
  const focus = input.focus ?? [];
  const matches = d.skills.filter((s) => focus.includes(s)).length;
  return matches * 10 + DIFF_PREF[input.challenge ?? 'balanced'][d.difficulty] + tailorScore(d.id, input.tailor) + rand() * 3;
}

/**
 * Assembles a time-boxed routine from drills that fit the space and makeshift kit:
 * a footwork warm-up, main drills chosen by skill focus + variety, and the
 * hardest drill as a finisher; then scales sets to land on the requested duration.
 */
export function generateSession(input: GeneratorInput): SessionPlan {
  const seed = input.seed ?? Date.now();
  const rand = seededRandom(seed);
  const budget = input.minutes * 60;
  const pool = allowedPool(input);
  const base = {
    id: uid('plan'),
    createdAt: Date.now(),
    space: input.space,
    equipment: input.equipment,
    minutes: input.minutes,
    focus: input.focus ?? [],
    challenge: input.challenge ?? 'balanced',
    ...(input.tailor ? { tailor: input.tailor } : {}),
  };
  if (pool.length === 0) return { ...base, title: 'No matching drills', blocks: [] };

  const targetCount = input.minutes <= 5 ? 2 : input.minutes <= 15 ? 4 : 6;
  const scores = new Map(pool.map((d) => [d.id, scoreDrill(d, input, rand)]));
  const used = new Set<string>();
  const blocks: SessionBlock[] = [];

  // Warm-up: the easiest-scoring fitness drill when there's time for one.
  const warmups = pool.filter((d) => d.category === 'fitness').sort((a, b) => DIFF_RANK[a.difficulty] - DIFF_RANK[b.difficulty] || scores.get(b.id)! - scores.get(a.id)!);
  if (input.minutes >= 15 && warmups.length && pool.length > 2) {
    const w = warmups[0];
    blocks.push({ drillId: w.id, sets: 2, workSeconds: w.workSeconds, restSeconds: tailorRest(w.restSeconds, input.tailor), role: 'warmup' });
    used.add(w.id);
  }

  // Main: greedy by score, with a penalty for repeating a category (variety).
  const usedCats = new Map<string, number>();
  while (blocks.length < targetCount) {
    let best: Drill | undefined;
    let bestScore = -Infinity;
    for (const d of pool) {
      if (used.has(d.id)) continue;
      const s = scores.get(d.id)! - (usedCats.get(d.category) ?? 0) * 6;
      if (s > bestScore) {
        bestScore = s;
        best = d;
      }
    }
    if (!best) break;
    blocks.push({ drillId: best.id, sets: best.sets, workSeconds: best.workSeconds, restSeconds: tailorRest(best.restSeconds, input.tailor), role: 'main' });
    used.add(best.id);
    usedCats.set(best.category, (usedCats.get(best.category) ?? 0) + 1);
  }

  orderBlocks(blocks);
  fitToBudget(blocks, budget);

  const spaceLabel = SPACES.find((s) => s.id === input.space)!.label;
  return { ...base, title: `${input.minutes}-min ${spaceLabel.split(' / ')[0]} Session`, blocks };
}

/** Ball work before fitness, hardest main drill last as the finisher. */
function orderBlocks(blocks: SessionBlock[]) {
  const warm = blocks.filter((b) => b.role === 'warmup');
  const main: SessionBlock[] = blocks.filter((b) => b.role !== 'warmup').map((b) => ({ ...b, role: 'main' }));
  main.sort((a, b) => {
    const fa = DRILL_MAP[a.drillId].category === 'fitness' ? 1 : 0;
    const fb = DRILL_MAP[b.drillId].category === 'fitness' ? 1 : 0;
    return fa - fb;
  });
  if (main.length > 1) {
    let hi = 0;
    main.forEach((b, i) => {
      if (DIFF_RANK[DRILL_MAP[b.drillId].difficulty] > DIFF_RANK[DRILL_MAP[main[hi].drillId].difficulty]) hi = i;
    });
    const [h] = main.splice(hi, 1);
    main.push({ ...h, role: 'finisher' });
  }
  blocks.splice(0, blocks.length, ...warm, ...main);
}

/** Adjust sets (then work time) so the total lands close to the budget. */
function fitToBudget(blocks: SessionBlock[], budget: number) {
  if (!blocks.length) return;
  const total = () => planSeconds({ blocks });
  let guard = 0;
  while (total() > budget && guard++ < 200) {
    const big = [...blocks].sort((a, b) => b.sets - a.sets)[0];
    if (big.sets > 1) big.sets -= 1;
    else {
      const longest = [...blocks].sort((a, b) => b.workSeconds - a.workSeconds)[0];
      if (longest.workSeconds <= 20) break;
      longest.workSeconds -= 5;
      longest.restSeconds = Math.max(10, longest.restSeconds - 5);
    }
  }
  guard = 0;
  while (guard++ < 200) {
    const small = [...blocks].filter((b) => b.role !== 'warmup').sort((a, b) => a.sets - b.sets)[0] ?? blocks[0];
    if (total() + small.workSeconds + small.restSeconds > budget) break;
    small.sets += 1;
  }
}

/** Replace one block with the best other drill that fits (same category preferred). */
export function swapBlock(plan: SessionPlan, index: number, maxDifficulty?: Difficulty): SessionPlan {
  if (!plan.space || !plan.equipment) return plan;
  const input: GeneratorInput = { space: plan.space, equipment: plan.equipment, minutes: plan.minutes, focus: plan.focus, challenge: plan.challenge, maxDifficulty, tailor: plan.tailor };
  const current = DRILL_MAP[plan.blocks[index].drillId];
  const inPlan = new Set(plan.blocks.map((b) => b.drillId));
  const rand = seededRandom(Date.now());
  const candidates = allowedPool(input)
    .filter((d) => !inPlan.has(d.id))
    .map((d) => ({ d, s: scoreDrill(d, input, rand) + (d.category === current.category ? 8 : 0) }))
    .sort((a, b) => b.s - a.s);
  const next = candidates[0]?.d;
  if (!next) return plan;
  const blocks = plan.blocks.map((b) => ({ ...b }));
  blocks[index] = { role: blocks[index].role, sets: blocks[index].sets, drillId: next.id, workSeconds: next.workSeconds, restSeconds: tailorRest(next.restSeconds, plan.tailor) };
  fitToBudget(blocks, plan.minutes * 60);
  return { ...plan, blocks };
}

/** Remove a block and re-spread the time over the rest. */
export function removeBlock(plan: SessionPlan, index: number): SessionPlan {
  if (plan.blocks.length <= 1) return plan;
  const blocks = plan.blocks.filter((_, i) => i !== index).map((b) => ({ ...b }));
  orderBlocks(blocks);
  fitToBudget(blocks, plan.minutes * 60);
  return { ...plan, blocks };
}

/** Whether there is any other fitting drill to swap in. */
export function canSwap(plan: SessionPlan, maxDifficulty?: Difficulty): boolean {
  if (!plan.space || !plan.equipment) return false;
  const inPlan = new Set(plan.blocks.map((b) => b.drillId));
  return allowedPool({ space: plan.space, equipment: plan.equipment, minutes: plan.minutes, challenge: plan.challenge, maxDifficulty, tailor: plan.tailor }).some((d) => !inPlan.has(d.id));
}

/** How to set a drill up, with this player's own distances. */
export const setupTip = (drill: Drill, block: SessionBlock | undefined) => (block?.note ? `${drill.substitutionTip} ${block.note}` : drill.substitutionTip);

/** One-drill plan for the "Train this drill" button. */
export function singleDrillPlan(drill: Drill): SessionPlan {
  return {
    id: uid('plan'),
    title: drill.name,
    createdAt: Date.now(),
    minutes: Math.round((drill.sets * drill.workSeconds + (drill.sets - 1) * drill.restSeconds) / 60),
    blocks: [{ drillId: drill.id, sets: drill.sets, workSeconds: drill.workSeconds, restSeconds: drill.restSeconds, role: 'main' }],
  };
}
