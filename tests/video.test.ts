import assert from 'node:assert/strict';
import { test } from 'node:test';

import { gapsIn, missingIn } from '@/lib/video/build';
import { bytesText, fileName, groupVideos, PART_MS, partFrom, readConsent, videoBitrate, videosOf, type VideoInfo } from '@/lib/video/library';

const video = (over: Partial<VideoInfo>): VideoInfo => ({ id: 'a', source: 'workout', title: 'High Knees', kind: 'run', group: 'g', groupTitle: 'Session', at: 0, ms: 30_000, bytes: 5e6, type: 'video/mp4', ...over });

test('consent: only a clear yes counts, anything else asks again', () => {
  assert.equal(readConsent(null), null);
  assert.equal(readConsent({ answer: true, at: 1 }), null);
  assert.equal(readConsent({ answer: 'yes' }), null);
  assert.deepEqual(readConsent({ answer: 'yes', at: 5, who: 'guardian', extra: 1 }), { answer: 'yes', at: 5, who: 'guardian' });
  assert.deepEqual(readConsent({ answer: 'no', at: 5, who: 'someone' }), { answer: 'no', at: 5 });
});

test('videos of one session stay together, newest session first', () => {
  const groups = groupVideos([video({ id: '2', at: 20 }), video({ id: '9', group: 'h', groupTitle: 'Later', at: 90 }), video({ id: '1', at: 10 })]);
  assert.deepEqual(groups.map((g) => [g.title, g.videos.map((v) => v.id), g.bytes]), [['Later', ['9'], 5e6], ['Session', ['1', '2'], 1e7]]);
  assert.deepEqual(groupVideos([]), []);
});

test('the 3D part: standing tall is used when it comes right before, and long videos are cut', () => {
  assert.deepEqual(partFrom({ ms: 35_000, standUntil: 5000 }), { from: 3200, to: 25_000, standUntil: 5000 });
  assert.deepEqual(partFrom({ ms: 35_000, standUntil: 5000 }, 12_000), { from: 12_000, to: 32_000 });
  assert.deepEqual(partFrom({ ms: 10_000 }), { from: 0, to: 10_000 });
  const end = partFrom({ ms: 60_000 }, 59_900); // Too close to the end to be worth anything.
  assert.ok(end.to - end.from >= 3000 && end.to === 60_000);
  assert.ok(partFrom({ ms: 90_000 }, 30_000).to - 30_000 === PART_MS);
});

test('sizes and file names make sense to people', () => {
  assert.deepEqual([0, 300, 45_000, 2_340_000, 84e6, 1.26e9].map(bytesText), ['0 KB', '1 KB', '45 KB', '2.3 MB', '84 MB', '1.3 GB']);
  assert.match(fileName(video({ title: 'Toe taps, set 2', at: new Date(2026, 11, 6, 12).getTime() })), /^pitchanywhere-toe-taps-set-2-2026-12-06\.mp4$/);
  assert.match(fileName(video({ title: 'Ø', type: 'video/webm;codecs=vp8' })), /^pitchanywhere-.+\.webm$/);
  assert.ok(videoBitrate(640, 480) < 1.4e6 && videoBitrate(1280, 720) <= 3e6 && videoBitrate(160, 120) >= 9e5);
});

test('pictures a slow screen skipped are found again', () => {
  const all = Array.from({ length: 90 }, (_, i) => i * 33.3);
  assert.equal(missingIn(all, 0, 90 * 33.3).times.length, 0);
  const kept = all.filter((_, i) => i % 9 < 2 || i === 40); // Mostly skipped, with a few neighbours.
  const { step, times } = missingIn(kept, 0, 90 * 33.3);
  assert.ok(Math.abs(step - 33.3) < 0.5);
  assert.equal(times.length, all.length - kept.length);
  assert.ok(times.every((t) => all.some((a) => Math.abs(a - t) < 2)));
  assert.ok(Math.abs(missingIn([], 0, 3330).times.length - 100) <= 1);
  assert.equal(gapsIn(all), 0);
});

test('players only see their own videos, and those of deleted players', () => {
  const all = [video({ id: 'old' }), video({ id: 'kai', profile: 'p1' }), video({ id: 'gone', profile: 'p9' })];
  const ids = (player: string, players: string[]) => videosOf(all, player, players).map((v) => v.id);
  assert.deepEqual(ids('main', ['main', 'p1']), ['old', 'gone']);
  assert.deepEqual(ids('p1', ['main', 'p1']), ['kai', 'gone']);
  assert.deepEqual(ids('p1', ['p1']), ['old', 'kai', 'gone']); // The first player was deleted.
});
