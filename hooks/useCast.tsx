import { useFocusEffect } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';

import { useAppState } from '@/hooks/useAppState';
import { useAuth } from '@/hooks/useAuth';
import type { CameraLink } from '@/lib/cast/camera';
import { cameraByCode, clearCode, sendToCode } from '@/lib/cast/cloud';
import { castToScreen, openWindow, type ScreenLink } from '@/lib/cast/screens';
import { CastSender, IDLE, type CastMessage, type CastView } from '@/lib/cast/view';
import { authErrorMessage } from '@/lib/firebase';
import { KEYS, loadJSON, saveJSON } from '@/lib/storage';

export type CastTarget = { via: 'screen' } | { via: 'window' } | { via: 'code'; code: string };

interface CastApi {
  target: CastTarget | null;
  /** For sending the camera picture. Null when there is no TV or the player keeps the picture to themselves. */
  camera: CameraLink | null;
  /** The TV asked for pictures over the internet, which the player hasn't allowed. Answered by the `tvRelay` setting or `notNow`. */
  relayWanted: boolean;
  notNow: () => void;
  /** Why sending stopped working, in plain words. */
  error: string | null;
  /** The TV code used last time. */
  lastCode: string;
  toScreen: () => Promise<void>;
  toWindow: () => void;
  toCode: (code: string) => Promise<void>;
  stop: () => void;
}

const Ctx = createContext<CastApi | null>(null);
/** Apart from the rest so screens can send views many times a second without drawing anything again. */
const ShowCtx = createContext<(id: string, priority: number, view: CastView | null) => void>(() => {});

export function CastProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { settings } = useAppState();
  const [target, setTarget] = useState<CastTarget | null>(null);
  const [cameraLink, setCameraLink] = useState<CameraLink | null>(null);
  /** Once per connection to a TV. */
  const [relayAsk, setRelayAsk] = useState<'no' | 'asked' | 'refused'>('no');
  const [error, setError] = useState<string | null>(null);
  const [lastCode, setLastCode] = useState('');
  const views = useRef(new Map<string, { priority: number; view: CastView }>());
  const link = useRef<{ sender: CastSender; stop: () => void } | null>(null);

  useEffect(() => {
    void loadJSON(KEYS.tvCode, '').then((c) => setLastCode(String(c)));
  }, []);

  const current = () => [...views.current.values()].reduce<{ priority: number; view: CastView }>((a, b) => (b.priority > a.priority ? b : a), { priority: -1, view: IDLE }).view;

  const show = useCallback((id: string, priority: number, view: CastView | null) => {
    if (view) views.current.set(id, { priority, view });
    else views.current.delete(id);
    link.current?.sender.show(current(), Date.now());
  }, []);

  const stop = useCallback(() => {
    link.current?.stop();
    link.current = null;
    setTarget(null);
  }, []);

  const begin = useCallback((to: CastTarget, send: (m: CastMessage) => void, camera: CameraLink, end: () => void, gapMs: number) => {
    link.current?.stop();
    const sender = new CastSender(send, gapMs);
    link.current = { sender, stop: end };
    setError(null);
    setTarget(to);
    setCameraLink(camera);
    setRelayAsk('no');
    sender.show(current(), Date.now());
  }, []);

  useEffect(() => {
    if (!target) return;
    const id = setInterval(() => link.current?.sender.tick(Date.now()), 250);
    return () => clearInterval(id);
  }, [target]);

  const ended = useCallback(() => {
    link.current = null;
    setTarget(null);
  }, []);

  const withScreen = useCallback((via: 'screen' | 'window', l: ScreenLink) => begin({ via }, l.send, l.camera, l.stop, 100), [begin]);

  const toScreen = useCallback(async () => {
    const l = await castToScreen(ended);
    if (l) withScreen('screen', l);
  }, [ended, withScreen]);

  const toWindow = useCallback(() => withScreen('window', openWindow(ended)), [ended, withScreen]);

  const toCode = useCallback(
    async (code: string) => {
      if (!user) throw new Error('Sign in first.');
      const { uid } = user;
      // Before writing, so that ending the old link can't wipe the new one.
      stop();
      try {
        await sendToCode(code, uid, { at: Date.now(), view: current() });
      } catch (e) {
        const denied = (e as { code?: string }).code === 'permission-denied';
        throw new Error(denied ? 'That TV is being used by someone else. Press “New code” on the TV and try again.' : authErrorMessage(e));
      }
      // One write at a time: on a slow connection only the newest view is worth sending.
      let busy = false;
      let live = true;
      let waiting: CastMessage | null = null;
      const send = (m: CastMessage) => {
        if (!live) return;
        if (busy) {
          waiting = m;
          return;
        }
        busy = true;
        sendToCode(code, uid, m)
          .then(
            () => setError(null),
            (e) => setError(authErrorMessage(e)),
          )
          .finally(() => {
            busy = false;
            const next = waiting;
            waiting = null;
            if (next) send(next);
            else if (!live) void clearCode(code).catch(() => {});
          });
      };
      begin(
        { via: 'code', code },
        send,
        cameraByCode(code, 'phone'),
        () => {
          live = false;
          waiting = null;
          if (!busy) void clearCode(code).catch(() => {});
        },
        1200,
      );
      setLastCode(code);
      void saveJSON(KEYS.tvCode, code);
    },
    [user, begin, stop],
  );

  // Without an account nothing can be sent to a code any more.
  useEffect(() => {
    if (!user && target?.via === 'code') stop();
  }, [user, target, stop]);

  const camera = useMemo<CameraLink | null>(() => {
    if (!target || !settings.tvCamera || !cameraLink) return null;
    return {
      ...cameraLink,
      relay: target.via === 'code' && settings.tvRelay,
      listen: (onSignal) =>
        cameraLink.listen((s) => {
          if (s.rtc === 'ask') setRelayAsk((a) => (a === 'no' ? 'asked' : a));
          onSignal(s);
        }),
    };
  }, [target, settings.tvCamera, settings.tvRelay, cameraLink]);
  const relayWanted = relayAsk === 'asked' && target?.via === 'code' && camera !== null && !camera.relay;
  const notNow = useCallback(() => setRelayAsk('refused'), []);
  const api = useMemo<CastApi>(
    () => ({ target, camera, relayWanted, notNow, error, lastCode, toScreen, toWindow, toCode, stop }),
    [target, camera, relayWanted, notNow, error, lastCode, toScreen, toWindow, toCode, stop],
  );
  return (
    <ShowCtx.Provider value={show}>
      <Ctx.Provider value={api}>{children}</Ctx.Provider>
    </ShowCtx.Provider>
  );
}

export function useCast(): CastApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCast must be used inside CastProvider');
  return v;
}

/**
 * What the TV shows while this screen is in front. The highest priority wins: browsing 1, a workout 2, the camera 3.
 * With `background`, it keeps showing while the player looks at another screen.
 */
export function useCastView(view: CastView | null, priority: number, background = false) {
  const show = useContext(ShowCtx);
  const id = useId();
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  useEffect(() => show(id, priority, focused || background ? view : null));
  useEffect(() => () => show(id, priority, null), [show, id, priority]);
}
