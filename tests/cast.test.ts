/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DRILLS } from '@/data/drills';
import { cleanCode, isCode, newCode, prettyCode } from '@/lib/cast/code';
import { CastSender, clockAt, HEARTBEAT_MS, readMessage, type CastMessage, type CastView } from '@/lib/cast/view';

test('TV codes survive typing, and typing mistakes are caught', () => {
  for (let i = 0; i < 300; i++) {
    const code = newCode();
    assert.ok(isCode(code), code);
    assert.ok(/^[A-HJ-NP-Z2-9]{6}$/.test(code), 'matches firestore.rules');
    assert.equal(cleanCode(prettyCode(code).toLowerCase()), code);
    // Any one wrong character.
    for (let k = 0; k < 6; k++) {
      const wrong = code.slice(0, k) + (code[k] === 'A' ? 'B' : 'A') + code.slice(k + 1);
      assert.ok(!isCode(wrong), `${code} → ${wrong}`);
    }
  }
  assert.ok(!isCode('') && !isCode('ABC') && !isCode('ABC10O'));
});

const live = (ms: number, running = true, count = 0): CastView => ({ kind: 'live', title: 'Toe Taps', clock: { ms, running, total: 30_000 }, big: { value: String(count), label: 'taps' } });

/** Plays a screen that redraws every 100 ms and returns what was sent. */
function play(gapMs: number, secs: number, view: (t: number) => CastView) {
  const sent: CastMessage[] = [];
  const sender = new CastSender((m) => sent.push(m), gapMs);
  for (let t = 0; t <= secs * 1000; t += 100) sender.show(view(t), t);
  return sent;
}

test('a running clock costs one message per heartbeat, not one per second', () => {
  const sent = play(1200, 29, (t) => live(30_000 - t));
  assert.deepEqual(sent.map((m) => m.at), [0, HEARTBEAT_MS, 2 * HEARTBEAT_MS]);
});

test('pausing, skipping and counting are sent, spaced out, and the last one always arrives', () => {
  const paused = play(1200, 10, (t) => (t < 5000 ? live(30_000 - t) : live(25_000, false)));
  assert.equal(paused[1].at, 5000);
  assert.equal(paused[1].view.clock?.running, false);

  const skipped = play(1200, 9, (t) => live(t < 5000 ? 30_000 - t : 35_000 - t));
  assert.deepEqual(skipped.map((m) => m.view.clock?.ms), [30_000, 30_000]);

  const counted = play(1200, 9, (t) => live(30_000 - t, true, Math.min(20, Math.floor(t / 250))));
  assert.ok(counted.every((m, i) => i === 0 || m.at - counted[i - 1].at >= 1200));
  assert.equal(counted[counted.length - 1].view.big?.value, '20');
});

test('the TV clock agrees with the phone between messages', () => {
  const sent = play(1200, 29, (t) => live(30_000 - t));
  const clock = sent[0].view.clock!;
  assert.equal(clockAt(clock, 9_000), 21_000);
  assert.equal(clockAt(clock, 99_000), 0);
  assert.equal(clockAt({ ms: 1000, running: true, up: true }, 2500), 3500);
  assert.equal(clockAt({ ms: 1000, running: false }, 2500), 1000);
});

test('a view comes through unchanged, and rubbish does not come through', () => {
  const view: CastView = {
    kind: 'live', title: 'Toe Taps', eyebrow: 'Drill 1 of 2', phase: 'WORK', tone: 'go', clock: { ms: 1, running: true, up: false, total: 2 },
    big: { value: '3', label: 'taps' }, stats: [{ label: 'a', value: 'b' }], cue: { text: 'Soft feet', fix: true }, drillId: 'x', lines: ['1. Go'],
  };
  assert.deepEqual(readMessage(JSON.stringify({ at: 5, view })), { at: 5, view });
  for (const bad of [null, 'hello', '{', 4, [], {}, { at: 1 }, { at: 1, view: { kind: 'nope' } }, { at: 'x', view }, { view }]) assert.equal(readMessage(bad), null);
  const odd = readMessage({ at: 1, view: { kind: 'live', title: 'x'.repeat(999), clock: { ms: Infinity }, stats: [1, { value: 2 }], lines: [{}, 'ok'], cue: { text: {} } } });
  assert.deepEqual(odd?.view, { kind: 'live', title: 'x'.repeat(80), eyebrow: undefined, phase: undefined, tone: undefined, clock: undefined, big: undefined, stats: [], cue: undefined, drillId: undefined, lines: ['ok'] });
});

test('every drill fits in a message and keeps its whole text', () => {
  for (const d of DRILLS) {
    const view: CastView = { kind: 'drill', title: d.name, drillId: d.id, lines: d.cues.map((c, i) => `${i + 1}. ${c}`), cue: { text: d.substitutionTip } };
    const json = JSON.stringify({ at: 1, view });
    assert.ok(new TextEncoder().encode(json).length < 6000, d.id);
    const back = readMessage(json)!.view;
    assert.equal(back.title, d.name);
    assert.equal(back.drillId, d.id);
    assert.equal(back.cue?.text, d.substitutionTip, d.id);
    assert.deepEqual(back.lines, view.lines, d.id);
  }
});
