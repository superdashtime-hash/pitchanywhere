import assert from 'node:assert/strict';
import { test } from 'node:test';

import { packPaint, readSignal, shareCamera, watchCamera, type CameraLink, type CameraSignal } from '@/lib/cast/camera';
import { relayKeys, seal, sealPart, toBase64, unseal, unsealPart } from '@/lib/cast/relay';
import { nextBits, playVideo, videoSize, type VideoPart } from '@/lib/cast/video';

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
  const end = watchCamera(link('tv'), { stream() {}, still: (s) => stills.push(s), frame() {}, paint: () => paints++, trouble: (t) => troubles.push(t) });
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

test('a video frame survives the trip, and only for its TV', async () => {
  const [phone, tv, other] = await Promise.all([relayKeys(), relayKeys(), relayKeys()]);
  const part: VideoPart = { n: 7, key: true, at: 1234, paint: packPaint({ good: true }), bytes: crypto.getRandomValues(new Uint8Array(3000)) };
  const data = await sealPart(await phone.shared(tv.mine), part);
  assert.deepEqual(await unsealPart(await tv.shared(phone.mine), data), part);
  assert.equal(await unsealPart(await other.shared(phone.mine), data), null);
});

test('video keeps its shape and follows the connection', () => {
  assert.deepEqual(videoSize(480, 640), { w: 480, h: 640 });
  assert.deepEqual(videoSize(1280, 720), { w: 640, h: 368 });
  assert.ok(nextBits(600_000, 30, 20) < 600_000);
  assert.ok(nextBits(600_000, 60, 0) > 600_000);
  assert.equal(nextBits(150_000, 1, 50), 150_000);
});

test('after a missing frame the TV waits for one that stands by itself', async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const before = { VideoDecoder: g.VideoDecoder, EncodedVideoChunk: g.EncodedVideoChunk };
  g.EncodedVideoChunk = class {
    timestamp: number;
    constructor(o: { timestamp: number }) {
      this.timestamp = o.timestamp;
    }
  };
  g.VideoDecoder = class {
    state = 'unconfigured';
    o: { output(f: unknown): void };
    constructor(o: { output(f: unknown): void }) {
      this.o = o;
    }
    configure() {
      this.state = 'configured';
    }
    decode(c: { timestamp: number }) {
      this.o.output({ timestamp: c.timestamp, close() {} });
    }
    close() {
      this.state = 'closed';
    }
  };
  const shown: number[] = [];
  const player = playVideo((f) => shown.push(f.timestamp / 1000));
  const push = (n: number, key = false) => player.push({ n, key, at: n, paint: null, bytes: new Uint8Array(1) });
  push(4); // Joined halfway.
  push(5, true);
  push(6);
  push(3, true); // Left over from before.
  push(8); // 7 is missing.
  push(9);
  push(10, true);
  push(11);
  await new Promise((r) => setTimeout(r, 300));
  player.stop();
  Object.assign(g, before);
  assert.deepEqual(shown, [5, 6, 10, 11]);
});
