/** Web only: films an open camera and saves it as it goes. Only used after the player said yes. */
import { uid } from '@/lib/random';
import { TOO_SHORT_MS, videoBitrate, type Take, type VideoInfo } from '@/lib/video/library';
import { addChunk, deleteVideos, storageProblem } from '@/lib/video/store';

/** MP4 first: phones make it with a special chip, so the tracking keeps its speed, and it opens everywhere. */
const TYPES = ['video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
/** Nobody does one set for longer, so someone forgot to stop. */
const MAX_MS = 3 * 60_000;

export interface Filming {
  id: string;
  type: string;
  /** Filmed so far, in ms. */
  now: () => number;
  pause: () => void;
  resume: () => void;
  /** They stood up straight until now. */
  stood: () => void;
  /** Resolves when everything is on disk. Very short videos are thrown away. */
  stop: () => Promise<void>;
  /** For recordings the player cancelled. */
  discard: () => Promise<void>;
}

export interface FilmOptions {
  /** Shows the camera; the list's small picture is taken from it. */
  video: HTMLVideoElement;
  id?: string;
  /** Null while all is well, otherwise what went wrong in words for the player. */
  onState: (saving: boolean, problem: string | null) => void;
}

function poster(video: HTMLVideoElement): string | undefined {
  try {
    if (!video.videoWidth) return undefined;
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = Math.round((160 * video.videoHeight) / video.videoWidth);
    c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.6);
  } catch {
    return undefined;
  }
}

/** Null when this browser can't film at all. */
export function film(stream: MediaStream, take: Take, { video, id = uid('video'), onState }: FilmOptions): Filming | null {
  if (typeof MediaRecorder === 'undefined' || typeof indexedDB === 'undefined') {
    onState(false, storageProblem(null));
    return null;
  }
  let rec: MediaRecorder;
  const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  try {
    const options: MediaRecorderOptions & { videoKeyFrameIntervalDuration: number } = {
      mimeType: type,
      videoBitsPerSecond: videoBitrate(video.videoWidth || 640, video.videoHeight || 480),
      // MP4 is handed over from key frame to key frame. Without this almost everything would come at the very end, and a crash would lose it.
      videoKeyFrameIntervalDuration: 1000,
    };
    rec = new MediaRecorder(new MediaStream(stream.getVideoTracks()), options);
  } catch {
    onState(false, storageProblem(null));
    return null;
  }

  const info: VideoInfo = { ...take, id, at: Date.now(), ms: 0, bytes: 0, type: rec.mimeType || type || 'video/webm' };
  let since: number | null = null;
  let before = 0;
  const now = () => Math.round(before + (since === null ? 0 : performance.now() - since));
  let n = 0;
  let broken = false;
  let saved: Promise<void> = Promise.resolve();

  const stopped = new Promise<void>((done) => {
    rec.onstop = () => done();
  });
  const halt = () => {
    before = now();
    since = null;
    if (rec.state !== 'inactive') rec.stop();
  };
  rec.onstart = () => {
    since = performance.now();
    onState(true, null);
  };
  rec.ondataavailable = ({ data }) => {
    if (!data.size || broken) return;
    const at = now();
    info.poster ??= poster(video);
    saved = saved.then(async () => {
      if (broken) return;
      try {
        await addChunk({ ...info, ms: at }, n++, data);
      } catch (e) {
        broken = true;
        halt();
        onState(false, storageProblem(e));
      }
    });
    if (at > MAX_MS) halt();
  };
  rec.onerror = () => halt();
  try {
    rec.start(1000);
  } catch {
    onState(false, storageProblem(null));
    return null;
  }

  const stop = async () => {
    const was = rec.state;
    halt();
    if (was !== 'inactive') await stopped;
    await saved;
    if (!broken) onState(false, null);
  };
  return {
    id,
    type: info.type,
    now,
    pause: () => {
      if (rec.state !== 'recording') return;
      before = now();
      since = null;
      rec.requestData();
      rec.pause();
      onState(false, null);
    },
    resume: () => {
      if (rec.state !== 'paused') return;
      since = performance.now();
      rec.resume();
      onState(true, null);
    },
    stood: () => {
      info.standUntil = now();
    },
    stop: async () => {
      await stop();
      if (now() < TOO_SHORT_MS) await deleteVideos([id]).catch(() => {});
    },
    discard: async () => {
      await stop();
      await deleteVideos([id]).catch(() => {});
    },
  };
}
