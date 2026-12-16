/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PROGRAM_LENGTHS } from '@/constants/options';
import { checkStyle, currentWeek, formTrends, testChanges, testStatus, testsFor } from '@/lib/improvement';
import { generateRegimen } from '@/lib/trainer';
import type { Assessment, FormCheckLog, Regimen } from '@/lib/types';

const base: Assessment = {
  takenAt: 0, experience: 'casual', age: 'teen', position: 'midfielder', goals: ['first-touch'],
  juggles: '6-20', weakFoot: 2, fitness: 'ok', daysPerWeek: 2, minutes: 20, space: 'living', equipment: ['soft'],
};
const finishWeeks = (r: Regimen, n: number): Regimen => ({ ...r, days: r.days.map((d) => (d.week <= n ? { ...d, completedAt: 1 } : d)) });
const score = (r: Regimen, week: number, value: number, testId = 'juggles') => ({ id: `${testId}${week}`, testId, value, week, takenAt: week, regimenId: r.id });

test('shorter programs are checked more often and in a different way', () => {
  assert.deepEqual(PROGRAM_LENGTHS.map((l) => checkStyle(l.weeks).every), [1, 2, 2, 4, 12, 12, 12, 12]);
  assert.equal(new Set(PROGRAM_LENGTHS.map((l) => checkStyle(l.weeks).summary)).size, 4);
  assert.equal(testsFor(4, base).length, 3);
  assert.equal(testsFor(8, base).length, 5);
});

test('tests only use kit the player has', () => {
  const ids = (equipment: Assessment['equipment']) => testsFor(8, { space: 'living', equipment }).map((t) => t.id);
  assert.ok(!ids(['none']).some((id) => /juggles|taps|passes/.test(id)));
  assert.ok(!ids(['ball']).includes('weak-passes'));
  assert.ok(ids(['ball', 'wall']).includes('weak-passes'));
  for (const eq of [['none'], ['ball'], []] as Assessment['equipment'][]) assert.equal(new Set(ids(eq)).size, ids(eq).length);
});

test('tests come due at the start, on schedule and at the finish', () => {
  const r = generateRegimen({ ...base, weeks: 8 }, undefined, 1);
  assert.deepEqual(testStatus(r, []), { due: true, first: true, next: 3 });
  const s = [score(r, 1, 5)];
  assert.deepEqual(testStatus(finishWeeks(r, 1), s), { due: false, first: false, next: 3 });
  assert.equal(testStatus(finishWeeks(r, 2), s).due, true);
  assert.equal(testStatus(finishWeeks(r, 6), [...s, score(r, 7, 6)]).next, 9);
  const done = finishWeeks(r, 8);
  assert.equal(currentWeek(done), 9);
  assert.deepEqual(testStatus(done, [...s, score(r, 7, 6)]), { due: true, first: false, next: null });
  assert.equal(testStatus(done, [score(r, 9, 8)]).due, false);
});

test('changes compare first and latest scores from this program only', () => {
  const r = generateRegimen(base, undefined, 1);
  const other = { ...score(r, 1, 99), id: 'old', regimenId: 'other' };
  const c = testChanges(r, [score(r, 3, 9), other, score(r, 1, 5), score(r, 2, 12), score(r, 1, 30, 'toe-taps')]);
  assert.deepEqual(c.map((x) => [x.test.id, x.start, x.latest, x.best]), [['juggles', 5, 9, 12], ['toe-taps', 30, null, 30]]);
});

test('camera trends ignore checks from before the program', () => {
  const r = { ...generateRegimen({ ...base, weeks: 26 }, undefined, 1), createdAt: 100 };
  const f = (finishedAt: number, s: number) => ({ id: `${finishedAt}`, exerciseId: 'squat', date: '', finishedAt, seconds: 30, reps: 1, score: s, issues: [] }) as FormCheckLog;
  assert.deepEqual(formTrends(r, [f(50, 10), f(300, 80), f(200, 60)]), [{ exerciseId: 'squat', start: 60, latest: 80 }]);
  assert.deepEqual(formTrends(r, [f(50, 10), f(200, 60)]), []);
});
