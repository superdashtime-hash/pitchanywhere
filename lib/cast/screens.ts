/**
 * TVs this browser can reach by itself. `castToScreen` uses the Presentation API (Chrome and Edge: Chromecast, Google TV
 * and plugged-in screens). `openWindow` opens the TV view as a window to drag to another screen. Web only.
 */
import { Platform } from 'react-native';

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
  let waiting: string | null = null;
  let stopped = false;
  const end = () => {
    if (!stopped) onEnd();
    stopped = true;
  };
  conn.addEventListener('connect', () => {
    if (waiting) conn.send(waiting);
    waiting = null;
  });
  conn.addEventListener('close', end);
  conn.addEventListener('terminate', end);
  return {
    send(m) {
      const data = JSON.stringify(m);
      if (conn.state === 'connected') conn.send(data);
      else if (conn.state === 'connecting') waiting = data;
      else end();
    },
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
  let last: CastMessage | null = null;
  // The window asks for the current view once it has loaded.
  channel.onmessage = (e) => {
    if (e.data === 'hello' && last) channel.postMessage(JSON.stringify(last));
  };
  const watch = setInterval(() => {
    if (!win.closed) return;
    finish();
    onEnd();
  }, 1000);
  const finish = () => {
    clearInterval(watch);
    channel.close();
  };
  return {
    send(m) {
      last = m;
      channel.postMessage(JSON.stringify(m));
    },
    stop() {
      finish();
      win.close();
    },
  };
}

/** The TV side of both. Returns a function that stops listening. */
export function listen(link: 'screen' | 'window', onMessage: (m: CastMessage) => void): () => void {
  const take = (data: unknown) => {
    const m = readMessage(data);
    if (m) onMessage(m);
  };
  if (link === 'window') {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (e) => take(e.data);
    channel.postMessage('hello');
    return () => channel.close();
  }
  let cancelled = false;
  const add = (c: Connection) => c.addEventListener('message', (e) => !cancelled && take((e as MessageEvent).data));
  void scope()?.navigator.presentation?.receiver?.connectionList.then((list) => {
    list.connections.forEach(add);
    list.addEventListener('connectionavailable', (e) => add((e as unknown as { connection: Connection }).connection));
  });
  return () => {
    cancelled = true;
  };
}
