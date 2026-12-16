/**
 * TVs this browser can reach by itself. `castToScreen` uses the Presentation API (Chrome and Edge: Chromecast, Google TV
 * and plugged-in screens). `openWindow` opens the TV view as a window to drag to another screen. Web only.
 */
import { Platform } from 'react-native';

import { readSignal, type CameraLink, type CameraSignal } from './camera';
import { WEB_APP_URL } from './url';
import { readMessage, type CastMessage } from './view';

interface Connection extends EventTarget {
  state: 'connecting' | 'connected' | 'closed' | 'terminated';
  send(data: string): void;
  terminate(): void;
}
interface Availability extends EventTarget {
  value: boolean;
}
interface Request {
  start(): Promise<Connection>;
  getAvailability(): Promise<Availability>;
}
interface Receiver {
  connectionList: Promise<{ connections: Connection[] } & EventTarget>;
}

export interface ScreenLink {
  send(m: CastMessage): void;
  camera: CameraLink;
  stop(): void;
}

const CHANNEL = 'pitchanywhere-tv';

const scope = () =>
  Platform.OS === 'web' && typeof window !== 'undefined'
    ? (window as unknown as { PresentationRequest?: new (urls: string[]) => Request; navigator: { presentation?: { receiver?: Receiver } } })
    : undefined;

function tvUrl(link: 'screen' | 'window'): string {
  const site = new URL(WEB_APP_URL);
  const base = window.location.origin === site.origin ? WEB_APP_URL : window.location.origin;
  return `${base}/tv?link=${link}`;
}

function request(): Request | null {
  const Ctor = scope()?.PresentationRequest;
  try {
    return Ctor ? new Ctor([tvUrl('screen')]) : null;
  } catch {
    return null;
  }
}

/** Camera signals over a pipe that also carries other messages. `hear` gets everything that comes in. */
function cameraOver(post: (data: string) => void): { link: CameraLink; hear: (data: unknown) => void } {
  const listeners = new Set<(s: CameraSignal) => void>();
  // The offer can arrive before the page has drawn the part that answers it.
  let offer: CameraSignal | null = null;
  return {
    link: {
      frames: true,
      video: true,
      send: async (s) => post(JSON.stringify(s)),
      listen(onSignal) {
        listeners.add(onSignal);
        if (offer) onSignal(offer);
        return () => listeners.delete(onSignal);
      },
    },
    hear(data) {
      const s = readSignal(data);
      if (!s) return;
      if (s.rtc === 'offer' || s.rtc === 'stop') offer = s.rtc === 'offer' ? s : null;
      listeners.forEach((l) => l(s));
    },
  };
}

export const canCast = () => Boolean(scope()?.PresentationRequest);
/** A second window only helps on a computer. */
export const canOpenWindow = () => Boolean(scope()) && typeof BroadcastChannel !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

/** Must be called from a tap. Resolves to null when the player closes the browser's list of screens. */
export async function castToScreen(onEnd: () => void): Promise<ScreenLink | null> {
  const req = request();
  if (!req) throw new Error('This browser can’t cast by itself.');
  let conn: Connection;
  try {
    conn = await req.start();
  } catch (e) {
    const name = (e as { name?: string }).name;
    if (name === 'NotAllowedError' || name === 'AbortError') return null;
    throw new Error(name === 'NotFoundError' ? 'No TV found. Check that it’s on and on the same Wi-Fi.' : 'The TV didn’t answer. Try again, or use a TV code.');
  }
  let waiting: string[] = [];
  let stopped = false;
  const end = () => {
    if (!stopped) onEnd();
    stopped = true;
  };
  const post = (data: string) => {
    if (conn.state === 'connected') conn.send(data);
    else if (conn.state === 'connecting') waiting.push(data);
    else end();
  };
  const camera = cameraOver(post);
  conn.addEventListener('connect', () => {
    waiting.forEach((data) => conn.send(data));
    waiting = [];
  });
  conn.addEventListener('message', (e) => camera.hear((e as MessageEvent).data));
  conn.addEventListener('close', end);
  conn.addEventListener('terminate', end);
  return {
    send: (m) => post(JSON.stringify(m)),
    camera: camera.link,
    stop() {
      stopped = true;
      conn.terminate();
    },
  };
}

/** Must be called from a tap. */
export function openWindow(onEnd: () => void): ScreenLink {
  const win = window.open(tvUrl('window'), 'pitchanywhere-tv', 'popup,width=1280,height=720');
  if (!win) throw new Error('The browser blocked the window. Allow pop-ups for this site and try again.');
  const channel = new BroadcastChannel(CHANNEL);
  let closed = false;
  let view: string | null = null;
  let offer: string | null = null;
  const post = (data: string) => {
    if (!closed) channel.postMessage(data);
  };
  const camera = cameraOver(post);
  channel.onmessage = (e) => {
    if (e.data !== 'hello') return camera.hear(e.data);
    // The window has (re)loaded: catch it up.
    if (view) post(view);
    if (offer) post(offer);
  };
  const finish = () => {
    closed = true;
    clearInterval(watch);
    channel.close();
  };
  const watch = setInterval(() => {
    if (!win.closed) return;
    finish();
    onEnd();
  }, 1000);
  return {
    send(m) {
      view = JSON.stringify(m);
      post(view);
    },
    camera: {
      ...camera.link,
      send(s) {
        if (s.rtc === 'offer' || s.rtc === 'stop') offer = s.rtc === 'offer' ? JSON.stringify(s) : null;
        camera.link.send(s);
      },
    },
    stop() {
      finish();
      win.close();
    },
  };
}

/** The TV side of both. */
export function listen(link: 'screen' | 'window', onMessage: (m: CastMessage) => void): { camera: CameraLink; stop: () => void } {
  let post: (data: string) => void = () => {};
  const camera = cameraOver((data) => post(data));
  const take = (data: unknown) => {
    const m = readMessage(data);
    if (m) onMessage(m);
    else camera.hear(data);
  };
  if (link === 'window') {
    const channel = new BroadcastChannel(CHANNEL);
    let closed = false;
    post = (data) => {
      if (!closed) channel.postMessage(data);
    };
    channel.onmessage = (e) => take(e.data);
    channel.postMessage('hello');
    return {
      camera: camera.link,
      stop() {
        closed = true;
        channel.close();
      },
    };
  }
  let cancelled = false;
  const add = (c: Connection) => {
    post = (data) => {
      if (c.state === 'connected') c.send(data);
    };
    c.addEventListener('message', (e) => !cancelled && take((e as MessageEvent).data));
  };
  void scope()?.navigator.presentation?.receiver?.connectionList.then((list) => {
    list.connections.forEach(add);
    list.addEventListener('connectionavailable', (e) => add((e as unknown as { connection: Connection }).connection));
  });
  return {
    camera: camera.link,
    stop() {
      cancelled = true;
    },
  };
}
