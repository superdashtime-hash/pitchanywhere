/** Codes that link a phone to a TV. No letters or digits that look alike, and the last one checks the rest. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Long enough that nobody finds a TV by guessing: a camera may be on it. */
export const CODE_LENGTH = 8;

function check(body: string): string {
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum += ALPHABET.indexOf(body[i]) * (2 * i + 1);
  return ALPHABET[sum % ALPHABET.length];
}

export function newCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH - 1);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  const body = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
  return body + check(body);
}

/** Upper case, without spaces and dashes. */
export const cleanCode = (typed: string) => typed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);

/** False for typing mistakes, so nobody waits for a TV that isn't there. */
export function isCode(code: string): boolean {
  return code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c)) && check(code.slice(0, -1)) === code[CODE_LENGTH - 1];
}

export const prettyCode = (code: string) => `${code.slice(0, 4)} ${code.slice(4)}`;
