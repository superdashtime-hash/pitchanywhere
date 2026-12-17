import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BallColor, type Pixels } from '@/lib/ball/color';
import { finishScan, readScan, scanColours, scanRadius, scanShot, SCAN_CIRCLE, type ScanShot } from '@/lib/ball/scan';
import { readCameraSettings } from '@/lib/pose/cameraOptions';

/** A 320×240 picture: an orange and white ball of radius r at (bx, by) on a green and grey room. */
function room(bx: number, by: number, r: number, turn = 0): Pixels {
  const w = 320;
  const h = 240;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - bx, y - by);
      let c: [number, number, number];
      if (d <= r) c = Math.floor(((Math.atan2(y - by, x - bx) + turn) / Math.PI) * 3) % 2 ? [250, 120, 20] : [245, 245, 245];
      else if (y > 170) c = [40, 140, 50]; // grass
      else c = x % 40 < 20 ? [90, 90, 100] : [120, 110, 100]; // wall
      const i = (y * w + x) * 4;
      data.set([...c, 255], i);
    }
  return { data, width: w, height: h };
}

const held = (turn: number) => room(160, 120, SCAN_CIRCLE * 240 * 0.9, turn);

test('ball scan: three looks make a scan that finds the ball anywhere, lying still', () => {
  const shots: ScanShot[] = [];
  for (const turn of [0, 0.5, 1]) {
    const got = scanShot(held(turn));
    assert.ok(got.ok, got.ok ? '' : got.reason);
    shots.push(got.shot);
  }
  const done = finishScan(shots, 'five', 1);
  assert.ok(done.ok, done.ok ? '' : done.reason);
  assert.equal(scanRadius(done.scan), 0.11);

  // Through storage, as the settings keep it.
  const back = readCameraSettings(JSON.parse(JSON.stringify({ ballScan: done.scan }))).ballScan;
  assert.ok(back);
  const color = new BallColor();
  const { ball, around } = scanColours(back);
  color.load(ball, around);
  assert.ok(color.usable, `contrast ${color.contrast.toFixed(2)}`);
  // Far away on the grass, small, in a picture never seen before.
  const spot = color.findAll(room(250, 190, 9), 9, undefined, null, 1)[0];
  assert.ok(spot && Math.hypot(spot.x - 250, spot.y - 190) < 4, JSON.stringify(spot));
});

test('ball scan: says what went wrong', () => {
  const far = scanShot(room(160, 120, 12));
  assert.ok(!far.ok);
  // A ball the colour of the wall can't be told from it.
  const grey: Pixels = room(160, 120, 48);
  for (let i = 0; i < grey.data.length; i += 4) grey.data.set([100, 100, 100], i);
  const got = scanShot(grey);
  const done = got.ok ? finishScan([got.shot], 'four', 1) : got;
  assert.ok(!done.ok);
});

test('ball scan: anything odd in storage is no scan', () => {
  for (const bad of [null, 5, {}, { ball: [[1, 0.5]], around: [[2, 0.5]], size: 'huge', at: 1 }, { ball: [[999, 0.5]], around: [[2, 0.5]], size: 'five', at: 1 }])
    assert.equal(readScan(bad), null);
  assert.equal(readCameraSettings({ ballScan: 'x' }).ballScan, null);
});
