/** Web only: turns part of a saved video into a 3D model with a critique. */
import { buildClip } from '@/lib/form/clip';
import { critique } from '@/lib/form/critique';
import { openEncoder } from '@/lib/form/encode';
import { scanRadius, type BallScan } from '@/lib/ball/scan';
import { study, type Shot } from '@/lib/form/study';
import type { BodyProfile, Experience } from '@/lib/types';
import type { VideoInfo } from '@/lib/video/library';
import type { VideoModel } from '@/lib/video/store';

/** Longest side of the pictures that are studied. The models shrink them further anyway. */
export const PICTURE = 800;
/** No new picture for this long means the video doesn't play here. */
const STUCK_MS = 10_000;
/** Longest time spent on looking up skipped pictures. */
const LOOK_MS = 60_000;

const once = (el: HTMLElement, event: string, ms = 8000) =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, ms);
    el.addEventListener(
      event,
      () => {
        clearTimeout(timer);
        done();
      },
      { once: true },
    );
  });

/** Films made a second at a time don't know how long they are until someone has looked at the end. */
export async function knowLength(video: HTMLVideoElement) {
  if (video.readyState < 1) await once(video, 'loadedmetadata');
  if (video.duration !== Infinity) return;
  const found = once(video, 'durationchange');
  video.currentTime = 1e7;
  await found;
  const back = once(video, 'seeked');
  video.currentTime = 0;
  await back;
}

/** Share of pictures that are missing, judged by how evenly they follow each other. */
export function gapsIn(ts: number[]): number {
  if (ts.length < 5) return 1;
  const steps = ts.slice(1).map((t, i) => t - ts[i]);
  const usual = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)];
  const missing = steps.reduce((n, s) => n + Math.max(0, Math.round(s / Math.max(1, usual)) - 1), 0);
  return missing / (ts.length + missing);
}

/** When the pictures that are missing between `ts` (and up to `from` and `to`) must have been taken, in ms. */
export function missingIn(ts: number[], from: number, to: number): { step: number; times: number[] } {
  // Neighbours are the shortest steps; with many missing, the usual step is several pictures long.
  const steps = ts.slice(1).map((t, i) => t - ts[i]).filter((s) => s > 12).sort((a, b) => a - b);
  const step = Math.min(50, steps[Math.floor(steps.length * 0.1)] ?? 33.3);
  const times: number[] = [];
  const fill = (a: number, b: number) => {
    const n = Math.round((b - a) / step) - 1;
    for (let i = 1; i <= n; i++) times.push(a + ((b - a) * i) / (n + 1));
  };
  if (!ts.length) fill(from - step, to);
  else {
    fill(from - step, ts[0]);
    ts.slice(1).forEach((t, i) => fill(ts[i], t));
    fill(ts[ts.length - 1], to);
  }
  return { step, times };
}

/** Plays the part once and takes every picture it gets. What a slow screen skipped is then looked up one by one. */
export async function picturesOf(video: HTMLVideoElement, from: number, to: number, progress: (share: number) => void, stopped: () => boolean): Promise<Shot[]> {
  await knowLength(video);
  const encoder = openEncoder();
  const small = document.createElement('canvas');
  const shrink = Math.min(1, PICTURE / Math.max(video.videoWidth, video.videoHeight, 1));
  small.width = Math.round(video.videoWidth * shrink);
  small.height = Math.round(video.videoHeight * shrink);
  const pen = small.getContext('2d')!;
  const shots: Shot[] = [];
  const tells = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
  const play = async () => {
    const sought = once(video, 'seeked');
    video.currentTime = from / 1000;
    await sought;
    video.muted = true;
    let pending = 0;
    let waiting = false;
    let last = performance.now();
    let latest = -1;
    await new Promise<void>((done) => {
      let over = false;
      const end = () => {
        if (over) return;
        over = true;
        clearInterval(watch);
        video.pause();
        video.removeEventListener('ended', end);
        done();
      };
      const watch = setInterval(() => {
        // In the background browsers stop videos; carry on when the player is back.
        if (document.hidden) last = performance.now();
        else if (video.paused && !waiting) void video.play().catch(() => {});
        if (stopped() || performance.now() - last > STUCK_MS) end();
      }, 250);
      const next = (_: number, meta?: { mediaTime: number }) => {
        if (over) return;
        const t = (meta?.mediaTime ?? video.currentTime) * 1000;
        if (t > to || stopped()) return end();
        if (t !== latest) {
          latest = t;
          last = performance.now();
          if (t >= from - 1) {
            pen.drawImage(video, 0, 0, small.width, small.height);
            pending++;
            void encoder.save(small).then((picture) => {
              pending--;
              if (picture) shots.push({ t, picture });
              if (waiting && pending < 6) {
                waiting = false;
                if (!over) void video.play().catch(() => {});
              }
            });
            if (pending > 16) {
              waiting = true;
              video.pause();
            }
          }
          progress((0.5 * Math.max(0, t - from)) / Math.max(1, to - from));
        }
        listen();
      };
      const listen = () => (tells ? video.requestVideoFrameCallback(next) : requestAnimationFrame(() => next(0)));
      video.addEventListener('ended', end);
      listen();
      void video.play().catch(() => {});
    });
    const until = performance.now() + 5000;
    while (pending > 0 && performance.now() < until) await new Promise((r) => setTimeout(r, 20));
    shots.sort((a, b) => a.t - b.t);
  };
  const lookUp = async () => {
    const end = Math.min(to, (video.duration || 0) * 1000);
    const { step, times } = missingIn(shots.map((s) => s.t), from, end);
    if (times.length < (shots.length + times.length) * 0.03) return;
    const until = performance.now() + LOOK_MS;
    const have = shots.map((s) => s.t);
    for (const [i, t] of times.entries()) {
      if (stopped() || performance.now() > until) break;
      const there = once(video, 'seeked', 2000);
      // The time of the picture that really came up. None comes when it's the one already shown: cameras slow down in the dark.
      const real = tells
        ? new Promise<number | null>((done) => {
            const id = video.requestVideoFrameCallback((_, meta) => done(meta.mediaTime * 1000));
            void there.then(() =>
              setTimeout(() => {
                video.cancelVideoFrameCallback(id);
                done(null);
              }, 400),
            );
          })
        : Promise.resolve(t);
      // A little past its start, so rounding doesn't give the one before.
      video.currentTime = (t + step * 0.3) / 1000;
      await there;
      const at = await real;
      progress(0.5 + (0.5 * (i + 1)) / times.length);
      if (at === null || at < from - 1 || at > to || have.some((h) => Math.abs(h - at) < 4)) continue;
      have.push(at);
      pen.drawImage(video, 0, 0, small.width, small.height);
      const picture = await encoder.save(small);
      if (picture) shots.push({ t: at, picture });
    }
    shots.sort((a, b) => a.t - b.t);
  };
  try {
    await play();
    if (!stopped()) await lookUp();
  } finally {
    encoder.close();
  }
  return shots;
}

/** The same from a saved video that isn't on the screen. */
export async function picturesOfFile(file: Blob, from: number, to: number, progress: (share: number) => void, stopped: () => boolean): Promise<Shot[]> {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  // Videos outside the page don't report their pictures everywhere.
  video.style.cssText = 'position:fixed;right:0;bottom:0;width:4px;height:4px;opacity:0.01;pointer-events:none';
  document.body.append(video);
  try {
    return await picturesOf(video, from, to, progress, stopped);
  } finally {
    video.remove();
    URL.revokeObjectURL(url);
  }
}

export type BuildStep = 'read' | 'study';

/** Null when the player couldn't be seen well enough. */
export async function buildFromVideo(
  video: HTMLVideoElement,
  info: VideoInfo,
  part: { from: number; to: number; standUntil?: number },
  { body, experience, ballScan = null }: { body: BodyProfile; experience?: Experience; ballScan?: BallScan | null },
  progress: (step: BuildStep, share: number) => void,
  stopped: () => boolean,
): Promise<VideoModel | null> {
  const shots = await picturesOf(video, part.from, part.to, (x) => progress('read', x), stopped);
  if (stopped() || shots.length < 10) return null;
  progress('study', 0);
  const { frames, aspect } = await study(shots, info.kind === 'strike' || info.kind === 'juggle', (x) => progress('study', x), stopped, ballScan);
  if (stopped()) return null;
  const clip = buildClip(frames, { aspect, body, standUntil: part.standUntil, ballRadius: scanRadius(ballScan) });
  return clip && { clip, report: critique(clip, { move: info.kind, foot: info.foot, experience }) };
}
