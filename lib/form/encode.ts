/**
 * Web only: turns camera pictures into small JPEGs while recording. `canvas.toBlob` waits until the page has nothing
 * else to do, which on a busy phone costs most of the pictures, so this happens on a thread of its own where possible.
 */
const WORK = `
let canvas, pen;
onmessage = async ({ data: { id, picture } }) => {
  let blob = null;
  try {
    if (!canvas) { canvas = new OffscreenCanvas(picture.width, picture.height); pen = canvas.getContext('2d'); }
    if (canvas.width !== picture.width || canvas.height !== picture.height) { canvas.width = picture.width; canvas.height = picture.height; }
    pen.drawImage(picture, 0, 0);
    picture.close();
    blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  } catch (e) {}
  postMessage({ id, blob });
};`;

export interface Encoder {
  /** Takes the canvas as it is now. Null when it didn't work. */
  save: (canvas: HTMLCanvasElement) => Promise<Blob | null>;
  close: () => void;
}

const slow = (canvas: HTMLCanvasElement) => new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));

export function openEncoder(): Encoder {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return { save: slow, close: () => {} };
  let worker: Worker;
  try {
    const url = URL.createObjectURL(new Blob([WORK], { type: 'text/javascript' }));
    worker = new Worker(url);
    URL.revokeObjectURL(url);
  } catch {
    return { save: slow, close: () => {} };
  }
  const waiting = new Map<number, (b: Blob | null) => void>();
  let next = 0;
  let broken = false;
  const giveUp = () => {
    broken = true;
    waiting.forEach((done) => done(null));
    waiting.clear();
  };
  worker.onmessage = (e: MessageEvent<{ id: number; blob: Blob | null }>) => {
    if (!e.data.blob) broken = true; // An older browser without 2D drawing on a worker: the slow way from here on.
    waiting.get(e.data.id)?.(e.data.blob);
    waiting.delete(e.data.id);
  };
  worker.onerror = giveUp;
  return {
    save: (canvas) => {
      if (broken) return slow(canvas);
      const id = next++;
      return createImageBitmap(canvas).then(
        (picture) =>
          new Promise<Blob | null>((done) => {
            if (broken) return done(null);
            waiting.set(id, done);
            worker.postMessage({ id, picture }, [picture]);
          }),
        () => null,
      );
    },
    close: () => {
      giveUp();
      worker.terminate();
    },
  };
}
