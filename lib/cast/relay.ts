import type { VideoPart } from '@/lib/cast/video';

/**
 * Camera pictures for a TV the phone can't reach directly (Edge on Xbox, guest networks): video frame by frame, or a few
 * small stills at a time, through a database. They are encrypted on the phone with a key that only it and this TV can work out (ECDH, then
 * AES-GCM); the private halves never leave the two devices and are gone when the page closes.
 */
type Bytes = Uint8Array<ArrayBuffer>;

/** One still, `at` milliseconds into its batch. `paint` is what to draw over it (see packPaint). */
export interface RelayFrame {
  at: number;
  jpeg: Bytes;
  paint: string;
}

export interface RelayKeys {
  /** To give to the other side. */
  mine: string;
  /** The secret shared with whoever owns that public key. */
  shared(theirs: string): Promise<CryptoKey>;
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

export function fromBase64(text: string): Bytes {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };

export async function relayKeys(): Promise<RelayKeys> {
  const pair = (await crypto.subtle.generateKey(CURVE, false, ['deriveKey'])) as CryptoKeyPair;
  return {
    mine: toBase64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    async shared(theirs) {
      const key = await crypto.subtle.importKey('raw', fromBase64(theirs), CURVE, false, []);
      return crypto.subtle.deriveKey({ name: 'ECDH', public: key }, pair.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    },
  };
}

const IV = 12;

async function lock(key: CryptoKey, about: unknown, bodies: Bytes[]): Promise<string> {
  const head = new TextEncoder().encode(JSON.stringify(about));
  const plain = new Uint8Array(4 + head.length + bodies.reduce((n, b) => n + b.length, 0));
  new DataView(plain.buffer).setUint32(0, head.length);
  plain.set(head, 4);
  let at = 4 + head.length;
  for (const b of bodies) {
    plain.set(b, at);
    at += b.length;
  }
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const secret = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = new Uint8Array(IV + secret.length);
  out.set(iv);
  out.set(secret, IV);
  return toBase64(out);
}

/** Null for anything that wasn't locked with this key. */
async function unlock(key: CryptoKey, data: string): Promise<{ about: unknown; body: Bytes } | null> {
  try {
    const all = fromBase64(data);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, IV) }, key, all.slice(IV)));
    const size = new DataView(plain.buffer).getUint32(0);
    return { about: JSON.parse(new TextDecoder().decode(plain.slice(4, 4 + size))), body: plain.slice(4 + size) };
  } catch {
    return null;
  }
}

export const seal = (key: CryptoKey, frames: RelayFrame[]): Promise<string> =>
  lock(
    key,
    frames.map((f) => [f.at, f.jpeg.length, f.paint]),
    frames.map((f) => f.jpeg),
  );

export async function unseal(key: CryptoKey, data: string): Promise<RelayFrame[] | null> {
  const open = await unlock(key, data);
  if (!open) return null;
  let from = 0;
  return (open.about as [number, number, string][]).map(([at, length, paint]) => {
    const jpeg = open.body.slice(from, from + length);
    from += length;
    return { at, jpeg, paint };
  });
}

export const sealPart = (key: CryptoKey, p: VideoPart): Promise<string> => lock(key, [p.n, p.key ? 1 : 0, p.at, p.paint], [p.bytes]);

export async function unsealPart(key: CryptoKey, data: string): Promise<VideoPart | null> {
  const open = await unlock(key, data);
  if (!open) return null;
  const [n, whole, at, paint] = open.about as [number, number, number, string | null];
  return { n, key: whole === 1, at, paint, bytes: open.body };
}
