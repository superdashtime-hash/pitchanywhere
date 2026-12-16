/**
 * Real video for when the direct connection (WebRTC) doesn't work: the phone encodes the camera itself, and every frame is
 * sent on as a small message the moment it's ready. Web only, in browsers with WebCodecs; others fall back to stills.
 */
type Bytes = Uint8Array<ArrayBuffer>;

export interface VideoPart {
  /** Counts up by one, so the TV notices a missing part. */
  n: number;
  /** Can be shown without the parts before it. */
  key: boolean;
  /** When it was filmed, in milliseconds on the phone's clock. */
  at: number;
  /** What to draw over it, when that changed. */
  paint: string | null;
  bytes: Bytes;
}

const CODEC = 'vp8';
/** Longest side. */
const SIZE = 640;
const FRAME_MS = 1000 / 30;
const KEY_MS = 3000;
/** How far the connection may be behind before frames are skipped, and when to give up on it. */
const BEHIND_MS = 400;
const STUCK_MS = 8000;
const BITS = { min: 150_000, start: 600_000, max: 800_000 };

export async function canPlayVideo(): Promise<boolean> {
  try {
    return typeof VideoDecoder !== 'undefined' && Boolean((await VideoDecoder.isConfigSupported({ codec: CODEC })).supported);
  } catch {
    return false;
  }
}

const setup = (width: number, height: number, bitrate: number): VideoEncoderConfig => ({ codec: CODEC, width, height, bitrate, framerate: 30, latencyMode: 'realtime' });

export async function canSendVideo(): Promise<boolean> {
  try {
    return typeof VideoEncoder !== 'undefined' && Boolean((await VideoEncoder.isConfigSupported(setup(480, 640, BITS.start))).supported);
  } catch {
    return false;
  }
}

/** Picture size to send: no side over `SIZE`, and whole blocks of 16 so every encoder takes it. */
export function videoSize(w: number, h: number): { w: number; h: number } {
  const k = Math.min(1, SIZE / Math.max(w, h));
  const fit = (n: number) => Math.max(16, Math.round((n * k) / 16) * 16);
  return { w: fit(w), h: fit(h) };
}

/** The next bitrate: down quickly when frames had to be skipped, up slowly when all went well. */
export function nextBits(bits: number, sent: number, skipped: number): number {
  if (skipped > (sent + skipped) * 0.15) return Math.max(BITS.min, Math.round(bits * 0.65));
  return skipped === 0 && sent > 0 ? Math.min(BITS.max, Math.round(bits * 1.1)) : bits;
}

interface SendOptions {
  /** False while the TV has a better picture. */
  wanted(): boolean;
  /** What to draw over the picture, or null when that hasn't changed. */
  paint(): string | null;
  /** Resolves once the part has arrived at the other end of the link: that is how we know how far behind it is. */
  send(part: VideoPart): Promise<void>;
  failed(): void;
}

export function sendVideo(stream: MediaStream, o: SendOptions): { key(): void; stop(): void } {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  video.play().catch(() => {});
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  let stopped = false;
  let bits = BITS.start;
  let n = 0;
  let wantKey = true;
  let keyAt = 0;
  let drawnAt = 0;
  let shown = -1;
  let sent = 0;
  let skipped = 0;
  let judgedAt = performance.now();
  const onTheWay = new Set<number>();
  let timer: ReturnType<typeof setInterval> | undefined;

  const stop = () => {
    stopped = true;
    clearInterval(timer);
    video.srcObject = null;
    if (encoder.state !== 'closed') encoder.close();
  };
  const fail = () => {
    if (stopped) return;
    stop();
    o.failed();
  };
  const encoder = new VideoEncoder({
    output(chunk) {
      if (stopped) return;
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      const at = chunk.timestamp / 1000;
      onTheWay.add(at);
      o.send({ n: ++n, key: chunk.type === 'key', at: Math.round(at), paint: o.paint(), bytes }).then(() => onTheWay.delete(at), fail);
    },
    error: fail,
  });

  const tick = () => {
    const now = performance.now();
    const oldest = onTheWay.values().next().value;
    if (oldest !== undefined && now - oldest > STUCK_MS) return fail();
    if (!o.wanted()) {
      wantKey = true;
      return;
    }
    if (now - drawnAt < FRAME_MS - 4 || video.readyState < 2 || !video.videoWidth || video.currentTime === shown) return;
    shown = video.currentTime;
    drawnAt = now;
    if (encoder.encodeQueueSize > 2 || (oldest !== undefined && now - oldest > BEHIND_MS)) skipped++;
    else {
      try {
        const { w, h } = videoSize(video.videoWidth, video.videoHeight);
        if (canvas.width !== w || canvas.height !== h || encoder.state === 'unconfigured') {
          canvas.width = w;
          canvas.height = h;
          encoder.configure(setup(w, h, bits));
          wantKey = true;
        }
        ctx?.drawImage(video, 0, 0, w, h);
        const frame = new VideoFrame(canvas, { timestamp: Math.round(now * 1000) });
        const keyFrame = wantKey || now - keyAt > KEY_MS;
        encoder.encode(frame, { keyFrame });
        frame.close();
        if (keyFrame) keyAt = now;
        wantKey = false;
        sent++;
      } catch {
        return fail();
      }
    }
    if (now - judgedAt < 2000) return;
    const next = nextBits(bits, sent, skipped);
    judgedAt = now;
    sent = 0;
    skipped = 0;
    if (next === bits || encoder.state !== 'configured') return;
    bits = next;
    encoder.configure(setup(canvas.width, canvas.height, bits));
    wantKey = true;
  };
  // Not tied to screen refreshes: those also run the body tracking, and would share their time with it.
  timer = setInterval(tick, 8);
  return {
    key() {
      wantKey = true;
    },
    stop,
  };
}

/** Evens out the small differences in how long messages take. */
const CUSHION_MS = 50;

/** Turns the parts back into pictures, at the pace they were filmed. `show` must close the frame. */
export function playVideo(show: (frame: VideoFrame, paint: string | null) => void): { push(part: VideoPart): void; stop(): void } {
  let decoder: VideoDecoder | null = null;
  let last = 0;
  let stopped = false;
  /** This clock minus the phone's, plus the shortest trip seen lately. */
  let offset = Infinity;
  const paints = new Map<number, string | null>();
  const waiting = new Map<ReturnType<typeof setTimeout>, VideoFrame>();

  const reset = () => {
    const old = decoder;
    decoder = null;
    if (old && old.state !== 'closed') old.close();
    paints.clear();
  };
  const output = (frame: VideoFrame) => {
    if (stopped) return frame.close();
    const paint = paints.get(frame.timestamp) ?? null;
    paints.delete(frame.timestamp);
    const wait = frame.timestamp / 1000 + offset + CUSHION_MS - performance.now();
    const id = setTimeout(
      () => {
        waiting.delete(id);
        show(frame, paint);
      },
      Math.max(0, Math.min(200, wait)),
    );
    waiting.set(id, frame);
  };
  return {
    push(part) {
      if (stopped || part.n <= last) return;
      // After a gap the picture would be garbage until the next one that stands by itself.
      if (!part.key && (!decoder || part.n !== last + 1)) return reset();
      last = part.n;
      // Grows a little each frame, so one lucky fast trip doesn't count forever.
      offset = Math.min(offset + 0.5, performance.now() - part.at);
      try {
        if (!decoder) {
          decoder = new VideoDecoder({ output, error: reset });
          decoder.configure({ codec: CODEC, optimizeForLatency: true });
        }
        const timestamp = part.at * 1000;
        paints.set(timestamp, part.paint);
        decoder.decode(new EncodedVideoChunk({ type: part.key ? 'key' : 'delta', timestamp, data: part.bytes }));
      } catch {
        reset();
      }
    },
    stop() {
      stopped = true;
      reset();
      waiting.forEach((frame, id) => {
        clearTimeout(id);
        frame.close();
      });
      waiting.clear();
    },
  };
}
