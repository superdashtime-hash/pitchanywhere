import assert from 'node:assert/strict';
import { test } from 'node:test';

import { packPaint, readSignal, shareCamera, watchCamera, type CameraLink, type CameraSignal } from '@/lib/cast/camera';
import { relayKeys, seal, toBase64, unseal } from '@/lib/cast/relay';

test('only the TV the pictures are for can open them', async () => {
  const [phone, tv, other] = await Promise.all([relayKeys(), relayKeys(), relayKeys()]);
  const frames = [0, 240].map((at) => ({ at, jpeg: crypto.getRandomValues(new Uint8Array(9000)), paint: packPaint({ good: true }) }));
  const data = await seal(await phone.shared(tv.mine), frames);
  assert.deepEqual(await unseal(await tv.shared(phone.mine), data), frames);
  assert.equal(await unseal(await other.shared(phone.mine), data), null);
  assert.equal(await unseal(await tv.shared(phone.mine), 'rubbish'), null);
  assert.equal(data.includes(toBase64(frames[0].jpeg).slice(0, 40)), false);
});

/** Phone and TV over a database that remembers the last signal of each kind, with WebRTC that never connects. */
async function run(relay: boolean) {
  const g = globalThis as unknown as Record<string, unknown>;
  const before = { RTCPeerConnection: g.RTCPeerConnection, document: g.document };
  g.RTCPeerConnection = class {
    connectionState = 'new';
    iceGatheringState = 'complete';
    localDescription = { sdp: 'v=0' };
    createDataChannel = () => ({ readyState: 'connecting' });
    addTrack() {}
    close() {}
    createOffer = async () => ({});
    createAnswer = async () => ({});
    setLocalDescription = async () => {};
    setRemoteDescription = async () => {};
  };
  const picture = 'data:image/jpeg;base64,' + toBase64(new Uint8Array(5000).fill(7));
  g.document = {
    createElement: (tag: string) => (tag === 'video' ? { readyState: 4, videoWidth: 480, videoHeight: 640, play: async () => {} } : { getContext: () => ({ drawImage() {} }), toDataURL: () => picture }),
  };
  const docs = new Map<string, unknown>();
  const listeners = { phone: new Set<(s: CameraSignal) => void>(), tv: new Set<(s: CameraSignal) => void>() };
  const link = (side: 'phone' | 'tv'): CameraLink => ({
    relay: side === 'phone' && relay,
    send(s) {
      const raw = JSON.parse(JSON.stringify(s)) as unknown;
      if (s.rtc === 'stop') docs.clear();
      else docs.set(s.rtc, raw);
      const read = readSignal(raw);
      if (read) listeners[side === 'phone' ? 'tv' : 'phone'].forEach((l) => l(read));
    },
    listen(on) {
      listeners[side].add(on);
      return () => listeners[side].delete(on);
    },
  });
  const stills: (string | null)[] = [];
  const troubles: (string | null)[] = [];
  let paints = 0;
  const end = watchCamera(link('tv'), { stream() {}, still: (s) => stills.push(s), paint: () => paints++, trouble: (t) => troubles.push(t) });
  const share = shareCamera({ getVideoTracks: () => [] } as unknown as MediaStream, link('phone'));
  share.paint({ good: true });
  await new Promise((r) => setTimeout(r, 6500));
  const relayed = docs.has('relay');
  const shown = stills.filter((s) => s === picture).length;
  share.stop();
  const last = stills.at(-1);
  end();
  Object.assign(g, before);
  return { relayed, shown, paints, troubles, last, left: docs.size };
}

test('a TV that cannot be reached gets encrypted stills, and they are gone afterwards', async () => {
  const r = await run(true);
  assert.equal(r.relayed, true);
  assert.ok(r.shown >= 6, String(r.shown));
  assert.ok(r.paints >= 6);
  assert.equal(r.troubles.at(-1), null);
  assert.equal(r.last, null);
  assert.equal(r.left, 0);
});

test('nothing goes through the database unless the player allows it', async () => {
  const r = await run(false);
  assert.equal(r.relayed, false);
  assert.equal(r.shown, 0);
  assert.ok(r.troubles.includes('hidden'));
});
