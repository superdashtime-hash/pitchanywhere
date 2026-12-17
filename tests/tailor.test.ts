/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EQUIPMENT, MAX_GOALS, SKILLS, SPACES } from '@/constants/options';
import { DRILL_MAP, DRILLS } from '@/data/drills';
import { planSeconds, setupTip, swapBlock } from '@/lib/sessionGenerator';
import { frameOf, HIGH_IMPACT, HIGH_IMPACT_CHECKS, loadOf, ROLES, sameFit, setupNote, tailorFor, tailoring } from '@/lib/tailor';
import { focusSkills, generateRegimen, planFor, pointersFor, refitRegimen, regimenProgress } from '@/lib/trainer';
import type { AgeGroup, Assessment, BodyProfile, Regimen, Role } from '@/lib/types';

const base: Assessment = {
  takenAt: 0, experience: 'team', age: 'adult', position: 'unsure', goals: ['first-touch', 'weak-foot'], juggles: '21-50', weakFoot: 3,
  fitness: 'ok', daysPerWeek: 4, minutes: 15, space: 'park', equipment: ['ball', 'soft', 'markers', 'wall'], weeks: 12,
};
const body = (heightCm: number, weightKg: number, more: Partial<BodyProfile> = {}): BodyProfile => ({ heightCm, weightKg, foot: 'right', build: 'average', age: 'adult', units: 'metric', ...more });
const heavy = body(178, 105);
const drillsOf = (r: Regimen, weeks = r.weeks) => r.days.filter((d) => d.week <= weeks).flatMap((d) => planFor(r, d).blocks.map((b) => b.drillId));
const share = (ids: string[], of: string[]) => ids.filter((id) => of.includes(id)).length / ids.length;

test('every position points at real drills, and its drills and skills come up more', () => {
  for (const r of ROLES) {
    for (const id of r.drills) assert.ok(DRILL_MAP[id], `${r.id} → ${id}`);
    const without = drillsOf(generateRegimen(base, undefined, 5));
    const made = generateRegimen({ ...base, role: r.id, position: r.group }, undefined, 5);
    const withRole = drillsOf(made);
    assert.ok(share(withRole, r.drills) > share(without, r.drills) * 1.4, `${r.id}: ${share(without, r.drills)} → ${share(withRole, r.drills)}`);
    // It's still a mixed program, not the same few drills over and over.
    assert.ok(new Set(withRole).size >= 18, `${r.id}: only ${new Set(withRole).size} different drills`);
    assert.ok(made.focusSkills.includes(r.skills[0]));
    assert.ok(pointersFor({ ...base, role: r.id, position: r.group }).includes(r.pointer));
  }
});

test('eight goals still leave a day a week for the position', () => {
  const r = generateRegimen({ ...base, goals: SKILLS.slice(0, MAX_GOALS).map((s) => s.id), role: 'centre-back', position: 'defender' }, undefined, 1);
  const skills = ROLES.find((x) => x.id === 'centre-back')!.skills;
  for (let w = 1; w <= r.weeks; w++) assert.ok(r.days.some((d) => d.week === w && d.focus.some((s) => skills.includes(s))), `week ${w}`);
});

test('keeper drills are only for keepers, who get them in most workouts', () => {
  const keeper = DRILLS.filter((d) => d.role === 'goalkeeper').map((d) => d.id);
  assert.equal(keeper.length, 5);
  for (const role of [undefined, 'striker', 'centre-back'] as (Role | undefined)[]) assert.equal(share(drillsOf(generateRegimen({ ...base, role }, undefined, 2)), keeper), 0);
  for (const space of SPACES.map((s) => s.id)) {
    const r = generateRegimen({ ...base, space, role: 'goalkeeper', position: 'defender' }, undefined, 2);
    const days = r.days.filter((d) => planFor(r, d).blocks.some((b) => keeper.includes(b.drillId)));
    assert.ok(days.length > r.days.length * 0.7, `${space}: ${days.length}/${r.days.length}`);
  }
});

test('a heavier player starts with few hard landings and longer rests, then builds up', () => {
  const plain = generateRegimen({ ...base, weeks: 26 }, undefined, 3);
  const r = generateRegimen({ ...base, weeks: 26, body: heavy }, undefined, 3);
  assert.equal(loadOf({ ...base, body: heavy }), 'gentle');
  assert.ok(share(drillsOf(r, 8), HIGH_IMPACT) < 0.02, `${share(drillsOf(r, 8), HIGH_IMPACT)}`);
  assert.ok(share(drillsOf(plain, 8), HIGH_IMPACT) > 0.04);
  assert.ok(r.days.filter((d) => d.week <= 8).every((d) => !HIGH_IMPACT_CHECKS.includes(d.cameraExerciseId ?? '') && d.challenge !== 'hard'));
  assert.ok(r.days.some((d) => d.week > 8 && d.challenge === 'hard'));
  assert.ok(tailorFor({ ...base, body: heavy }, 1, 0)!.rest > tailorFor({ ...base, body: heavy }, 20, 0)!.rest);
  // Muscle weighs too.
  assert.equal(loadOf({ ...base, body: body(178, 100, { build: 'athletic' }) }), undefined);
  // A position that runs all match never takes away rest someone needs.
  assert.ok(tailorFor({ ...base, role: 'central-mid', body: heavy }, 1, 0)!.rest > 1);
  assert.ok(tailorFor({ ...base, role: 'central-mid', body: body(178, 74) }, 1, 0)!.rest < 1);
  for (const unfit of [{ fitness: 'low' }, { age: 'u12' }, { age: '35plus' }] as Partial<Assessment>[]) assert.equal(tailorFor({ ...base, ...unfit, role: 'central-mid' }, 1, 0)!.rest, 1);
});

test('a light player gets strength work', () => {
  const light = { ...base, body: body(180, 57) };
  assert.equal(loadOf(light), 'strength');
  const strength = ['tempo-squats', 'split-lunges', 'plank-shoulder-taps', 'single-leg-reach'];
  assert.ok(share(drillsOf(generateRegimen(light, undefined, 3)), strength) > share(drillsOf(generateRegimen(base, undefined, 3)), strength) * 1.4);
  assert.equal(loadOf({ ...base, age: 'u12', body: body(140, 28) }), undefined);
});

test('height sets distances, for children too, and never labels a child', () => {
  const slalom = (h: number, units: BodyProfile['units'] = 'metric') => setupNote('bottle-slalom', body(h, 60, { units }))!;
  assert.match(slalom(190), /55 cm apart/);
  assert.match(slalom(130), /40 cm apart/);
  assert.match(slalom(180, 'imperial'), /21 in apart/);
  assert.equal(setupNote('penalty-routine', body(180, 75)), undefined);
  assert.equal(setupNote('bottle-slalom', body(18, 75)), undefined);
  assert.equal(frameOf({ ...base, body: body(190, 82) }), 'tall');
  assert.equal(frameOf({ ...base, body: body(162, 60) }), 'compact');
  assert.equal(frameOf({ ...base, age: 'u12', body: body(125, 26) }), undefined);
  const r = generateRegimen({ ...base, goals: ['close-control'], body: body(190, 82) }, undefined, 1);
  const block = r.days.flatMap((d) => planFor(r, d).blocks).find((b) => b.drillId === 'bottle-slalom')!;
  assert.match(setupTip(DRILL_MAP['bottle-slalom'], block), /For your height, put the markers about 55 cm apart\.$/);
});

test('every body, age and position gives full workouts on time', () => {
  const bodies = [undefined, body(120, 22), body(150, 80), body(162, 45), body(175, 72), body(198, 130)];
  const ages: AgeGroup[] = ['u12', 'teen', 'adult', '35plus'];
  let n = 0;
  for (const b of bodies) for (const age of ages) for (const role of [undefined, ...ROLES.map((r) => r.id)]) for (const space of SPACES.map((s) => s.id)) {
    const minutes = [5, 15, 30][n % 3];
    const equipment = n % 2 ? EQUIPMENT.map((e) => e.id).filter((e) => e !== 'none') : (['none'] as Assessment['equipment']);
    const a: Assessment = { ...base, age, role, body: b, space, minutes, equipment, weeks: 12, daysPerWeek: 2 };
    const r = generateRegimen(a, undefined, n++);
    for (const d of r.days) {
      const plan = planFor(r, d);
      assert.ok(plan.blocks.length >= 2, JSON.stringify(a));
      assert.ok(planSeconds(plan) <= minutes * 60 * 1.15 + 60, `${planSeconds(plan)}s for ${minutes} min`);
    }
    const reasons = tailoring(a);
    assert.equal(reasons.length, 3);
    assert.doesNotMatch([...reasons.map((x) => x.text), ...pointersFor(a)].join(' '), /overweight|underweight|obese|\bfat\b|skinny|lose weight|BMI|diet/i);
  }
});

test('refitting keeps finished days and ids, and changes the rest', () => {
  const r = generateRegimen(base, undefined, 6);
  const started = { ...r, days: r.days.map((d, i) => (i < 5 ? { ...d, completedAt: 1 } : d)) };
  const fit = { role: 'striker' as const, body: heavy };
  const next = refitRegimen(started, base, fit, 'Sam');
  assert.deepEqual(next.days.slice(0, 5), started.days.slice(0, 5));
  assert.deepEqual(next.days.map((d) => d.id), r.days.map((d) => d.id));
  assert.equal(regimenProgress(next).done, 5);
  assert.ok(sameFit(next.assessment, fit) && !sameFit(started.assessment, fit));
  assert.ok(next.updatedAt! >= r.createdAt);
  assert.equal(next.assessment!.position, 'attacker');
  assert.notDeepEqual(drillsOf(next), drillsOf(started));
  // And back again: nothing of the old fit is left.
  const back = refitRegimen(next, base, { position: 'unsure' });
  assert.deepEqual(back.assessment, { ...base, daysPerWeek: 4, weeks: 12 });
  assert.deepEqual(drillsOf(back), drillsOf(started));
  // A broad position from before there were exact ones survives a new body.
  assert.equal(refitRegimen(generateRegimen({ ...base, position: 'midfielder' }, undefined, 1), base, { body: heavy }).assessment!.position, 'midfielder');
});

test('a swapped drill fits the player too', () => {
  const r = generateRegimen({ ...base, body: heavy }, undefined, 8);
  for (const d of r.days.slice(0, 12)) {
    const plan = planFor(r, d);
    const swapped = swapBlock(plan, 1);
    assert.ok(!HIGH_IMPACT.includes(swapped.blocks[1].drillId));
    assert.notEqual(swapped.blocks[1].drillId, plan.blocks[1].drillId);
  }
});

test('programs without a position or body are built exactly as before', () => {
  assert.equal(tailorFor(base, 1, 0), undefined);
  assert.equal(tailorFor({ ...base, body: body(175, 70) }, 1, 0), undefined);
  assert.deepEqual(focusSkills({ ...base, position: 'midfielder' }), ['first-touch', 'weak-foot', 'passing', 'scanning']);
});
