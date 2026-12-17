/** Web only: turns part of a saved video into a 3D model with a critique. */
import { buildClip } from '@/lib/form/clip';
import { critique } from '@/lib/form/critique';
import { openEncoder } from '@/lib/form/encode';
import { study, type Shot } from '@/lib/form/study';
import type { BodyProfile, Experience } from '@/lib/types';
import type { VideoInfo } from '@/lib/video/library';
import type { VideoModel } from '@/lib/video/store';

/** Longest side of the pictures that are studied. The models shrink them further anyway. */
export const PICTURE = 800;
/** No new picture for this long means the video doesn't play here. */
const STUCK_MS = 10_000;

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

/** Plays the part once and takes every picture. Waits for the encoder instead of skipping, and looks again slowly if some were missed. */
export async function picturesOf(video: HTMLVideoElement, from: number, to: number, progress: (share: number) => void, stopped: () => boolean): Promise<Shot[]> {
  await knowLength(video);
  const encoder = openEncoder();
  const small = document.createElement('canvas');
  const shrink = Math.min(1, PICTURE / Math.max(video.videoWidth, video.videoHeight, 1));
  small.width = Math.round(video.videoWidth * shrink);
  small.height = Math.round(video.videoHeight * shrink);
  const pen = small.getContext('2d')!;
  const shots: Shot[] = [];
  /** Pictures the browser showed without telling us in time. */
  let missed = 0;
  const tells = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
  const pass = async (speed: number, start: number, share: number) => {
    const sought = once(video, 'seeked');
    video.currentTime = from / 1000;
    await sought;
    video.muted = true;
    video.playbackRate = speed;
    const known = shots.map((s) => s.t);
    let pending = 0;
    let waiting = false;
    let last = performance.now();
    let latest = -1;
    let shown = 0;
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
      const next = (_: number, meta?: { mediaTime: number; presentedFrames: number }) => {
        if (over) return;
        const t = (meta?.mediaTime ?? video.currentTime) * 1000;
        if (t > to || stopped()) return end();
        if (meta && latest >= from && t > latest) missed += Math.max(0, meta.presentedFrames - shown - 1);
        shown = meta?.presentedFrames ?? 0;
        if (t !== latest) {
          latest = t;
          last = performance.now();
          if (t >= from - 1 && !known.some((k) => Math.abs(k - t) < 4)) {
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
          progress(start + (share * Math.max(0, t - from)) / Math.max(1, to - from));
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
  try {
    await pass(1, 0, 0.5);
    if (!stopped() && Math.max(gapsIn(shots.map((s) => s.t)), missed / Math.max(1, missed + shots.length)) > 0.08) await pass(0.5, 0.5, 0.5);
  } finally {
    encoder.close();
    video.playbackRate = 1;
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
  { body, experience }: { body: BodyProfile; experience?: Experience },
  progress: (step: BuildStep, share: number) => void,
  stopped: () => boolean,
): Promise<VideoModel | null> {
  const shots = await picturesOf(video, part.from, part.to, (x) => progress('read', x), stopped);
  if (stopped() || shots.length < 10) return null;
  progress('study', 0);
  const { frames, aspect } = await study(shots, info.kind === 'strike' || info.kind === 'juggle', (x) => progress('study', x), stopped);
  if (stopped()) return null;
  const clip = buildClip(frames, { aspect, body, standUntil: part.standUntil });
  return clip && { clip, report: critique(clip, { move: info.kind, foot: info.foot, experience }) };
}
