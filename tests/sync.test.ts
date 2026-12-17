/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { SyncedData } from '@/hooks/useAppState';
import { mergeData, type CloudSnapshot } from '@/lib/cloudSync';
import { EMPTY_PROGRESS } from '@/lib/progress';
import { generateRegimen, resizeRegimen } from '@/lib/trainer';
import type { Assessment, SessionLog } from '@/lib/types';

const a: Assessment = {
  takenAt: 1, experience: 'new', age: 'adult', position: 'unsure', goals: ['juggling'], juggles: '0-5', weakFoot: 1,
  fitness: 'low', daysPerWeek: 2, minutes: 10, space: 'hallway', equipment: [],
};
const log = (id: string, t: number): SessionLog => ({
  id, date: '2026-01-01', finishedAt: t, seconds: 60, xp: 10, reps: 0, drillIds: [], categories: [], usedSoftBall: false, usedWall: false,
});
const local = (over: Partial<SyncedData> = {}): SyncedData => ({
  progress: { ...EMPTY_PROGRESS, sessions: [log('a', 1), log('b', 3)], favorites: ['x'] },
  setup: { space: 'living', equipment: [], minutes: 15, focus: [], challenge: 'balanced' },
  settings: { sound: true, voice: false, seenIntro: true, camera: true, tvCamera: true, tvRelay: false },
  trainer: { profile: null, regimen: null },
  ...over,
});

test('signing in on a fresh cloud keeps everything on the device', () => {
  const l = local();
  const m = mergeData(l, { doc: null, sessions: [], formChecks: [] });
  assert.deepEqual(m.progress.sessions.map((s) => s.id), ['a', 'b']);
  assert.deepEqual(m.setup, l.setup);
});

test('sessions and favourites are unions; cloud restores setup and coach', () => {
  const regimen = generateRegimen(a, 'Kai', 5);
  const cloud: CloudSnapshot = {
    doc: {
      schema: 1, updatedAt: 9, setup: { space: 'park', equipment: ['ball'], minutes: 30, focus: [], challenge: 'hard' },
      settings: { sound: false, voice: true, seenIntro: true, camera: true, tvCamera: true, tvRelay: false }, trainer: { profile: { name: 'Kai', assessments: [a] }, regimen },
      favorites: ['y'], completedChallenges: ['c1'],
    },
    sessions: [log('b', 3), log('c', 2)],
    formChecks: [],
  };
  const m = mergeData(local(), cloud);
  assert.deepEqual(m.progress.sessions.map((s) => s.id), ['a', 'c', 'b']);
  assert.deepEqual(m.progress.favorites.sort(), ['x', 'y']);
  assert.deepEqual(m.progress.completedChallenges, ['c1']);
  assert.equal(m.setup.space, 'park');
  assert.equal(m.settings.voice, true);
  assert.equal(m.trainer.profile?.name, 'Kai');
});

test('a setting changed here but not sent yet survives a restart; the rest follows the account', () => {
  const mine = local({ settings: { ...local().settings, tvRelay: true } });
  const agreed = { setup: local().setup, settings: local().settings };
  const cloud: CloudSnapshot = {
    doc: { schema: 1, updatedAt: 1, setup: { ...local().setup, minutes: 30 }, settings: { ...local().settings, voice: true }, trainer: local().trainer, favorites: [], completedChallenges: [] },
    sessions: [], formChecks: [],
  };
  const m = mergeData(mine, cloud, agreed);
  assert.equal(m.settings.tvRelay, true);
  assert.equal(m.settings.voice, true);
  assert.equal(m.setup.minutes, 30);
  assert.equal(mergeData(mine, cloud).settings.tvRelay, false);
});

test('same program on two devices keeps completed days from both', () => {
  const r = generateRegimen(a, undefined, 7);
  const mine = { ...r, days: r.days.map((d, i) => (i === 0 ? { ...d, completedAt: 100 } : d)) };
  const theirs = { ...r, days: r.days.map((d, i) => (i === 1 ? { ...d, completedAt: 200, cameraDoneAt: 201 } : d)) };
  const profile = { assessments: [a] };
  const m = mergeData(local({ trainer: { profile, regimen: mine } }), {
    doc: { schema: 1, updatedAt: 1, setup: local().setup, settings: local().settings, trainer: { profile, regimen: theirs }, favorites: [], completedChallenges: [] },
    sessions: [], formChecks: [],
  });
  assert.equal(m.trainer.regimen?.days[0].completedAt, 100);
  assert.equal(m.trainer.regimen?.days[1].completedAt, 200);
  assert.equal(m.trainer.regimen?.days[1].cameraDoneAt, 201);
});

test('a length change on one device is not undone by another', () => {
  const r = { ...generateRegimen(a, undefined, 7), createdAt: 1 };
  const theirs = resizeRegimen(r, 104, a);
  const mine = { ...r, days: r.days.map((d, i) => (i === 0 ? { ...d, completedAt: 100 } : d)) };
  const profile = { assessments: [a] };
  const m = mergeData(local({ trainer: { profile, regimen: mine } }), {
    doc: { schema: 1, updatedAt: 1, setup: local().setup, settings: local().settings, trainer: { profile, regimen: theirs }, favorites: [], completedChallenges: [] },
    sessions: [], formChecks: [],
  });
  assert.equal(m.trainer.regimen?.weeks, 104);
  assert.equal(m.trainer.regimen?.days[0].completedAt, 100);
});

test('skill test scores from two devices are combined', () => {
  const r = generateRegimen(a, undefined, 7);
  const score = (id: string, takenAt: number) => ({ id, testId: 'juggles', value: 5, takenAt, regimenId: r.id, week: 1 });
  const m = mergeData(local({ trainer: { profile: { assessments: [a], tests: [score('x', 2)] }, regimen: r } }), {
    doc: { schema: 1, updatedAt: 1, setup: local().setup, settings: local().settings, trainer: { profile: { assessments: [a, a], tests: [score('x', 2), score('y', 1)] }, regimen: r }, favorites: [], completedChallenges: [] },
    sessions: [], formChecks: [],
  });
  assert.deepEqual(m.trainer.profile?.tests?.map((t) => t.id), ['y', 'x']);
  assert.equal(m.trainer.profile?.assessments.length, 2);
});

test('customization syncs: a phone updated first does not lose it to an older one', () => {
  const look = { theme: 'light', accent: 'blue', text: 'normal', motion: true } as const;
  const old = local();
  const cloud = (settings: SyncedData['settings']): CloudSnapshot => ({
    doc: { schema: 1, updatedAt: 9, setup: old.setup, settings, trainer: old.trainer, favorites: [], completedChallenges: [] }, sessions: [], formChecks: [],
  });
  // Nothing about it in the cloud yet: the device's own choice stays.
  assert.deepEqual(mergeData(local({ settings: { ...old.settings, look } }), cloud(old.settings), old).settings.look, look);
  // A second device that still has the standard look takes over the one from the cloud.
  const standard = { ...look, theme: 'night', accent: 'green' } as const;
  assert.deepEqual(mergeData(local({ settings: { ...old.settings, look: standard } }), cloud({ ...old.settings, look }), old).settings.look, look);
});
