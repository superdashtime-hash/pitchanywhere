/**
 * Camera pictures for a TV the phone can't reach directly (Edge on Xbox, guest networks): a few small stills at a time,
 * through the database. They are encrypted on the phone with a key that only it and this TV can work out (ECDH, then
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

export async function seal(key: CryptoKey, frames: RelayFrame[]): Promise<string> {
  const head = new TextEncoder().encode(JSON.stringify(frames.map((f) => [f.at, f.jpeg.length, f.paint])));
  const plain = new Uint8Array(4 + head.length + frames.reduce((n, f) => n + f.jpeg.length, 0));
  new DataView(plain.buffer).setUint32(0, head.length);
  plain.set(head, 4);
  let at = 4 + head.length;
  for (const f of frames) {
    plain.set(f.jpeg, at);
    at += f.jpeg.length;
  }
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const secret = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = new Uint8Array(IV + secret.length);
  out.set(iv);
  out.set(secret, IV);
  return toBase64(out);
}

/** Null for anything that wasn't sealed with this key. */
export async function unseal(key: CryptoKey, data: string): Promise<RelayFrame[] | null> {
  try {
    const all = fromBase64(data);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, IV) }, key, all.slice(IV)));
    const size = new DataView(plain.buffer).getUint32(0);
    const head = JSON.parse(new TextDecoder().decode(plain.slice(4, 4 + size))) as [number, number, string][];
    let from = 4 + size;
    return head.map(([at, length, paint]) => {
      const jpeg = plain.slice(from, from + length);
      from += length;
      return { at, jpeg, paint };
    });
  } catch {
    return null;
  }
}
