import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CAMERA_DEFAULTS, readCameraSettings, videoConstraints, zoomLevel } from '@/lib/pose/cameraOptions';

test('odd or missing camera settings fall back to the defaults', () => {
  for (const bad of [null, 'x', 5, {}, { facing: 'up', zoom: 3, mirror: 'no', deviceId: 7 }]) assert.deepEqual(readCameraSettings(bad), CAMERA_DEFAULTS);
  const mine = { facing: 'environment', deviceId: 'abc', quality: 'sharp', zoom: 'wide', mirror: false, skeleton: false, ball: false, ballScan: null } as const;
  assert.deepEqual(readCameraSettings(JSON.parse(JSON.stringify(mine))), mine);
});

test('an exact camera wins over front or back', () => {
  assert.equal(videoConstraints(CAMERA_DEFAULTS).facingMode, 'user');
  const exact = videoConstraints({ ...CAMERA_DEFAULTS, deviceId: 'abc' });
  assert.deepEqual(exact.deviceId, { exact: 'abc' });
  assert.equal(exact.facingMode, undefined);
});

test('zoom stays within what the camera can do', () => {
  assert.equal(zoomLevel('wide', { min: 0.5, max: 8 }, 1), 0.5);
  assert.equal(zoomLevel('normal', { min: 0.5, max: 8 }, 1), 1);
  assert.equal(zoomLevel('close', { min: 100, max: 150 }, 100), 150);
});
