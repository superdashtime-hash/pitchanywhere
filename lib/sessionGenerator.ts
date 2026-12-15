import { SIZE_RANK, SPACES } from '@/constants/options';
import { DRILLS, DRILL_MAP } from '@/data/drills';
import { seededRandom, shuffle, uid } from '@/lib/random';
import type { Difficulty, Drill, EquipmentId, SessionBlock, SessionPlan, SpaceId } from '@/lib/types';

const DIFF_RANK: Record<Difficulty, number> = { Beginner: 0, Intermediate: 1, Advanced: 2 };

export interface GeneratorInput {
  space: SpaceId;
  equipment: EquipmentId[];
  minutes: number;
  maxDifficulty?: Difficulty;
  seed?: number;
}

/** Whether a drill can be done in this exact space with this exact equipment. */
export function drillFits(drill: Drill, space: SpaceId, equipment: EquipmentId[]): boolean {
  const spaceMeta = SPACES.find((s) => s.id === space)!;
  if (SIZE_RANK[spaceMeta.size] < SIZE_RANK[drill.minSpace]) return false;

  const noBall = equipment.includes('none');
  const hasReg = !noBall && equipment.includes('ball');
  const hasSoft = !noBall && equipment.includes('soft');
  const hasMarkers = equipment.includes('markers');
  const hasWall = equipment.includes('wall') || space === 'wall';

  if (drill.needs.ball && !hasReg && !hasSoft) return false;
  if (drill.needs.markers && !hasMarkers) return false;
  if (drill.needs.wall && !hasWall) return false;

  const indoor = space === 'hallway' || space === 'living';
  if (drill.needs.ball && drill.indoorNeedsSoftBall && indoor && !hasSoft) return false;
  return true;
}

export function fittingDrills(space: SpaceId, equipment: EquipmentId[]): Drill[] {
  return DRILLS.filter((d) => drillFits(d, space, equipment));
}

function blockSeconds(b: SessionBlock): number {
  return b.sets * b.workSeconds + Math.max(0, b.sets - 1) * b.restSeconds;
}

export function planSeconds(plan: SessionPlan): number {
  // 10 s transition between drills.
  return plan.blocks.reduce((sum, b) => sum + blockSeconds(b), 0) + Math.max(0, plan.blocks.length - 1) * 10;
}

/**
 * Assembles a time-boxed routine from drills that fit the space and makeshift kit:
 * an optional footwork warm-up, category-diverse main blocks, and a finisher,
 * then scales sets so the routine lands on the requested duration.
 */
export function generateSession(input: GeneratorInput): SessionPlan {
  const seed = input.seed ?? Date.now();
  const rand = seededRandom(seed);
  const maxRank = DIFF_RANK[input.maxDifficulty ?? 'Advanced'];
  const budget = input.minutes * 60;

  const pool = fittingDrills(input.space, input.equipment).filter((d) => DIFF_RANK[d.difficulty] <= maxRank);
  const blocks: SessionBlock[] = [];
  if (pool.length === 0) {
    return { id: uid('plan'), title: 'No matching drills', createdAt: Date.now(), minutes: input.minutes, blocks, space: input.space, equipment: input.equipment };
  }

  const targetCount = input.minutes <= 5 ? 2 : input.minutes <= 15 ? 4 : 6;
  const used = new Set<string>();

  // Warm-up: a footwork drill when the session is long enough.
  const warmups = shuffle(pool.filter((d) => d.category === 'fitness'), rand);
  if (input.minutes >= 15 && warmups.length) {
    const w = warmups.sort((a, b) => DIFF_RANK[a.difficulty] - DIFF_RANK[b.difficulty])[0];
    blocks.push({ drillId: w.id, sets: 2, workSeconds: w.workSeconds, restSeconds: w.restSeconds, role: 'warmup' });
    used.add(w.id);
  }

  // Main: round-robin across categories so the session is varied.
  const byCat = new Map<string, Drill[]>();
  for (const d of shuffle(pool, rand)) {
    if (used.has(d.id)) continue;
    const list = byCat.get(d.category) ?? [];
    list.push(d);
    byCat.set(d.category, list);
  }
  // Ball work first, fitness last.
  const catOrder = shuffle([...byCat.keys()].filter((c) => c !== 'fitness'), rand);
  if (byCat.has('fitness')) catOrder.push('fitness');
  while (blocks.length < targetCount && catOrder.some((c) => (byCat.get(c) ?? []).length > 0)) {
    for (const c of catOrder) {
      if (blocks.length >= targetCount) break;
      const next = byCat.get(c)?.shift();
      if (!next) continue;
      blocks.push({ drillId: next.id, sets: next.sets, workSeconds: next.workSeconds, restSeconds: next.restSeconds, role: 'main' });
      used.add(next.id);
    }
  }
  if (blocks.length > 1) {
    // Hardest main drill finishes the session.
    const mainIdx = blocks.map((b, i) => [b, i] as const).filter(([b]) => b.role === 'main');
    const [, hardestIdx] = mainIdx.reduce((best, cur) =>
      DIFF_RANK[DRILL_MAP[cur[0].drillId].difficulty] > DIFF_RANK[DRILL_MAP[best[0].drillId].difficulty] ? cur : best,
    );
    const [hardest] = blocks.splice(hardestIdx, 1);
    blocks.push({ ...hardest, role: 'finisher' });
  }

  fitToBudget(blocks, budget);

  const spaceLabel = SPACES.find((s) => s.id === input.space)!.label;
  return {
    id: uid('plan'),
    title: `${input.minutes}-min ${spaceLabel.split(' / ')[0]} Session`,
    createdAt: Date.now(),
    space: input.space,
    equipment: input.equipment,
    minutes: input.minutes,
    blocks,
  };
}

/** Adjust sets (then work time) so the total lands close to the budget. */
function fitToBudget(blocks: SessionBlock[], budget: number) {
  const total = () => blocks.reduce((s, b) => s + blockSeconds(b), 0) + Math.max(0, blocks.length - 1) * 10;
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
    const added = small.workSeconds + small.restSeconds;
    if (total() + added > budget) break;
    small.sets += 1;
  }
}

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
