/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EQUIPMENT, MAX_GOALS, SKILLS, SPACES } from '@/constants/options';
import { CAMERA_MAP } from '@/data/cameraExercises';
import { DRILL_MAP } from '@/data/drills';
import { planSeconds } from '@/lib/sessionGenerator';
import { assessmentChanges, focusSkills, generateRegimen, nextDay, pointersFor, regimenProgress } from '@/lib/trainer';
import type { AgeGroup, Assessment, Experience, FitnessBand, JuggleBand } from '@/lib/types';

const base: Assessment = {
  takenAt: 0, experience: 'casual', age: 'teen', position: 'midfielder', goals: ['first-touch', 'weak-foot'],
  juggles: '6-20', weakFoot: 2, fitness: 'ok', daysPerWeek: 3, minutes: 20, space: 'living', equipment: ['soft', 'markers'],
};

test('builds a 4-week program with the right number of days', () => {
  const r = generateRegimen(base, 'Sam', 1);
  assert.equal(r.weeks, 4);
  assert.equal(r.days.length, 12);
  assert.deepEqual(regimenProgress(r), { done: 0, total: 12 });
  assert.equal(nextDay(r)?.id, r.days[0].id);
  for (const d of r.days) {
    assert.equal(d.plan.regimenDayId, d.id);
    assert.ok(d.plan.blocks.length > 0, `empty day ${d.id}`);
    for (const b of d.plan.blocks) assert.ok(DRILL_MAP[b.drillId], `unknown drill ${b.drillId}`);
  }
  // One camera check per week.
  for (let w = 1; w <= 4; w++) {
    const cams = r.days.filter((d) => d.week === w && d.cameraExerciseId);
    assert.equal(cams.length, 1, `week ${w}`);
    assert.ok(CAMERA_MAP[cams[0].cameraExerciseId!]);
  }
  assert.ok(r.pointers.length >= 3);
});

test('focus includes goals and is capped at 5 when few goals are picked', () => {
  const f = focusSkills({ ...base, goals: ['shooting', 'passing', 'turns'], weakFoot: 1, juggles: '0-5', fitness: 'low' });
  assert.ok(f.includes('shooting'));
  assert.ok(f.length <= 5);
});

test('every combination of answers gives a usable program within budget', () => {
  const exps: Experience[] = ['new', 'casual', 'team', 'competitive'];
  const ages: AgeGroup[] = ['u12', 'teen', 'adult', '35plus'];
  const jug: JuggleBand[] = ['0-5', '6-20', '21-50', '50+'];
  const fit: FitnessBand[] = ['low', 'ok', 'high'];
  let n = 0;
  for (const experience of exps) for (const age of ages) for (const juggles of jug) for (const fitness of fit)
    for (const space of SPACES.map((s) => s.id)) for (const minutes of [10, 20, 30]) {
      const equipment = n % 2 ? EQUIPMENT.map((e) => e.id) : [];
      const goals = [SKILLS[n % SKILLS.length].id];
      const a: Assessment = { ...base, experience, age, juggles, fitness, space, minutes, equipment, goals, daysPerWeek: 2 + (n % 5) };
      const r = generateRegimen(a, undefined, n++);
      assert.equal(r.days.length, 4 * a.daysPerWeek);
      for (const d of r.days) {
        assert.ok(d.plan.blocks.length > 0, `empty: ${JSON.stringify(a)}`);
        assert.ok(planSeconds(d.plan) <= minutes * 60 * 1.15 + 60, `over budget ${planSeconds(d.plan)}s for ${minutes} min`);
      }
      if (age === 'u12' || age === '35plus') assert.ok(r.days.every((d) => d.challenge !== 'hard'));
    }
  assert.ok(n > 1000);
});

test('describes improvements between check-ins', () => {
  const later: Assessment = { ...base, juggles: '21-50', weakFoot: 4, fitness: 'high' };
  const c = assessmentChanges(base, later);
  assert.ok(c.length >= 3, c.join(' | '));
});

test('programs and pointers only use kit the user has', () => {
  const ballOnly: Assessment = { ...base, goals: ['juggling'], equipment: ['ball', 'markers'] };
  for (const space of SPACES.map((s) => s.id)) for (let seed = 0; seed < 20; seed++) {
    const r = generateRegimen({ ...ballOnly, space }, undefined, seed);
    for (const d of r.days) for (const b of d.plan.blocks) assert.ok(!DRILL_MAP[b.drillId].needsSoftBall, `${b.drillId} needs socks`);
  }
  assert.doesNotMatch(pointersFor(ballOnly).join(' '), /socks|tennis ball|wall pass/);
  assert.match(pointersFor({ ...base, equipment: ['soft', 'wall'] }).join(' '), /socks.*wall pass/);
  assert.doesNotMatch(pointersFor({ ...base, equipment: ['none', 'wall'] }).join(' '), /socks|wall pass/);
});

test('the first pointer is capitalised with or without a name', () => {
  assert.match(pointersFor(base)[0], /^You’re starting/);
  assert.match(pointersFor(base, 'Sam')[0], /^Sam, you’re starting/);
});

test('every chosen goal leads at least one day, even in the shortest program', () => {
  const goals = SKILLS.slice(0, MAX_GOALS).map((s) => s.id);
  const r = generateRegimen({ ...base, goals, daysPerWeek: 2 }, undefined, 1);
  assert.deepEqual(r.focusSkills, goals);
  for (const g of goals) assert.ok(r.days.some((d) => d.focus[0] === g), `no day led by ${g}`);
});
