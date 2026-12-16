/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SKILLS, SPACES } from '@/constants/options';
import { CAMERA_EXERCISES, CAMERA_MAP, ISSUE_ADVICE } from '@/data/cameraExercises';
import { DRILL_MAP, DRILLS } from '@/data/drills';
import { TIERS } from '@/data/skillTree';
import { ASSESSMENT_CHECKS, assessmentReports, ballSkillTests, overallChange, overallRating, weakSkills } from '@/lib/assessment';
import { SKILL_TESTS } from '@/lib/improvement';
import { CUE_TEXT } from '@/lib/pose/analyzers';
import { challengeTracking, testTracking, trackingFor } from '@/lib/pose/workout';
import { fittingDrills } from '@/lib/sessionGenerator';
import type { FormCheckLog } from '@/lib/types';

test('every drill is complete and its diagram fits the pitch', () => {
  assert.ok(DRILLS.length >= 50, `${DRILLS.length} drills`);
  assert.equal(new Set(DRILLS.map((d) => d.id)).size, DRILLS.length);
  assert.equal(new Set(DRILLS.map((d) => d.name)).size, DRILLS.length);
  for (const d of DRILLS) {
    assert.ok(d.cues.length >= 3 && d.mistakes.length >= 2 && d.skills.length > 0 && d.purpose && d.easier && d.harder, d.id);
    assert.ok(d.diagram.paths.length > 0 && d.diagram.objects.some((o) => o.kind === 'player'), d.id);
    for (const [x, y] of [...d.diagram.paths.flatMap((p) => p.points), ...d.diagram.objects.map((o) => [o.x + (o.w ?? 0), o.y + (o.h ?? 0)])]) {
      assert.ok(x >= 0 && x <= 100 && y >= 0 && y <= 60, `${d.id}: ${x},${y}`);
    }
  }
});

test('there is plenty to do in every space, even without a ball', () => {
  for (const s of SPACES) {
    assert.ok(fittingDrills(s.id, ['soft', 'markers']).length >= 10, s.id);
    assert.ok(fittingDrills(s.id, ['none']).length >= 8, `${s.id} without a ball`);
  }
  for (const s of SKILLS) assert.ok(DRILLS.filter((d) => d.skills.includes(s.id)).length >= 4, s.id);
});

test('camera checks, advice and drills all point at things that exist', () => {
  for (const e of CAMERA_EXERCISES) for (const id of e.drillIds) assert.ok(DRILL_MAP[id], `${e.id} → ${id}`);
  for (const [id, a] of Object.entries(ISSUE_ADVICE)) {
    assert.ok(CUE_TEXT[id], `no cue for ${id}`);
    if (a.drillId) assert.ok(DRILL_MAP[a.drillId], `${id} → ${a.drillId}`);
  }
  assert.deepEqual([...ASSESSMENT_CHECKS.map((c) => c.id)].sort(), CAMERA_EXERCISES.map((e) => e.id).sort());
  for (const t of [...DRILLS.map((d) => trackingFor(d.id)), ...SKILL_TESTS.map((t) => testTracking(t.id)), ...TIERS.flatMap((t) => t.challenges).map((c) => challengeTracking(c.id))]) {
    assert.ok(['movement', 'juggling', 'touches'].includes(t.kind) || CAMERA_MAP[t.kind], t.kind);
  }
  assert.equal(trackingFor('bottle-slalom').kind, 'touches');
  assert.equal(trackingFor('line-hops').kind, 'movement');
  assert.ok(DRILLS.filter((d) => trackingFor(d.id).countsReps).length >= 8);
});

test('assessment report groups its checks, weakest first', () => {
  const f = (id: string, exerciseId: string, score: number, assessmentId?: string): FormCheckLog => ({ id, exerciseId, date: '2026-01-01', finishedAt: assessmentId === 'b' ? 2 : 1, seconds: 30, reps: 5, score, issues: [], assessmentId });
  const [first, second] = assessmentReports([f('1', 'squats', 90, 'b'), f('2', 'plank', 40, 'b'), f('3', 'squats', 60, 'a'), f('4', 'squats', 10)]);
  assert.equal(first.overall, 60);
  assert.equal(second.overall, 65);
  assert.deepEqual(second.checks.map((c) => c.id), ['2', '1']);
  // Only squats are in both, and neither run was complete.
  assert.equal(overallChange(second, first), 30);
  assert.equal(overallChange(first), null);
  assert.equal(overallRating(second), '2 of 8 checks');
  assert.deepEqual(weakSkills(second), ['balance']);
  assert.deepEqual(ballSkillTests({ space: 'living', equipment: ['soft'] }).map((t) => t.id), ['juggles', 'weak-juggles']);
  assert.deepEqual(ballSkillTests({ space: 'living', equipment: ['none'] }), []);
});
