/**
 * The camera picture on the TV. The video goes straight from the phone to the TV (WebRTC). The two only need to swap one message each way to find each other: an offer from the
 * phone and an answer from the TV. The skeleton and ball are sent as numbers and drawn on the TV, so the phone has no
 * second picture to make.
 *
 * Some browsers and VPNs block WebRTC. A link that stays on this device or its own cast connection (`frames`) then carries
 * video or stills instead. For a TV code there is no such link, so if the player allows it (`relay`) they go through a
 * database, encrypted: see relay.ts. The TV asks for them when the direct way doesn't work. Video (video.ts) needs a
 * recent browser on both sides; stills always work.
 */
import { fromBase64, relayKeys, seal, sealPart, toBase64, unseal, unsealPart, type RelayFrame, type RelayKeys } from '@/lib/cast/relay';
import { canPlayVideo, canSendVideo, playVideo, sendVideo } from '@/lib/cast/video';
import type { Landmark } from '@/lib/pose/geometry';

export type CameraSignal =
  | { rtc: 'offer'; id: string; sdp: string }
  | { rtc: 'answer'; id: string; tv: string; sdp: string }
  | { rtc: 'stop' }
  | { rtc: 'frame'; img: string; paint: string }
  /** The TV wants encrypted pictures; `key` is its public key. Its name ends in VIDEO_TV when it can play video. */
  | { rtc: 'ask'; tv: string; key: string }
  /** A batch of them for that TV, with the phone's public key. */
  | { rtc: 'relay'; to: string; key: string; n: number; data: string }
  /** One frame of video, likewise. */
  | { rtc: 'video'; to: string; key: string; n: number; data: string };

/** Carries signals between phone and TV, whichever way they are linked. `listen` returns a function that stops it. */
export interface CameraLink {
  /** May resolve once the signal has gone out. For video it rejects when that doesn't work. */
  send(s: CameraSignal): void | Promise<void>;
  listen(onSignal: (s: CameraSignal) => void): () => void;
  /** Whether pictures may go over this link itself. Never for links through a server. */
  frames?: boolean;
  /** Whether the player allows encrypted pictures through the database. Phone side only. */
  relay?: boolean;
  /** Whether this link is quick enough for video. Phone side only. */
  video?: boolean;
}

interface BallSpot {
  t: number;
  x: number;
  y: number;
  r: number;
}
interface BallHit {
  t: number;
  x: number;
  y: number;
  area: string;
}

/** What to draw over one frame. */
export interface Paint {
  pose?: Landmark[];
  good: boolean;
  ball?: { trail: BallSpot[]; bursts: BallHit[]; t: number; seen: boolean };
  /** False when the player turned the mirror off. */
  mirror?: boolean;
}

/** Keep in step with firestore.rules. */
const RELAY_MAX = 400_000;

/** Marks the name of a TV that can play video. Older phones just see a name. */
const VIDEO_TV = '.v';

const str = (x: unknown, max: number): x is string => typeof x === 'string' && x.length > 0 && x.length <= max;

export function readSignal(raw: unknown): CameraSignal | null {
  let x = raw;
  if (typeof raw === 'string') {
    try {
      x = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof x !== 'object' || x === null) return null;
  const s = x as Record<string, unknown>;
  if (s.rtc === 'stop') return { rtc: 'stop' };
  if (s.rtc === 'frame') return str(s.img, 400_000) && s.img.startsWith('data:image/jpeg;base64,') && str(s.paint, 20_000) ? { rtc: 'frame', img: s.img, paint: s.paint } : null;
  if (s.rtc === 'ask') return str(s.tv, 40) && str(s.key, 200) ? { rtc: 'ask', tv: s.tv, key: s.key } : null;
  if (s.rtc === 'relay' || s.rtc === 'video') return str(s.to, 40) && str(s.key, 200) && typeof s.n === 'number' && str(s.data, RELAY_MAX) ? { rtc: s.rtc, to: s.to, key: s.key, n: s.n, data: s.data } : null;
  if (!str(s.id, 40) || !str(s.sdp, 20_000)) return null;
  if (s.rtc === 'offer') return { rtc: 'offer', id: s.id, sdp: s.sdp };
  if (s.rtc === 'answer' && str(s.tv, 40)) return { rtc: 'answer', id: s.id, tv: s.tv, sdp: s.sdp };
  return null;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export function packPaint(p: Paint): string {
  return JSON.stringify([
    p.good ? 1 : 0,
    p.pose?.flatMap((l) => [round(l.x), round(l.y), round(l.visibility ?? 1)]) ?? 0,
    p.ball ? [Math.round(p.ball.t), p.ball.seen ? 1 : 0, p.ball.trail.map((b) => [Math.round(b.t), round(b.x), round(b.y), round(b.r)]), p.ball.bursts.map((b) => [Math.round(b.t), round(b.x), round(b.y), b.area])] : 0,
    p.mirror === false ? 0 : 1,
  ]);
}

const nums = (x: unknown, n: number): x is number[] => Array.isArray(x) && x.length >= n && x.slice(0, n).every((v) => typeof v === 'number');

export function unpackPaint(raw: unknown): Paint | null {
  if (typeof raw !== 'string') return null;
  try {
    const [good, pose, ball, mirror] = JSON.parse(raw) as unknown[];
    const out: Paint = { good: good === 1 };
    if (mirror === 0) out.mirror = false;
    if (nums(pose, 99)) out.pose = Array.from({ length: 33 }, (_, i) => ({ x: pose[i * 3], y: pose[i * 3 + 1], z: 0, visibility: pose[i * 3 + 2] }));
    if (Array.isArray(ball)) {
      const [t, seen, trail, bursts] = ball as unknown[];
      if (typeof t === 'number' && Array.isArray(trail) && Array.isArray(bursts)) {
        out.ball = {
          t,
          seen: seen === 1,
          trail: trail.slice(-90).flatMap((b) => (nums(b, 4) ? [{ t: b[0], x: b[1], y: b[2], r: b[3] }] : [])),
          bursts: bursts.slice(-4).flatMap((b) => (nums(b, 3) ? [{ t: b[0], x: b[1], y: b[2], area: String((b as unknown[])[3]) }] : [])),
        };
      }
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * Tells each side its address as seen from outside; no video goes there. Some TVs (Edge on Xbox) only give out a hidden
 * local name that phones can't look up, so without this there is nothing to connect to.
 */
const RTC: RTCConfiguration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

const name = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);

/** Both sides send their description once, complete with addresses, instead of a trickle of small messages. */
function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => pc.iceGatheringState === 'complete' && done();
    const timer = setTimeout(done, 2500);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

/** Without a single address in it, the browser is keeping them to itself and no connection can be made. */
const hasAddress = (sdp: string) => sdp.includes('a=candidate:');

const FRAME_MS = 110;
/** Give the real video this long before sending stills. */
const FRAMES_AFTER_MS = 2000;
const FRAME_SIZE = 640;

/** Through the database each batch costs a write, so: small pictures, several at once. */
const RELAY_BATCH_MS = 1200;
const RELAY_FRAME_MS = 240;
const RELAY_SIZE = 400;

/** Takes a small picture of the stream now and then. */
function stills(stream: MediaStream, size: number, quality: number): { take(): string | null; stop(): void } {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  video.play().catch(() => {});
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  return {
    take() {
      if (!ctx || video.readyState < 2 || !video.videoWidth) return null;
      const k = Math.min(1, size / Math.max(video.videoWidth, video.videoHeight));
      const w = Math.round(video.videoWidth * k);
      const h = Math.round(video.videoHeight * k);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.drawImage(video, 0, 0, w, h);
      return canvas.toDataURL('image/jpeg', quality);
    },
    stop() {
      video.srcObject = null;
    },
  };
}

/** Phone side. Offers the picture until a TV takes it, and again when the TV reloads or the connection drops. */
export function shareCamera(stream: MediaStream, link: CameraLink): { paint(p: Paint): void; stop(): void } {
  let pc: RTCPeerConnection | null = null;
  let channel: RTCDataChannel | null = null;
  let id = '';
  let answeredBy = '';
  let failures = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastPaint: Paint = { good: false };

  /** The TV that asked for encrypted pictures. */
  let viewer: { asked: string; to: string; mine: string; key: CryptoKey } | null = null;
  let video: ReturnType<typeof sendVideo> | null = null;
  let videoBroken = false;
  let painted: Paint | null = null;
  let keys: Promise<RelayKeys> | null = null;
  const relayTo = async (to: string, asked: string) => {
    try {
      keys ??= relayKeys();
      const k = await keys;
      viewer = { asked, to, mine: k.mine, key: await k.shared(asked) };
    } catch {
      // Not a key, or a browser without encryption: no picture.
      return;
    }
    if (video) video.key();
    else if (link.video && to.endsWith(VIDEO_TV) && !videoBroken && (await canSendVideo()) && !stopped && !video) startVideo();
  };
  const startVideo = () => {
    // Encrypting takes a different time for each frame, but they have to leave in order.
    let last: Promise<unknown> = Promise.resolve();
    try {
      video = sendVideo(stream, {
        wanted: () => pc?.connectionState !== 'connected',
        paint() {
          if (painted === lastPaint) return null;
          painted = lastPaint;
          return packPaint(lastPaint);
        },
        send(part) {
          const to = viewer!;
          const sealed = last.then(() => sealPart(to.key, part));
          last = sealed.catch(() => {});
          return sealed.then((data) => (stopped ? undefined : link.send({ rtc: 'video', to: to.to, key: to.mine, n: part.n, data })));
        },
        failed() {
          // Stills take over.
          videoBroken = true;
          video = null;
        },
      });
    } catch {
      videoBroken = true;
    }
  };

  const again = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void offer(), ms);
  };

  const offer = async () => {
    if (stopped) return;
    clearTimeout(timer);
    pc?.close();
    pc = null;
    try {
      const mine = new RTCPeerConnection(RTC);
      pc = mine;
      id = name();
      answeredBy = '';
      channel = mine.createDataChannel('paint', { ordered: false, maxRetransmits: 0 });
      for (const track of stream.getVideoTracks()) mine.addTrack(track, stream);
      mine.onconnectionstatechange = () => {
        if (pc !== mine || stopped) return;
        if (mine.connectionState === 'connected') {
          failures = 0;
          clearTimeout(timer);
        } else if (mine.connectionState === 'disconnected') again(5000);
        // On networks that keep devices apart it never works, so slow down, but notice when that changes.
        else if (mine.connectionState === 'failed') again(++failures < 3 && !viewer ? 1000 : viewer ? 120_000 : 30_000);
      };
      await mine.setLocalDescription(await mine.createOffer());
      await gathered(mine);
      if (pc === mine && !stopped && mine.localDescription) void link.send({ rtc: 'offer', id, sdp: mine.localDescription.sdp });
    } catch {
      // No WebRTC here. Stills, where the link takes them, or a TV without a picture.
    }
  };

  const unlisten = link.listen((s) => {
    if (s.rtc === 'ask') {
      if ((link.relay || link.frames) && !stopped && viewer?.asked !== s.key) void relayTo(s.tv, s.key);
      return;
    }
    if (s.rtc !== 'answer' || s.id !== id || !pc || stopped) return;
    if (!answeredBy) {
      answeredBy = s.tv;
      pc.setRemoteDescription({ type: 'answer', sdp: s.sdp }).catch(() => again(1000));
    } else if (answeredBy !== s.tv) void offer(); // The TV page was reloaded.
  });
  void offer();

  let camera: ReturnType<typeof stills> | null = null;
  let apartSince = Date.now();
  const frames = link.frames
    ? setInterval(() => {
        if (pc?.connectionState === 'connected') {
          apartSince = Date.now();
          return;
        }
        if (video || Date.now() - apartSince < FRAMES_AFTER_MS) return;
        camera ??= stills(stream, FRAME_SIZE, 0.55);
        const img = camera.take();
        if (img) void link.send({ rtc: 'frame', img, paint: packPaint(lastPaint) });
      }, FRAME_MS)
    : undefined;

  let small: ReturnType<typeof stills> | null = null;
  let batch: RelayFrame[] = [];
  let batchStart = 0;
  let batches = 0;
  let sending = false;
  const relay = link.relay
    ? setInterval(() => {
        if (!viewer || video || pc?.connectionState === 'connected') {
          batch = [];
          return;
        }
        small ??= stills(stream, RELAY_SIZE, 0.5);
        const t = Date.now();
        if (!batch.length) batchStart = t;
        const img = small.take();
        if (img) batch.push({ at: t - batchStart, jpeg: fromBase64(img.slice(img.indexOf(',') + 1)), paint: packPaint(lastPaint) });
        if (t - batchStart < RELAY_BATCH_MS - RELAY_FRAME_MS || !batch.length) return;
        const full = batch;
        batch = [];
        // On a slow connection skip a batch rather than fall behind.
        if (sending) return;
        sending = true;
        const { to, mine, key } = viewer;
        void seal(key, full)
          .then((data) => (stopped || data.length > RELAY_MAX ? undefined : link.send({ rtc: 'relay', to, key: mine, n: ++batches, data })))
          .catch(() => {})
          .finally(() => {
            sending = false;
          });
      }, RELAY_FRAME_MS)
    : undefined;

  return {
    paint(p) {
      lastPaint = p;
      // Old drawings are worthless, so skip rather than queue.
      if (channel?.readyState === 'open' && channel.bufferedAmount < 20_000) channel.send(packPaint(p));
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearInterval(frames);
      clearInterval(relay);
      camera?.stop();
      small?.stop();
      video?.stop();
      unlisten();
      pc?.close();
      void link.send({ rtc: 'stop' });
    },
  };
}

/** Why there is no picture although the phone is sending one. */
export type CameraTrouble = 'unsupported' | 'hidden' | 'unreachable';

/** How long a connection may take before the TV says something is wrong. */
const TROUBLE_MS = 8000;
/** When to ask for another way. On a working network the direct one needs a second or so. */
const ASK_MS = 3000;
/** Without new pictures for this long they have stopped. */
const RELAY_LOST_MS = 8000;

/** TV side. `stream`, `still` and `frame` get null when they have no picture (any more). `frame` must close it. Returns a function that ends it. */
export function watchCamera(
  link: CameraLink,
  on: { stream(s: MediaStream | null): void; still(img: string | null): void; frame(f: VideoFrame | null): void; paint(p: Paint): void; trouble(t: CameraTrouble | null): void },
): () => void {
  const tv = name();
  /** The name pictures through a database are for. */
  let viewer = tv;
  let pc: RTCPeerConnection | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const drop = () => {
    const old = pc;
    pc = null;
    old?.close();
    on.stream(null);
  };
  let keys: Promise<RelayKeys> | null = null;
  let from: { key: string; shared: Promise<CryptoKey> } | null = null;
  let ended = false;
  let silent: ReturnType<typeof setTimeout> | undefined;
  let asking: ReturnType<typeof setTimeout> | undefined;
  let player: ReturnType<typeof playVideo> | null = null;
  const playing = new Set<ReturnType<typeof setTimeout>>();
  const hush = () => {
    clearTimeout(silent);
    playing.forEach(clearTimeout);
    playing.clear();
  };
  /** Nothing but a direct picture any more. */
  const clear = () => {
    hush();
    player?.stop();
    player = null;
    on.still(null);
    on.frame(null);
  };
  /** Since the phone last introduced itself. */
  let asked = false;
  const ask = async () => {
    asked = true;
    try {
      keys ??= relayKeys();
      const { mine } = await keys;
      if (await canPlayVideo()) viewer = tv + VIDEO_TV;
      if (!ended) await link.send({ rtc: 'ask', tv: viewer, key: mine });
    } catch {
      // No encryption in this browser: the message on the screen stays.
    }
  };
  const secret = async (theirs: Promise<RelayKeys>, key: string) => {
    const k = await theirs;
    if (from?.key !== key) {
      from = { key, shared: k.shared(key) };
      // The phone started over, and counts from one again.
      player?.stop();
      player = null;
    }
    return from.shared;
  };
  const expectMore = () => {
    clearTimeout(silent);
    silent = setTimeout(() => {
      clear();
      on.trouble('unreachable');
    }, RELAY_LOST_MS);
  };
  const roll = async (key: string, data: string) => {
    if (!keys) return;
    const part = await unsealPart(await secret(keys, key), data);
    if (!part || ended || pc?.connectionState === 'connected') return;
    player ??= playVideo((frame, paint) => {
      if (ended || pc?.connectionState === 'connected') return frame.close();
      fine();
      on.stream(null);
      on.still(null);
      on.frame(frame);
      const p = unpackPaint(paint);
      if (p) on.paint(p);
      expectMore();
    });
    player.push(part);
  };
  /** Frames have to be opened in the order they came. */
  let rolling: Promise<unknown> = Promise.resolve();
  const play = async (key: string, data: string) => {
    if (!keys) return;
    const frames = await unseal(await secret(keys, key), data);
    if (!frames || ended || pc?.connectionState === 'connected') return;
    fine();
    hush();
    on.stream(null);
    on.frame(null);
    for (const f of frames) {
      const id = setTimeout(() => {
        playing.delete(id);
        on.still(`data:image/jpeg;base64,${toBase64(f.jpeg)}`);
        const p = unpackPaint(f.paint);
        if (p) on.paint(p);
      }, f.at);
      playing.add(id);
    }
    expectMore();
  };
  const fine = () => {
    clearTimeout(timer);
    clearTimeout(asking);
    timer = undefined;
    asking = undefined;
    on.trouble(null);
  };
  const answer = async (id: string, sdp: string) => {
    drop();
    asked = false;
    let reason: CameraTrouble = typeof RTCPeerConnection === 'undefined' ? 'unsupported' : hasAddress(sdp) ? 'unreachable' : 'hidden';
    const report = () => {
      timer = undefined;
      on.trouble(reason);
    };
    // Only the first of several tries starts the clock.
    timer ??= setTimeout(report, reason === 'unreachable' ? TROUBLE_MS : ASK_MS + 1500);
    asking ??= setTimeout(() => void ask(), ASK_MS);
    try {
      const mine = new RTCPeerConnection(RTC);
      pc = mine;
      let stream: MediaStream | null = null;
      mine.ontrack = (e) => {
        stream = e.streams[0] ?? new MediaStream([e.track]);
      };
      mine.ondatachannel = (e) => {
        e.channel.onmessage = (m) => {
          const p = unpackPaint(m.data);
          if (p && pc === mine) on.paint(p);
        };
      };
      mine.onconnectionstatechange = () => {
        if (pc !== mine) return;
        if (mine.connectionState === 'connected') {
          fine();
          clear();
          on.stream(stream);
        } else if (mine.connectionState === 'failed' || mine.connectionState === 'closed') drop();
      };
      await mine.setRemoteDescription({ type: 'offer', sdp });
      await mine.setLocalDescription(await mine.createAnswer());
      await gathered(mine);
      if (pc !== mine || !mine.localDescription) return;
      if (!hasAddress(mine.localDescription.sdp)) reason = 'hidden';
      void link.send({ rtc: 'answer', id, tv, sdp: mine.localDescription.sdp });
    } catch {
      drop();
    }
  };
  const unlisten = link.listen((s) => {
    if (s.rtc === 'offer') void answer(s.id, s.sdp);
    else if (s.rtc === 'frame') {
      if (pc?.connectionState === 'connected') return;
      fine();
      // Stills that come by themselves are only to bridge the wait for video.
      if (!asked) void ask();
      // One that was still on its way when the video started.
      if (player) return;
      on.stream(null);
      on.still(s.img);
      const p = unpackPaint(s.paint);
      if (p) on.paint(p);
    } else if (s.rtc === 'relay') {
      if (s.to === viewer) void play(s.key, s.data).catch(() => {});
    } else if (s.rtc === 'video') {
      if (s.to === viewer) rolling = rolling.then(() => roll(s.key, s.data)).catch(() => {});
    } else if (s.rtc === 'stop') {
      fine();
      clear();
      drop();
    }
  });
  return () => {
    ended = true;
    unlisten();
    clearTimeout(timer);
    clearTimeout(asking);
    hush();
    player?.stop();
    pc?.close();
    pc = null;
  };
}
