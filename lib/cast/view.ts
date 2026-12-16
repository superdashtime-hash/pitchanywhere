/**
 * What a TV shows while someone trains. The phone builds one of these from the screen it is on and sends it;
 * the TV only draws it. The clock is sent once and then runs on the TV, so there is no message per second.
 */
export type CastKind = 'idle' | 'drill' | 'live' | 'done';
export type CastTone = 'go' | 'rest' | 'wait';

export interface CastClock {
  /** Time left, or time gone by when counting up. */
  ms: number;
  running: boolean;
  up?: boolean;
  /** Length of this part, for the bar. */
  total?: number;
}

export interface CastStat {
  label: string;
  value: string;
}

export interface CastView {
  kind: CastKind;
  title: string;
  /** Small line above the title, e.g. "Drill 2 of 5 · Set 1 of 3". */
  eyebrow?: string;
  /** e.g. "WORK". */
  phase?: string;
  tone?: CastTone;
  clock?: CastClock;
  /** The number to read from across the room. */
  big?: CastStat;
  stats?: CastStat[];
  cue?: { text: string; fix?: boolean };
  /** Shows this drill's diagram. */
  drillId?: string;
  /** Longer text, one line each. */
  lines?: string[];
}

export const IDLE: CastView = { kind: 'idle', title: 'Connected' };

/** Resend this often even when nothing changed, so the TV knows the phone is still there. */
export const HEARTBEAT_MS = 10_000;
/** With no message for this long, the TV says the phone is gone. */
export const LOST_MS = 35_000;

const KINDS: CastKind[] = ['idle', 'drill', 'live', 'done'];
const TONES: CastTone[] = ['go', 'rest', 'wait'];

const obj = (x: unknown): Record<string, unknown> | null => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const text = (x: unknown, max: number): string | undefined => (typeof x === 'string' && x ? x.slice(0, max) : undefined);
const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? Math.min(86_400_000, Math.max(0, x)) : undefined);
const stat = (x: unknown): CastStat | undefined => {
  const o = obj(x);
  const value = text(o?.value, 24);
  return o && value ? { value, label: text(o.label, 40) ?? '' } : undefined;
};

export interface CastMessage {
  /** When it was sent, by the phone's clock. */
  at: number;
  view: CastView;
}

/** Reads a message that came over the network. Anything that isn't a proper view is null. */
export function readMessage(raw: unknown): CastMessage | null {
  let x = raw;
  if (typeof raw === 'string') {
    try {
      x = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const m = obj(x);
  const v = obj(m?.view);
  const at = typeof m?.at === 'number' ? m.at : NaN;
  const kind = KINDS.find((k) => k === v?.kind);
  if (!v || !kind || !Number.isFinite(at)) return null;
  const c = obj(v.clock);
  const ms = num(c?.ms);
  const cue = obj(v.cue);
  const cueText = text(cue?.text, 240);
  return {
    at,
    view: {
      kind,
      title: text(v.title, 80) ?? '',
      eyebrow: text(v.eyebrow, 80),
      phase: text(v.phase, 24),
      tone: TONES.find((t) => t === v.tone),
      clock: c && ms !== undefined ? { ms, running: c.running === true, up: c.up === true, total: num(c.total) } : undefined,
      big: stat(v.big),
      stats: Array.isArray(v.stats) ? v.stats.slice(0, 4).flatMap((s) => stat(s) ?? []) : undefined,
      cue: cueText ? { text: cueText, fix: cue?.fix === true } : undefined,
      drillId: text(v.drillId, 60),
      lines: Array.isArray(v.lines) ? v.lines.slice(0, 6).flatMap((l) => text(l, 200) ?? []) : undefined,
    },
  };
}

/** Milliseconds on the clock, `since` ms after the view was current. */
export function clockAt(clock: CastClock, since: number): number {
  if (!clock.running) return clock.ms;
  return clock.up ? clock.ms + since : Math.max(0, clock.ms - since);
}

/** Everything but the running clock; when this changes the TV needs telling. */
function signature(v: CastView): string {
  return JSON.stringify({ ...v, clock: v.clock && { ...v.clock, ms: v.clock.running ? 0 : Math.ceil(v.clock.ms / 1000) } });
}

/**
 * Decides what is worth sending. Views come in many times a second; messages go out when something changed, when the
 * clock jumped, or as a heartbeat, and never closer together than `gapMs` (the cloud counts every write).
 */
export class CastSender {
  private view: CastView = IDLE;
  private viewAt = 0;
  private sent: { sig: string; at: number; clock?: CastClock } | null = null;
  private send: (m: CastMessage) => void;
  private gapMs: number;

  constructor(send: (m: CastMessage) => void, gapMs: number) {
    this.send = send;
    this.gapMs = gapMs;
  }

  show(view: CastView, now: number) {
    this.view = view;
    this.viewAt = now;
    this.tick(now);
  }

  /** Call a few times a second: sends what had to wait, and the heartbeat. */
  tick(now: number) {
    const last = this.sent;
    const ms = this.view.clock && clockAt(this.view.clock, now - this.viewAt);
    const sig = signature(this.view);
    if (last) {
      const age = now - last.at;
      if (age < this.gapMs) return;
      const expected = last.clock && clockAt(last.clock, age);
      const jumped = ms !== undefined && expected !== undefined && Math.abs(ms - expected) > 700;
      if (sig === last.sig && !jumped && age < HEARTBEAT_MS) return;
    }
    const view = this.view.clock ? { ...this.view, clock: { ...this.view.clock, ms: Math.round(ms ?? 0) } } : this.view;
    this.sent = { sig, at: now, clock: view.clock };
    this.send({ at: now, view });
  }
}
